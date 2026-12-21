import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const context='globalThis.driverTripOriginalFixture'
const stubs={
 '@/lib/supabase/crew-server':'export const createClient=async()=>'+context+'.db',
 '@/lib/save-success':'export const revalidatePath=async path=>'+context+'.effects.push(path);export const markSaveSuccess=async()=>{}',
 '@/lib/actions/auth':'export const getCurrentUser=async()=>{throw Error("unexpected lookup")}',
 '@/lib/geoapify':'export const geocodeGeoapify=async address=>'+context+'.geocode(address);export const drivingRouteGeoapify=async (...points)=>'+context+'.route(...points)',
 'next/navigation':'export const redirect=()=>{throw Error("unexpected navigation")}',
 'server-only':'export {}',
}
const hook=registerHooks({resolve(id,s,next){
 if(stubs[id])return {url:'data:text/javascript,'+encodeURIComponent(stubs[id]),shortCircuit:true}
 if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,s)
 return next(id,s)
}})
const {createDriverTransportTask}=await import('../lib/actions/uptilldawn.ts').finally(()=>hook.deregister())

const id=i=>'10000000-0000-4000-8000-'+String(i).padStart(12,'0')
const [driver,shift,event,desk,task]=[1,2,3,4,5].map(id)
const shiftRow={id:shift,event_id:event,workplace_id:desk,user_id:driver,status:'confirmed',response_status:'accepted',workplaces:{name:'Driver'},events:{address:'Event fixture'}}
const saved={task_id:task,direction:'pickup',guestlist_entry_id:null,scheduled_at:'2034-01-02T18:45:00.000Z',
 notify_at:'2034-01-02T18:05:00.000Z',estimated_drive_minutes:25,expected_km:10.4}
const form=()=>new FormData()
function input(values={}){
 const data=form()
 for(const [key,value] of Object.entries({shift_id:shift,direction:'pickup',passenger_name:'Fixture artist',passenger_phone:'0123 456 789',
  address:'Fixture street',scheduled_at:'2034-01-02T19:45',manual_travel_minutes:'25',manual_route_km:'10.4',...values}))
  data.set(key,value)
 return data
}
async function fixture(t,{detail={data:null,error:null},read={data:saved,error:null},created=task,createError=null,cleanup={data:{id:task},error:null},shiftData=shiftRow,approved=true, shiftRead,
 geocode=()=>{throw Error('unexpected provider')},route=()=>{throw Error('unexpected provider')}}={}){
 const calls=[],effects=[],shiftTransport={}
 globalThis.driverTripOriginalFixture={effects,geocode,route,db:{
  auth:{getUser:async()=>({data:{user:{id:driver}},error:null})},
  rpc:async(name,args)=>{
   if(name==='upt_is_approved'||name==='upt_is_admin')return {data:approved,error:null}
   calls.push([name,args])
   if(name==='upt_create_assigned_task'){
    if(createError instanceof Error)throw createError
    return {data:created,error:createError}
   }
   assert.equal(name,'upt_set_driver_task_details')
   if(detail instanceof Error)throw detail
   return detail
  },
  from:table=>{
   const query={
    select:()=>query,
    eq:(column,value)=>{calls.push([table==="tasks"?"delete":table,column,value]);return query},
    retry:value=>{assert.equal(value,false);if(table==='shifts')shiftTransport.retry=value;return query},
    abortSignal:signal=>{assert.equal(signal.aborted,false);if(table==='shifts')shiftTransport.signal=signal;return query},
    maybeSingle:async()=>{
     if(table==='shifts')return shiftRead?shiftRead(shiftTransport):{data:shiftData,error:null}
     if(table==='tasks'){
      if(cleanup instanceof Error)throw cleanup
      return cleanup
     }
     assert.equal(table,'driver_task_details');return read
    },
    delete:()=>{assert.equal(table,'tasks');return query},
    then:(resolve,reject)=>Promise.resolve(cleanup).then(resolve,reject),
   }
   return query
  }
 }}
 t.after(()=>delete globalThis.driverTripOriginalFixture)
 return {calls,effects}
}

test('original manual route resolves Brussels time and confirms exact task details',async t=>{
 const f=await fixture(t)
 await createDriverTransportTask(input())
 assert.deepEqual(f.effects,['/workplaces','/tasks'])
 const command=f.calls.find(([key])=>key==='upt_set_driver_task_details')[1]
 assert.equal(command.p_task,task)
 assert.equal(command.p_scheduled_at,saved.scheduled_at)
 assert.equal(command.p_notify_at,saved.notify_at)
 assert.equal(command.p_expected_km,10.4)
 assert.equal(command.p_estimated_drive_minutes,25)
 assert.ok(!f.calls.some(([kind])=>kind==='driver_task_details'||kind==='delete'))
})

test('original route leaves a potentially saved trip intact and refreshes only if recovered',async t=>{
 for(const [read,confirmed] of [[{data:saved,error:null},true],[{data:{...saved,direction:'dropoff'},error:null},false],[{data:null,error:{code:'offline'}},false]]){
  const f=await fixture(t,{detail:Error('connection interrupted'),read})
  const result=createDriverTransportTask(input())
  if(confirmed)await result
  else await assert.rejects(result,/Opslag niet bevestigd/)
  assert.deepEqual(f.effects,confirmed?['/workplaces','/tasks']:[])
  assert.deepEqual(f.calls.filter(([kind])=>kind==='driver_task_details'),[['driver_task_details','task_id',task]])
  assert.equal(f.calls.filter(([kind])=>kind==='upt_set_driver_task_details').length,1)
  assert.ok(!f.calls.some(([kind])=>kind==='delete'))
 }
})

test('original route only cleans a definitively rejected trip and refuses an unknown created ID',async t=>{
 const f=await fixture(t,{detail:{data:null,error:{code:'22023'}}})
 await assert.rejects(createDriverTransportTask(input()),/rit is geweigerd/)
 assert.deepEqual(f.calls.filter(([kind])=>kind==='delete'),[['delete','id',task]])
 assert.deepEqual(f.effects,[])
 const invalid=await fixture(t,{created:'unconfirmed'})
 await assert.rejects(createDriverTransportTask(input()),/Opslag niet bevestigd/)
 assert.ok(!invalid.calls.some(([kind])=>kind==='delete'||kind==='upt_set_driver_task_details'))
})

test('original online route uses the selected event and refuses unavailable estimates without creating a task',async t=>{
 const venue={latitude:50.88,longitude:4.71},destination={latitude:50.91,longitude:4.78}
 for(const [source,places] of [[shiftRow.events,['Event fixture','Fixture street']],[venue,['Fixture street']],[{latitude:'50.88',longitude:'4.71'},['Fixture street']],[{address:'Event fixture',latitude:' ',longitude:'4.71'},['Event fixture','Fixture street']]]){
  const geocoded=[]
  const f=await fixture(t,{shiftData:{...shiftRow,events:source},geocode:address=>{
   geocoded.push(address)
   return address==='Event fixture'?venue:destination
  },route:(from,to)=>{assert.deepEqual([from,to],[venue,destination]);return {minutes:25,kilometers:10.4}}})
  await createDriverTransportTask(input({use_online_route:'on'}))
  assert.deepEqual(geocoded,places)
  const command=f.calls.find(([key])=>key==='upt_set_driver_task_details')[1]
  assert.equal(command.p_estimated_drive_minutes,25)
  assert.equal(command.p_expected_km,10.4)
  assert.equal(command.p_notify_at,saved.notify_at)
  assert.deepEqual(f.effects,['/workplaces','/tasks'])
 }
 for(const failure of [{geocode:()=>null},{geocode:()=>destination,route:()=>{throw Error('fixture route not confirmed')}}]){
  const f=await fixture(t,{shiftData:{...shiftRow,events:venue},...failure})
  assert.deepEqual(await createDriverTransportTask(input({use_online_route:'on'})),{code:'driver_route_unavailable'})
  assert.ok(!f.calls.some(([kind])=>kind==='upt_create_assigned_task'||kind==='upt_set_driver_task_details'))
  assert.deepEqual(f.effects,[])
 }
})

test('original route with unusable event coordinates and no address does not contact the provider or save',async t=>{
 for(const coordinates of [{latitude:' ',longitude:4.71},{latitude:91,longitude:4.71},{latitude:50.88,longitude:181},{latitude:50.88,longitude:'0x10'}]){
  let providerCalls=0
  const f=await fixture(t,{shiftData:{...shiftRow,events:{...coordinates,address:'  '}},geocode:()=>{providerCalls++;return null}})
  assert.deepEqual(await createDriverTransportTask(input({use_online_route:'on'})),{code:'driver_route_unavailable'})
  assert.equal(providerCalls,0)
  assert.deepEqual(f.calls,[['shifts','id',shift]])
  assert.deepEqual(f.effects,[])
 }
})

test('original trip rejects an unrelated or incomplete shift before planning or saving any trip',async t=>{
 for(const row of [{...shiftRow,id:task},{...shiftRow,event_id:null},{...shiftRow,workplace_id:'unknown'},{...shiftRow,user_id:null}]){
  const f=await fixture(t,{shiftData:row})
  await assert.rejects(createDriverTransportTask(input()),/Driver-shift is niet beschikbaar/)
  assert.deepEqual(f.calls,[['shifts','id',shift]])
  assert.deepEqual(f.effects,[])
 }
})

test('original trip does not advise retrying after uncertain removal',async t=>{
 for(const cleanup of [{data:null,error:null},{data:{id:shift},error:null},Error('connection interrupted')]){
  const f=await fixture(t,{detail:{data:null,error:{code:'22023'}},cleanup})
  await assert.rejects(createDriverTransportTask(input()),/Opslag niet bevestigd/)
  assert.deepEqual(f.calls.filter(([kind])=>kind==='delete'),[['delete','id',task]])
  assert.equal(f.calls.filter(([kind])=>kind==='upt_create_assigned_task').length,1)
  assert.deepEqual(f.effects,[])
 }
})

test('original trip with an interrupted task creation does not retry, clean up or run the detail write',async t=>{
 for(const createError of [Error('connection interrupted'),{code:'FETCH_ERROR'}]){
  const f=await fixture(t,{created:null,createError})
  await assert.rejects(createDriverTransportTask(input()),/Opslag niet bevestigd/)
  assert.equal(f.calls.filter(([kind])=>kind==='upt_create_assigned_task').length,1)
  assert.ok(!f.calls.some(([kind])=>kind==='upt_set_driver_task_details'||kind==='delete'))
  assert.deepEqual(f.effects,[])
 }
})

test('original trip stops at the shift-read deadline without geocoding or writing after a late lookup',async t=>{
 const started=Promise.withResolvers(),release=Promise.withResolvers()
 let providers=0
 const f=await fixture(t,{shiftRead:transport=>{started.resolve(transport);return release.promise},
  geocode:()=>{providers++;return null}})
 t.mock.timers.enable({apis:['setTimeout']})
 const saving=createDriverTransportTask(input({use_online_route:'on'}))
 const transport=await started.promise
 try{
  assert.equal(transport.retry,false)
  t.mock.timers.tick(3500)
  await assert.rejects(saving,/Driver-shift tijdelijk niet beschikbaar/)
  assert.equal(transport.signal?.aborted,true)
 }finally{
  release.resolve({data:null,error:null})
  await saving.catch(()=>{})
  t.mock.timers.reset()
 }
 assert.equal(providers,0)
 assert.deepEqual(f.calls,[['shifts','id',shift]])
 assert.deepEqual(f.effects,[])
})

test('original trip rejects invalid time, route and workspace combinations without issuing a task',async t=>{
 for(const [changes,row,expected,needsRead] of [
  [{scheduled_at:'2034-02-31T19:45'},shiftRow,undefined,false],
  [{scheduled_at:'2034-03-26T02:25'},shiftRow,undefined,false],
  [{manual_travel_minutes:'0'},shiftRow,/geldige handmatige/,true],
  [{manual_travel_minutes:'1441'},shiftRow,/toegestane grenzen/,true],
  [{manual_route_km:'2000.01'},shiftRow,/toegestane grenzen/,true],
  [{manual_route_km:'0.00'},shiftRow,/toegestane grenzen/,true],
  [{manual_route_km:'1e2'},shiftRow,/geldige handmatige/,true],
  [{},null,/Driver-shift is niet beschikbaar/,true],
  [{},{...shiftRow,status:'cancelled'},/Driver-shift is niet beschikbaar/,true],
  [{},{...shiftRow,workplaces:{name:'Bar'}},/alleen aan een Driver-shift/,true],
  [{},{...shiftRow,workplaces:{name:'Driver support'}},/alleen aan een Driver-shift/,true],
  [{},{...shiftRow,workplaces:{name:'Non-driver'}},/alleen aan een Driver-shift/,true],
  [{},{...shiftRow,workplaces:{name:'Driver '}},/alleen aan een Driver-shift/,true],
  [{},{...shiftRow,workplaces:null},/alleen aan een Driver-shift/,true],
  [{},{...shiftRow,events:null},/Evenement niet gevonden/,true],
 ]){
  const f=await fixture(t,{shiftData:row})
  await assert.rejects(createDriverTransportTask(input(changes)),expected)
  assert.deepEqual(f.calls,needsRead?[['shifts','id',shift]]:[])
  assert.deepEqual(f.effects,[])
 }
})

test('original driver handoff keeps the dropoff direction, optional guest and summer time together',async t=>{
 const guest=id(6)
 const f=await fixture(t)
 await createDriverTransportTask(input({direction:'dropoff',guestlist_entry_id:guest,
  scheduled_at:'2034-06-02T19:45',manual_travel_minutes:'35',manual_route_km:'11.25'}))
 const assignment=f.calls.find(([key])=>key==='upt_create_assigned_task')[1]
 assert.equal(assignment.p_title,'Afzetten · Fixture artist')
 const details=f.calls.find(([key])=>key==='upt_set_driver_task_details')[1]
 assert.deepEqual([details.p_direction,details.p_guestlist_entry,details.p_scheduled_at,details.p_notify_at,details.p_expected_km],
  ['dropoff',guest,'2034-06-02T17:45:00.000Z','2034-06-02T16:55:00.000Z',11.25])
 assert.deepEqual(f.effects,['/workplaces','/tasks'])
})

test('original driver preflight does not create a trip with missing time or estimate',async t=>{
 for(const field of ['scheduled_at','manual_travel_minutes','manual_route_km']){
  const f=await fixture(t)
  const data=input()
  data.delete(field)
  await assert.rejects(createDriverTransportTask(data))
  assert.deepEqual(f.calls,field==='scheduled_at'?[]:[['shifts','id',shift]])
  assert.deepEqual(f.effects,[])
 }
})

test('original driver assignment acknowledges an explicit refusal without writing trip details',async t=>{
 const f=await fixture(t,{created:null,createError:{code:'23514'}})
 await assert.rejects(createDriverTransportTask(input()),/rit is geweigerd/)
 assert.deepEqual(f.calls.map(([key])=>key),['shifts','upt_create_assigned_task'])
 assert.deepEqual(f.effects,[])
})

test('Original Driver booking does not create a task for a declined shift or unconfirmed response',async t=>{
 for(const [response,error] of [
  ['declined',/Driver-shift is niet beschikbaar/],
  [undefined,/Driver-shift tijdelijk niet beschikbaar/],
  ['awaiting',/Driver-shift tijdelijk niet beschikbaar/],
 ]){
  const f=await fixture(t,{shiftData:{...shiftRow,response_status:response}})
  await assert.rejects(createDriverTransportTask(input()),error)
  assert.deepEqual(f.calls,[['shifts','id',shift]])
  assert.deepEqual(f.effects,[])
 }
})


test('Original Driver trip keeps a canonical case-insensitive workplace and accepts both manual limits',async t=>{
 const f=await fixture(t,{shiftData:{...shiftRow,workplaces:{name:'DRIVER'}}})
 await createDriverTransportTask(input({manual_travel_minutes:'1440',manual_route_km:'2000.00'}))
 const write=f.calls.find(([name])=>name==='upt_set_driver_task_details')
 assert.equal(write[1].p_estimated_drive_minutes,1440)
 assert.equal(write[1].p_expected_km,2000)
 assert.equal(write[1].p_notify_at,'2034-01-01T18:30:00.000Z')
})
