import test from 'node:test'
import assert from 'node:assert/strict'
import {nativeBookingNotesProposal,nativeOperationalAdminAssistant,nativeAdministrationAssistant} from '../src/api/native-final-ai-assistants.ts'
import {MAIN_ORIGIN} from '../src/api/runtime-scope.ts'

const bookingId='babe0000-1111-4111-8111-111111111111'
const actor='babe0000-2222-4222-8222-222222222222'
const log='[2026-12-13T10:00:00Z] [follow_up] ['+actor+'] Confirmed by staff'
const current='Stage access through north gate'
const expectedNotes=current+'\n'+log
const request=(notes=expectedNotes)=>new Request(MAIN_ORIGIN+'/api/administration/assistant/booking-notes/propose',{
 method:'POST',headers:{Origin:MAIN_ORIGIN,'Content-Type':'application/json'},
 body:JSON.stringify({bookingId,expectedNotes:notes,instruction:'Summarize the access instructions',locale:'en'}),
})
const fixture=({first={},latest={},firstError=null,latestError=null}={})=>{
 let reads=0
 const db={from(table){
  assert.equal(table,'admin_artist_bookings')
  const q={select:()=>q,eq:(key,v)=>{assert.deepEqual([key,v],['id',bookingId]);return q},
   retry:(value)=>{assert.equal(value,false);return q},
   abortSignal:(signal)=>{assert.ok(signal instanceof AbortSignal);return q},
   maybeSingle:async()=>{
    if(++reads===1)return {data:first===null?null:{id:bookingId,status:'confirmed',internal_notes:expectedNotes,...first},error:firstError}
    return {data:latest===null?null:{id:bookingId,status:'confirmed',internal_notes:expectedNotes,...latest},error:latestError}
   }}
  return q
 }}
 return {db,reads:()=>reads}
}
test('booking proposal is read only, preserves locked communications and identifies an unchanged proposal',async()=>{
 for(const proposal of [current,'Use the north gate for stage access.']){
  const f=fixture()
  const res=await nativeBookingNotesProposal(f.db,request(),{run:async(_model,input)=>{
   const text=JSON.parse(input.messages.at(-1).content)
   assert.equal(text.currentNotes,current)
   assert.equal(text.locale,'en')
   assert.equal(JSON.stringify(input.messages).includes(log),false)
   return {response:'```json\n'+JSON.stringify({notes:proposal})+'\n```'}
  }})
  assert.equal(res.status,200)
  assert.deepEqual(await res.json(),{notes:proposal,unchanged:proposal===current,expectedNotes,bookingId})
  assert.equal(f.reads(),2)
 }
})
test('booking proposal detects changes during generation without writing, and distinguishes missing records from failed reads',async()=>{
 const ok={run:async()=>({response:JSON.stringify({notes:current})})}
 for(const [options,wanted,reads] of [
  [{first:null},404,1],[{firstError:{message:'unavailable'}},500,1],[{first:{status:'cancelled'}},409,1],
  [{first:{internal_notes:'newer edit'}},409,1],[{latest:{internal_notes:'newer edit'}},409,2],
  [{latest:{status:'cancelled'}},409,2],[{latestError:{message:'unavailable'}},500,2],
 ]){
  const f=fixture(options)
  assert.equal((await nativeBookingNotesProposal(f.db,request(),ok)).status,wanted)
  assert.equal(f.reads(),reads)
 }
})
test('booking proposal never calls the model when booking status is unconfirmed',async()=>{
 for(const status of [undefined,null,'awaiting_sync',true,'cancelled']){
  const f=fixture({first:{status}})
  const res=await nativeBookingNotesProposal(f.db,request(),{run:()=>assert.fail('Unconfirmed booking reached the model')})
  assert.equal(res.status,status==='cancelled'?409:500)
  assert.equal(f.reads(),1)
 }
})
test('booking proposal discards the model result if the final status is unconfirmed',async()=>{
 for(const status of [undefined,null,'awaiting_sync',true,'cancelled']){
  const f=fixture({latest:{status}})
  let modelCalls=0
  const res=await nativeBookingNotesProposal(f.db,request(),{run:async()=>{
   modelCalls++
   return {response:JSON.stringify({notes:'Fixture updated draft'})}
  }})
  assert.equal(res.status,status==='cancelled'?409:500)
  assert.equal(Object.hasOwn(await res.json(),'notes'),false)
  assert.equal(modelCalls,1)
  assert.equal(f.reads(),2)
 }
})
test('booking proposal accepts every editable booking status and a confirmed empty note',async()=>{
 for(const status of ['enquiry','negotiating','confirmed']){
  const row={status,internal_notes:null}
  const f=fixture({first:row,latest:row})
  const res=await nativeBookingNotesProposal(f.db,request(null),{run:async(_model,input)=>{
   assert.equal(JSON.parse(input.messages.at(-1).content).currentNotes,'')
   return {response:JSON.stringify({notes:'Fixture draft'})}
  }})
  assert.equal(res.status,200)
  assert.deepEqual(await res.json(),{notes:'Fixture draft',bookingId,expectedNotes:null,unchanged:false})
 }
})

test('booking proposal rejects invalid or unconfirmed model output before re-reading the booking',async()=>{
 for(const [provider,wanted] of [
  [undefined,503],
  [{run:async()=>({response:42})},502],
  [{run:async()=>({response:'{malformed'})},502],
  [{run:async()=>({response:JSON.stringify({notes:log})})},502],
  [{run:async()=>({response:JSON.stringify({notes:current,extra:true})})},502],
  [{run:async()=>{throw new Error('test timeout')}},502],
 ]){
  const f=fixture()
  assert.equal((await nativeBookingNotesProposal(f.db,request(),provider)).status,wanted)
  assert.equal(f.reads(),1)
 }
})

test('leaving the booking stops the proposal before a late model result can re-read the booking',async()=>{
 const f=fixture(),controller=new AbortController()
 let startModel,resolveModel
 const modelStarted=new Promise(resolve=>{startModel=resolve})
 const modelResponse=new Promise(resolve=>{resolveModel=resolve})
 const response=nativeBookingNotesProposal(f.db,new Request(request(),{signal:controller.signal}),{
  run(){startModel();return modelResponse},
 })
 await modelStarted
 controller.abort()
 const result=await Promise.race([response,new Promise(resolve=>setImmediate(()=>resolve(null)))])
 resolveModel({response:JSON.stringify({notes:current})})
 await response
 assert.equal(f.reads(),1)
 assert.equal(result?.status,503)
})

test('operational AI scopes reads before sample caps and distinguishes unavailable data from an empty list',async()=>{
 const eventId='babe0000-3333-4333-8333-333333333333'
 const second='babe0000-4444-4444-8444-444444444444'
 const reads=[]
 const make=()=>new Request(MAIN_ORIGIN+'/api/admin-assistant',{
  method:'POST',headers:{Origin:MAIN_ORIGIN,'Content-Type':'application/json'},
  body:JSON.stringify({eventId,contextKey:'artists',message:'Which artists have arrived?',locale:'en'}),
 })
 const db={
  rpc(name){
   assert.ok(['upt_operational_alerts','upt_recovery_readiness'].includes(name))
   return {retry(value){assert.equal(value,false);return this},async abortSignal(signal){
    assert.ok(signal)
    return name==='upt_operational_alerts'?{data:[{event_id:second,summary:'Other event'},{event_id:eventId,summary:'Here'}],error:null}:{data:null,error:{message:'unavailable'}}
   }}
  },
  from(table){
   const filters=[]
   const q={select:()=>q,neq:(...args)=>{filters.push(args);return q},is:(...args)=>{filters.push(args);return q},
    eq:(...args)=>{filters.push(args);return q},order:()=>q,limit:cap=>({retry(value){assert.equal(value,false);return this},async abortSignal(signal){
     assert.ok(signal)
     reads.push([table,filters,cap])
     if(table==='inventory_items')return {data:null,error:{message:'unavailable'}}
     if(table==='events')return {data:[{id:eventId,name:'Fixture event'}],error:null}
     if(table==='event_guestlist_entries'&&filters.some(([k,v])=>k==='entry_type'&&v==='artist'))return {data:[
      {id:bookingId,event_id:eventId,name:'Arrived artist',entry_type:'artist',spots_total:3,spots_checked_in:2},
      {id:actor,event_id:second,name:'Different event',entry_type:'artist',spots_total:2,spots_checked_in:0},
     ],error:null}
     if(table==='artist_backstage_checklists')return {data:[{event_id:eventId,guestlist_entry_id:bookingId,artist_received:true}],error:null}
     return {data:[],error:null}
    }})}
   return q
  }
 }
 const answer=await nativeOperationalAdminAssistant(db,make(),{run:async(_model,input)=>{
  const {locale,context}=JSON.parse(input.messages.at(-1).content)
  assert.equal(locale,'en')
  assert.equal(context.activeEventId,eventId)
  assert.equal(context.activeSection,'artists')
  assert.deepEqual(context.artistPresence,[{eventId,name:'Arrived artist',present:true,checkedIn:2,totalSpots:3,backstage:true}])
  assert.deepEqual(context.operationalAlerts,[{event_id:eventId,summary:'Here'}])
  assert.deepEqual(context.unavailableSources,['inventory','recovery'])
  assert.deepEqual(context.openIncidents,[])
  assert.match(context.dataLimitations,/samples, not exhaustive totals/)
  return {response:'Fixture: one artist is present. Inventory and recovery data are unavailable.'}
 }})
 assert.equal(answer.headers.get('cache-control'),'no-store')
 assert.equal(answer.status,200)
 assert.match((await answer.json()).answer,/one artist/)
 assert.equal(reads.length,8)
 assert.ok(reads.every(([table,filters])=>filters.some(([key,val])=>key===(table==='events'?'id':'event_id')&&val===eventId)))
 const empty=await nativeOperationalAdminAssistant(db,make(),{run:async()=>({response:' '})})
 assert.equal(empty.status,502)
 const failed=await nativeOperationalAdminAssistant(db,make(),{run:async()=>{throw new Error('test outage')}})
 assert.equal(failed.status,502)
 const tooLong=new Request(MAIN_ORIGIN+'/api/admin-assistant',{
  method:'POST',headers:{Origin:MAIN_ORIGIN,'Content-Type':'application/json'},
  body:JSON.stringify({message:'x'.repeat(33000),locale:'en'}),
 })
 const bounded=await nativeOperationalAdminAssistant({from:()=>assert.fail('must not read')},tooLong,undefined)
 assert.equal(bounded.status,413)
})

test('Administration AI uses exact counts only when the query returned a count, never performs actions',async()=>{
 const reads=[]
 const make=(body={message:'Summarize pending work',locale:'en'})=>new Request(MAIN_ORIGIN+'/api/administration/assistant',{
  method:'POST',headers:{Origin:MAIN_ORIGIN,'Content-Type':'application/json'},body:JSON.stringify(body),
 })
 const db={from(table){
  let scoped,filters=[]
  const q={select:(name,options)=>{scoped={name,options};return q},
   eq:(...args)=>{filters.push(args);return q},or:(...args)=>{filters.push(args);return q},
   in:(...args)=>{filters.push(args);return q},order:()=>q,lt:(...args)=>{filters.push(args);return q},
   gte:(...args)=>{filters.push(args);return q},lte:(...args)=>{filters.push(args);return q},
   limit:cap=>{scoped.cap=cap;return q},retry:()=>q,abortSignal:()=>q,
   then:(resolve,reject)=>{
    reads.push({table,scoped,filters})
    if(table==='inventory_items')return Promise.resolve({data:null,error:{message:'unavailable'}}).then(resolve,reject)
    if(scoped.options?.head)return Promise.resolve({data:null,count:table==='timesheets'?27:0,error:null}).then(resolve,reject)
    return Promise.resolve({data:table==='admin_roster_proposals'?[{title:'Fixture roster',status:'submitted'}]:[],error:null}).then(resolve,reject)
   }}
  return q
 }}
 const res=await nativeAdministrationAssistant(db,make(),{run:async(_model,input)=>{
  const {locale,context}=JSON.parse(input.messages.at(-1).content)
  assert.equal(locale,'en')
  assert.equal(context.businessTimezone,'Europe/Brussels')
  assert.deepEqual(context.submittedTimesheets,{count:27,complete:true})
  assert.deepEqual(context.submittedRosterProposals,{count:0,complete:true})
  assert.deepEqual(context.inventoryItemsWithDiscrepancies,{available:false})
  assert.deepEqual(context.inventoryDiscrepancies,{available:false})
  assert.match(context.financialDocumentsPastDueDate.note,/not proof/)
  assert.match(context.limits,/human approval/)
  assert.equal(context.rosters.length,1)
  return {response:'There are 27 submitted timesheets. Inventory data is unavailable.'}
 }})
 assert.equal(res.status,200)
 assert.equal(res.headers.get('cache-control'),'no-store')
 assert.match((await res.json()).answer,/27 submitted/)
 assert.equal(reads.length,12)
 assert.equal(reads.filter(r=>r.scoped.options?.head&&r.scoped.options?.count==='exact').length,7)
 for(const [provider,status] of [
  [undefined,503],[{run:async()=>({response:' '})},502],[{run:async()=>{throw new Error('test outage')}},502],
 ])assert.equal((await nativeAdministrationAssistant(db,make(),provider)).status,status)
 const oversized=await nativeAdministrationAssistant({from:()=>assert.fail('must not read')},make({message:'x'.repeat(260000),locale:'en'}),undefined)
 assert.equal(oversized.status,413)
})
