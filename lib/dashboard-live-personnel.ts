import {withRequestDeadline} from './request-deadline.ts'

type Read=(signal:AbortSignal)=>PromiseLike<unknown>
type ReadBreaks=(sessionIds:string[],signal:AbortSignal)=>PromiseLike<unknown>
type Row=Record<string,unknown>
type Person={sessionId:string;name:string;workplaceId:string;workplaceName:string}
type StaffPerson=Person&{status:'WERKT'|'PAUZE'}
type BreakWindow={startedAt:string;endedAt:string|null}
type ResponsiblePerson=Person&{startedAt:string;breaks:BreakWindow[]}

const deadlineMs=3400
const record=(value:unknown):value is Row=>!!value&&typeof value==='object'&&!Array.isArray(value)
const text=(value:unknown):value is string=>typeof value==='string'&&value.trim().length>0
const date=(value:unknown):value is string=>text(value)&&Number.isFinite(Date.parse(value))
const unavailable=()=>new Error('Live personnel response unavailable')

function rows(reply:unknown):unknown[]{
 if(!record(reply)||reply.error!==null||!Array.isArray(reply.data))throw unavailable()
 return reply.data
}

function visiblePeople<T>(reply:unknown,workplaces:ReadonlySet<string>,read:(row:Row,person:Person)=>T):T[]{
 const seen=new Set<string>()
 const people:T[]=[]
 for(const row of rows(reply)){
  if(!record(row)||!text(row.workplace_id))throw unavailable()
  if(!workplaces.has(row.workplace_id))continue
  if(!text(row.session_id)||seen.has(row.session_id))throw unavailable()
  seen.add(row.session_id)
  people.push(read(row,{sessionId:row.session_id,workplaceId:row.workplace_id,
   name:text(row.full_name)?row.full_name:'Personeelslid',workplaceName:text(row.workplace_name)?row.workplace_name:'Werkplek'}))
 }
 return people
}

export async function readDashboardStaff(workplaces:ReadonlySet<string>,read:Read,budget=deadlineMs):Promise<StaffPerson[]|null>{
 if(!workplaces.size)return []
 try{
  return await withRequestDeadline(budget,async signal=>visiblePeople(await read(signal),workplaces,(row,person)=>{
   if(row.status!=='WERKT'&&row.status!=='PAUZE')throw unavailable()
   return {...person,status:row.status}
  }))
 }catch{return null}
}

export async function readDashboardResponsible(workplaces:ReadonlySet<string>,read:Read,readBreaks:ReadBreaks,budget=deadlineMs):Promise<ResponsiblePerson[]|null>{
 if(!workplaces.size)return []
 try{
  return await withRequestDeadline(budget,async signal=>{
   const people=visiblePeople(await read(signal),workplaces,(row,person)=>{
    if(!date(row.started_at))throw unavailable()
    return {...person,startedAt:row.started_at,breaks:[] as BreakWindow[]}
   })
   if(!people.length)return people
   if(signal.aborted)throw signal.reason
   const bySession=new Map(people.map(person=>[person.sessionId,person]))
   for(const row of rows(await readBreaks([...bySession.keys()],signal))){
    if(!record(row)||!text(row.work_session_id))throw unavailable()
    const person=bySession.get(row.work_session_id)
    if(!person)throw unavailable()
    if(!date(row.started_at)||(row.ended_at!==null&&(!date(row.ended_at)||Date.parse(row.ended_at)<Date.parse(row.started_at))))throw unavailable()
    person.breaks.push({startedAt:row.started_at,endedAt:row.ended_at})
   }
   return people
  })
 }catch{return null}
}
