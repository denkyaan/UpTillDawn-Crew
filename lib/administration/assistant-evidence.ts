import {withRequestDeadline} from '../request-deadline.ts'

type AssistantRead=PromiseSettledResult<{data?:unknown;count?:unknown;error:unknown}>

const unavailable={available:false} as const
const isRecord=(value:unknown):value is Record<string,unknown>=>Boolean(value&&typeof value==='object'&&!Array.isArray(value))
const isRecordList=(value:unknown):value is Record<string,unknown>[]=>Array.isArray(value)&&value.every(isRecord)

/** Keep an incomplete query distinct from an authoritative zero or empty list. */
export function assistantSample(result:AssistantRead){
 if(result.status!=='fulfilled'||result.value?.error!==null||!isRecordList(result.value.data))return unavailable
 return result.value.data
}

export function assistantExactCount(result:AssistantRead,details:Record<string,unknown>={}){
 if(result.status!=='fulfilled'||result.value?.error!==null)return unavailable
 const {count}=result.value
 if(typeof count!=='number'||!Number.isSafeInteger(count)||count<0)return unavailable
 return {...details,count,complete:true}
}

// Each read has the same short deadline so one stalled source cannot discard
// the results from the others. Never turn SDK retries into background reads.
export function readAssistantDatabaseQuery<T>(
 query:{retry(enabled:boolean):{abortSignal(signal:AbortSignal):PromiseLike<T>}},
 signal:AbortSignal,
){
 return withRequestDeadline(4000,deadline=>query.retry(false).abortSignal(deadline),signal)
}

export function hasAssistantEvidence(results:readonly AssistantRead[]):boolean{
 return results.some(result=>assistantSample(result)!==unavailable||
  assistantExactCount(result)!==unavailable)
}

type OperationalInventoryRow={
 name:unknown;available_quantity:unknown;reorder_threshold:unknown;missing_quantity:unknown;damaged_quantity:unknown
}

/** Unavailable numbers are not zero, and valid sibling stock stays visible. */
export function operationalInventoryEvidence<T extends OperationalInventoryRow>(rows:readonly T[]){
 const exceptions:T[]=[]
 let incomplete=false
 const number=(value:unknown):value is number=>typeof value==='number'&&Number.isFinite(value)
 for(const row of rows){
  const {name,available_quantity:available,reorder_threshold:threshold,missing_quantity:missing,damaged_quantity:damaged}=row
  if(typeof name!=='string'||!name.trim()||!number(available)||!number(threshold)||threshold<0||
    !number(missing)||missing<0||!number(damaged)||damaged<0){
   incomplete=true
   continue
  }
  if(available<=threshold||missing>0||damaged>0)exceptions.push(row)
 }
 return {exceptions,incomplete}
}

/** Operational AI gets only confirmed response shapes, without holding other reads open. */
export async function readOperationalSource<T>(
 query:{retry(enabled:boolean):{abortSignal(signal:AbortSignal):PromiseLike<{data:T;error:unknown}>}},
 signal:AbortSignal,
 kind:'list'|'object'='list',
){
 const unavailableResult={data:null,error:'unavailable'} as const
 const result=await readAssistantDatabaseQuery(query,signal).catch(()=>null)
 if(result?.error!==null)return unavailableResult
 const data=result.data
 const valid=kind==='list'?isRecordList(data):isRecord(data)
 return valid?result:unavailableResult
}

/** A repeated identity is not evidence that either observation is current. */
function withoutAmbiguousObservations<T>(rows:readonly T[],keyOf:(row:T)=>string|null){
 const seen=new Set<string>(),duplicates=new Set<string>()
 let missingIdentity=false
 for(const row of rows){
  const key=keyOf(row)
  if(key===null){missingIdentity=true;continue}
  if(seen.has(key))duplicates.add(key)
  seen.add(key)
 }
 const incomplete=missingIdentity||duplicates.size>0
 return {rows:incomplete?rows.filter(row=>{const key=keyOf(row);return key!==null&&!duplicates.has(key)}):rows,incomplete}
}

const eventIdentity=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i
const canonicalOperationalId=(value:unknown)=>typeof value==="string"&&eventIdentity.test(value)?value.toLowerCase():null

/** A row with unknown scope is incomplete, not evidence that the event has
 * nothing to report. Only incidents support explicit organisation-wide rows. */
export function operationalEventScopedRows<T extends {event_id?:unknown}>(
 rows:readonly T[],eventId?:string,allowGlobal=false,
){
 let incomplete=false
 const scoped=rows.filter(row=>{
  if(allowGlobal&&row.event_id===null)return eventId===undefined
  if(typeof row.event_id!=='string'||!eventIdentity.test(row.event_id)){
   incomplete=true
   return false
  }
  return !eventId||row.event_id.toLowerCase()===eventId
 })
 return {rows:scoped,incomplete}
}

export function operationalEventEvidence<T extends {id?:unknown}>(rows:readonly T[],eventId?:string){
 const wanted=eventId?.toLowerCase()
 const inScope=wanted?rows.filter(row=>{
  const id=canonicalOperationalId(row.id)
  return id===null||id===wanted
 }):rows
 return withoutAmbiguousObservations(inScope,row=>canonicalOperationalId(row.id))
}

export function withoutAmbiguousOperationalIdentities<T extends {event_id?:unknown}>(
 rows:readonly T[],identity:(row:T)=>unknown,
){
 return withoutAmbiguousObservations(rows,row=>{
  const id=canonicalOperationalId(identity(row)),event=canonicalOperationalId(row.event_id)
  return event&&id?JSON.stringify([event,id]):null
 })
}

/** A malformed status can still identify a duplicate; check identities before status. */
export function operationalBackstageEvidence<T extends {event_id?:unknown;guestlist_entry_id?:unknown;artist_received?:unknown}>(rows:readonly T[]){
 const sample=withoutAmbiguousOperationalIdentities(rows,row=>row.guestlist_entry_id)
 const confirmed=sample.rows.filter(row=>typeof row.artist_received==='boolean')
 return {rows:confirmed,incomplete:sample.incomplete||confirmed.length!==sample.rows.length}
}

const artistSampleLimit=100
type CandidateArtist={id?:unknown,event_id?:unknown,name?:unknown,entry_type?:unknown,spots_total?:unknown,spots_checked_in?:unknown}
type CandidateBackstage={event_id?:unknown,guestlist_entry_id?:unknown,artist_received?:unknown}
const wholeNumber=(value:unknown):value is number=>typeof value==='number'&&Number.isSafeInteger(value)

/** Only derive attendance from approved whole counts; unknown is not absent. */
export function operationalArtistSample(artists:readonly CandidateArtist[]|null,backstage:readonly CandidateBackstage[],eventId?:string){
 const items:Array<{eventId:string;name:string;present:boolean;checkedIn:number;totalSpots:number;backstage:boolean|null}>=[]
 if(!artists)return {items,metadata:null}
 const wanted=eventId?.toLowerCase()
 const scoped=wanted?artists.filter(row=>{
  const event=canonicalOperationalId(row.event_id)
  return event===null||event===wanted
 }):artists
 const candidates=withoutAmbiguousOperationalIdentities(scoped,row=>row.id)
 let incomplete=candidates.incomplete
 for(const {id,event_id,name,entry_type,spots_total,spots_checked_in} of candidates.rows){
  if(typeof id!=='string'||!id||typeof event_id!=='string'||!event_id||
    entry_type!=='artist'||typeof name!=='string'||!name.trim()||
    !wholeNumber(spots_total)||spots_total<1||spots_total>100||
    !wholeNumber(spots_checked_in)||spots_checked_in<0||spots_checked_in>spots_total){
   incomplete=true;continue
  }
  if(items.length>=artistSampleLimit)continue
  const received=backstage.find(row=>canonicalOperationalId(row.event_id)===event_id.toLowerCase()&&
    canonicalOperationalId(row.guestlist_entry_id)===id.toLowerCase())?.artist_received
  items.push({eventId:event_id,name,present:spots_checked_in>0,checkedIn:spots_checked_in,totalSpots:spots_total,
   backstage:typeof received==='boolean'?received:null})
 }
 return {items,metadata:incomplete?null:{limit:artistSampleLimit,truncated:scoped.length>artistSampleLimit}}
}
