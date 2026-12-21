import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const context='globalThis.originalEventPlanningFixture'
const imports={
 '@/lib/supabase/crew-server':'export const createClient=async()=>'+context+'.db',
 '@/lib/save-success':'export const revalidatePath=async path=>'+context+'.refresh.push(path);export const markSaveSuccess=async key=>'+context+'.refresh.push(key)',
 '@/lib/actions/auth':'export const getCurrentUser=async()=>{throw Error("unexpected lookup")}',
 '@/lib/facebook-event':'export const fetchFacebookEventInfo=async url=>'+context+'.facebook(url)',
 '@/lib/geoapify':'export const geocodeGeoapify=async()=>{throw Error("unexpected geocoding")};export const drivingRouteGeoapify=geocodeGeoapify',
 'next/navigation':'export const redirect=()=>{throw Error("unexpected navigation")}',
 'server-only':'export {}',
}
const hook=registerHooks({resolve(id,s,next){
 if(imports[id])return {url:'data:text/javascript,'+encodeURIComponent(imports[id]),shortCircuit:true}
 if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,s)
 return next(id,s)
}})
const api=await import('../lib/actions/uptilldawn.ts').finally(()=>hook.deregister())

const id=i=>'10000000-0000-4000-8000-'+String(i).padStart(12,'0')
const [actor,event,venue,first,second,shift]=[1,2,3,4,5,6].map(id)
const start='2032-03-01T10:00:00+01:00',end='2032-03-01T18:00:00+01:00'
const facebookUrl='https://www.facebook.com/events/123456789/'
const form=(entries={})=>{
 const f=new FormData()
 for(const [key,value]of Object.entries(entries)){
  if(Array.isArray(value))for(const item of value)f.append(key,item)
  else if(value!==null)f.set(key,value)
 }
 return f
}
const ok=data=>({data,error:null})
const rejected=code=>({data:null,error:{code}})
function fixture(t,{imported=null,available=ok([{user_id:first},{user_id:second}]),profiles=ok([
 {id:first,role:'staff'},{id:second,role:'responsible_lead'},
]),write,approval=true}={}){
 const reads=[],writes=[],refresh=[]
 const plan=(table,base=[])=>{
  const filters=[...base]
  const read=()=>{reads.push([table,filters]);return table==='event_availability'?available:profiles}
  const q={select(...args){filters.push(['select',...args]);return q},
   eq(...args){filters.push(['eq',...args]);return q},in(...args){filters.push(['in',...args]);return q},
   retry(value){assert.equal(value,false);return q},
   abortSignal(signal){assert.ok(signal instanceof AbortSignal);return q},
   then(resolve,reject){return Promise.resolve().then(read).then(resolve,reject)},
  }
  return q
 }
 const mutation=(kind,payload,details)=>{
  writes.push([kind,payload,details])
  return write?write(kind,payload):kind==='event_members'?ok(payload):ok(null)
 }
 globalThis.originalEventPlanningFixture={refresh,facebook:url=>{reads.push(['facebook',url]);return imported},db:{
  auth:{getUser:async()=>ok({user:{id:actor}})},
  rpc(name,args){
   if(['upt_is_approved','upt_is_admin'].includes(name))return Promise.resolve(ok(approval))
   if(name==='upt_current_profile')return Promise.resolve(ok([{approved:approval,role:'staff'}]))
   if(name==='upt_current_effective_role')return Promise.resolve(ok('staff'))
   if(name==='upt_admin_profiles')return plan(name)
   assert.ok(['upt_assign_available_crew_shift','upt_cancel_shift','upt_reassign_shift','upt_respond_shift','upt_decide_shift_change','upt_set_event_availability_with_reason'].includes(name),name)
   return Promise.resolve(mutation(name,args))
  },
  from(table){
   if(table==='event_availability')return plan(table)
   if(table==='event_members')return {upsert(rows,options){
    return {select(fields){
     assert.equal(fields,'event_id,user_id,event_role')
     return Promise.resolve(mutation(table,rows,options))
    }}
   }}
   if(table==='events')return {insert:values=>Promise.resolve(mutation(table,values)),
    update(values){
     const q={eq(field,value){assert.deepEqual([field,value],['id',event]);return q},
      select(fields){assert.equal(fields,'id');return q},
      retry(r){assert.equal(r,false);return q},abortSignal(s){assert.ok(s instanceof AbortSignal);return q},
      maybeSingle:async()=>mutation('event:edit',values)}
     return q
    }}
   assert.fail('Unexpected original planner operation '+table)
  },
 }}
 t.after(()=>delete globalThis.originalEventPlanningFixture)
 return {reads,writes,refresh}
}

const manual={name:'Crew fixture',start_at:start,end_at:end}
test('original event creation keeps manual locations offline and normalizes selected coordinates',async t=>{
 const f=fixture(t)
 await api.createEvent(form({...manual,venue:'  Zaal A  ',address:'  Teststraat 5  ',latitude:'50.85',longitude:'4.35',
  max_joiners:'12',radius:'75'}))
 assert.deepEqual(f.reads,[])
 assert.deepEqual(f.writes,[['events',{
  name:'Crew fixture',venue:'Zaal A',address:'Teststraat 5',latitude:50.85,longitude:4.35,
  start_at:start,end_at:end,start_date:start,end_date:end,registration_deadline:start,max_joiners:12,
  facebook_event_url:null,checkin_radius_m:75,created_by:actor,
 },undefined]])
 assert.deepEqual(f.refresh,['/events'])
})

test('original event creation uses imported schedule and address, without reusing stale manual coordinates',async t=>{
 const imported={name:'Imported fixture',startAt:start,endAt:end,venue:'Imported venue',
  address:'Imported address',sourceUrl:'https://www.facebook.com/events/123456789'}
 const f=fixture(t,{imported})
 await api.createEvent(form({facebook_event_url:facebookUrl,latitude:'51.5',longitude:'4.35'}))
 assert.deepEqual(f.reads,[['facebook',facebookUrl]])
 assert.deepEqual(f.writes,[['events',{
  name:imported.name,venue:imported.venue,address:imported.address,latitude:null,longitude:null,
  start_at:start,end_at:end,start_date:start,end_date:end,registration_deadline:start,max_joiners:null,
  facebook_event_url:imported.sourceUrl,checkin_radius_m:100,created_by:actor,
 },undefined]])
 assert.deepEqual(f.refresh,['/events'])
})

test('original event import with public location only preserves manual schedule and source link',async t=>{
 const f=fixture(t,{imported:{name:'',venue:'Imported warehouse',address:null}})
 await api.createEvent(form({...manual,facebook_event_url:facebookUrl,address:'Manual address',latitude:'50.85',longitude:'4.35'}))
 const [,actual]=f.writes[0]
 assert.deepEqual([actual.name,actual.start_at,actual.end_at,actual.venue,actual.address,actual.latitude,actual.longitude,actual.facebook_event_url],
  ['Crew fixture',start,end,'Imported warehouse','Manual address',null,null,facebookUrl])
 assert.deepEqual(f.refresh,['/events'])
})

for(const [label,fields,error]of [
 ['missing schedule',{end_at:null},/Vul start- en einduur in/],
 ['end before start',{end_at:'2032-03-01T09:00:00+01:00'},/Einde moet na begin/],
 ['registration after start',{registration_deadline:end},/aanmelddeadline/],
 ['unpaired coordinates',{latitude:'51.25'},/geldige locatie/],
 ['unpaired longitude',{longitude:'4.35'},/geldige locatie/],
 ['capacity below minimum',{max_joiners:'0'},undefined],
 ['capacity above maximum',{max_joiners:'10001'},undefined],
])test('original event planning stops without saving for '+label,async t=>{
 const f=fixture(t)
 await assert.rejects(api.createEvent(form({...manual,...fields})),error)
 assert.deepEqual(f.reads,[])
 assert.deepEqual(f.writes,[])
 assert.deepEqual(f.refresh,[])
})

test('original bulk enrollment deduplicates selected staff and confirms exact roles',async t=>{
 const f=fixture(t)
 await api.addAvailableEventMembers(form({event_id:event,user_id:[first,second,first]}))
 assert.deepEqual(f.reads.sort(),[
  ['event_availability',[['select','user_id'],['eq','event_id',event],['eq','response','can'],['in','user_id',[first,second]]]],
  ['upt_admin_profiles',[['select','id,role'],['eq','approved',true],['in','id',[first,second]]]],
 ])
 assert.deepEqual(f.writes,[['event_members',[
  {event_id:event,user_id:first,event_role:'employee'},
  {event_id:event,user_id:second,event_role:'responsible_lead'},
 ],{onConflict:'event_id,user_id'}]])
 assert.deepEqual(f.refresh,['/events','/tasks','/briefings','/shifts','/workplaces'])
})

for(const [label,options,selection,expectReads,error]of [
 ['empty selection',{},[],0,/Selecteer minstens één persoon/],
 ['unavailable participant',{available:ok([{user_id:first}])},[first,second],2,/niet langer beschikbaar/],
 ['unconfirmed availability rows',{available:ok(null)},[first],2,/Opslaan mislukt/],
 ['unconfirmed approved profiles',{profiles:ok(null)},[first],2,/Opslaan mislukt/],
 ['rejected availability lookup',{available:rejected('57014')},[first],2,/Opslaan mislukt/],
 ['rejected profiles lookup',{profiles:rejected('57014')},[first],2,/Opslaan mislukt/],
])test('original bulk enrollment remains all-or-nothing for '+label,async t=>{
 const f=fixture(t,options)
 await assert.rejects(api.addAvailableEventMembers(form({event_id:event,user_id:selection})),error)
 assert.equal(f.reads.length,expectReads)
 assert.deepEqual(f.writes,[])
 assert.deepEqual(f.refresh,[])
})

test('original bulk enrollment does not refresh on a partial batch receipt',async t=>{
 const f=fixture(t,{write:(_,rows)=>ok([rows[0]])})
 await assert.rejects(api.addAvailableEventMembers(form({event_id:event,user_id:[first,second]})),{cause:'platform_operation_unknown'})
 assert.equal(f.writes.length,1)
 assert.deepEqual(f.refresh,[])
})

const shiftForm={event_id:event,workplace_id:venue,user_id:first,shift_id:shift,start,end}
const capacity={data:null,error:{code:'P0001',message:'Maximumbezetting van deze werkplek wordt overschreden.'}}
for(const [label,reply,expected,shouldRefresh]of [
 ['success',ok(shift),{saved:true},true],
 ['capacity',capacity,{code:'workplace_capacity_exceeded'},false],
 ['ordinary rejection',rejected('23514'),{code:'action_failed'},false],
])test('original available staffing classifies exact '+label+' before refreshing workspaces',async t=>{
 const f=fixture(t,{write:()=>reply})
 assert.deepEqual(await api.assignAvailableCrewShift(form(shiftForm)),expected)
 assert.deepEqual(f.writes,[['upt_assign_available_crew_shift',{
  p_event:event,p_workplace:venue,p_user:first,p_role_name:'Personeel',p_start:start,p_end:end,
  p_overlap_allowed:false,p_shift_kind:'event',
 },undefined]])
 assert.deepEqual(f.refresh,shouldRefresh?['/events','/shifts','/workplaces','/operations','/tasks','/briefings']:[])
})

test('original roster setup assignment preserves duties and overlap choice',async t=>{
 const f=fixture(t,{write:()=>ok(shift)})
 assert.deepEqual(await api.assignAvailableCrewShift(form({...shiftForm,shift_kind:'setup',role_name:'Crew Lead',overlap_allowed:'on'})),{saved:true})
 assert.deepEqual(f.writes[0]?.[1],{p_event:event,p_workplace:venue,p_user:first,p_role_name:'Crew Lead',p_start:start,p_end:end,p_overlap_allowed:true,p_shift_kind:'setup'})
})

for(const [action,fields,rpc,args]of [
 ['declineShift',{shift_id:shift,reason:'  Transport unavailable  '},'upt_respond_shift',{p_shift:shift,p_response:'declined',p_reason:'Transport unavailable'}],
 ['reassignShift',{shift_id:shift,user_id:first,reason:'  Replacement arranged  '},'upt_reassign_shift',{p_shift:shift,p_user:first,p_reason:'Replacement arranged'}],
 ['cancelShift',{shift_id:shift},'upt_cancel_shift',{p_shift:shift}],
])test('original '+action+' does not refresh or replay after a definite roster rejection',async t=>{
 const f=fixture(t,{write:()=>rejected('23514')})
 await assert.rejects(api[action](form(fields)),/Opslaan mislukt/)
 assert.deepEqual(f.writes,[[rpc,args,undefined]])
 assert.deepEqual(f.refresh,[])
})

test('original staff must explain a declined shift before any write',async t=>{
 const f=fixture(t)
 await assert.rejects(api.declineShift(form({shift_id:shift})),/Geef een reden/)
 assert.deepEqual(f.writes,[])
 assert.deepEqual(f.refresh,[])
})

test('original approval stop prevents selecting a shift on incomplete account data',async t=>{
 const f=fixture(t,{approval:null})
 await assert.rejects(api.declineShift(form({shift_id:shift,reason:'Travel unavailable'})),/De aanvraag kon niet worden verwerkt/)
 assert.deepEqual(f.writes,[])
 assert.deepEqual(f.refresh,[])
})

test('original event updates distinguish a definite rejection from an unverified write',async t=>{
 const input={event_id:event,...manual,radius:'100'}
 const definite=fixture(t,{write:()=>rejected('23514')})
 assert.deepEqual(await api.updateEvent(form(input)),{code:'event_edit_rejected'})
 assert.equal(definite.writes.length,1)
 assert.deepEqual(definite.refresh,[])
 const unsure=fixture(t,{write:()=>ok({id:first})})
 await assert.rejects(api.updateEvent(form(input)),{cause:'platform_operation_unknown'})
 assert.equal(unsure.writes.length,1)
 assert.deepEqual(unsure.refresh,[])
})

test('original event duplication checks required labels and dates before writing',async t=>{
 const f=fixture(t)
 assert.deepEqual(await api.duplicateEvent(form({event_id:event})),{code:'event_edit_dates'})
 assert.deepEqual(f.writes,[])
 assert.deepEqual(f.refresh,[])
})

test('Original bulk enrollment rejects conflicting events without dropping the selected crew',async t=>{
 const f=fixture(t)
 for(const value of [event,venue,'',new File(['event'],'selector.txt')]){
  const selections=form({event_id:event,user_id:[first,second,first]})
  selections.append('event_id',value)
  await assert.rejects(api.addAvailableEventMembers(selections))
  assert.deepEqual(f.reads,[])
  assert.deepEqual(f.writes,[])
  assert.deepEqual(f.refresh,[])
 }
 await api.addAvailableEventMembers(form({event_id:event,user_id:[first,second,first]}))
 assert.equal(f.writes.length,1)
 assert.deepEqual(f.writes[0][1].map(row=>row.user_id),[first,second])
})

test('Original availability planning rejects ambiguous single controls before reserving a shift',async t=>{
 const f=fixture(t,{write:()=>ok(shift)})
 const fields={event_id:event,user_id:first,workplace_id:venue,start,end}
 for(const [name,value,conflicting] of [
  ['event_id',event,id(17)],['user_id',first,second],['workplace_id',venue,id(18)],
  ['start',start,'2032-03-01T11:00:00+01:00'],['end',end,'2032-03-01T19:00:00+01:00'],
  ['role_name','Personeel','Verantwoordelijke'],['shift_kind','event','setup'],['overlap_allowed','on','off'],
 ]){
  for(const control of [[value,value],[value,conflicting],new File(['fixture'],name+'.txt')]){
   await assert.rejects(api.assignAvailableCrewShift(form({...fields,[name]:control})),undefined,name)
  }
 }
 assert.deepEqual(f.writes,[])
 assert.deepEqual(f.refresh,[])
 assert.deepEqual(await api.assignAvailableCrewShift(form(fields)),{saved:true})
 assert.deepEqual(await api.assignAvailableCrewShift(form({...fields,role_name:'Crew planning',shift_kind:'setup',overlap_allowed:'on'})),{saved:true})
 assert.deepEqual(f.writes.map(([name,args])=>[name,args]),[
  ['upt_assign_available_crew_shift',{p_event:event,p_workplace:venue,p_user:first,p_role_name:'Personeel',p_start:start,p_end:end,p_overlap_allowed:false,p_shift_kind:'event'}],
  ['upt_assign_available_crew_shift',{p_event:event,p_workplace:venue,p_user:first,p_role_name:'Crew planning',p_start:start,p_end:end,p_overlap_allowed:true,p_shift_kind:'setup'}],
 ])
})

for(const [label,opts,error] of [
 ['duplicate role observations',{profiles:ok([{id:first,role:'responsible_lead'},{id:first,role:'staff'},{id:second,role:'staff'}])},/Beschikbaarheid kon niet worden gecontroleerd/],
 ['missing role information',{profiles:ok([{id:first,role:null},{id:second,role:'staff'}])},/Beschikbaarheid kon niet worden gecontroleerd/],
 ['known empty availability',{available:ok([])},/niet langer beschikbaar/],
 ['known empty approvals',{profiles:ok([])},/niet langer beschikbaar/],
])test('Original bulk enrollment does not write or refresh after '+label,async t=>{
 const f=fixture(t,opts)
 await assert.rejects(api.addAvailableEventMembers(form({event_id:event,user_id:[first,second]})),error)
 assert.deepEqual(f.reads.map(([name])=>name).sort(),['event_availability','upt_admin_profiles'])
 assert.deepEqual(f.writes,[])
 assert.deepEqual(f.refresh,[])
})


test('Original roster responses preserve supplementary characters at the PostgreSQL limits',async t=>{
 const f=fixture(t)
 const availability={event_id:event,response:'cannot',setup_available:'no',breakdown_available:'yes'}
 const fullAvailability='É'+ '🚲'.repeat(999)
 const fullDecline='È'+ '🎧'.repeat(499)
 assert.deepEqual(await api.setEventAvailability(form({...availability,reason:' '+fullAvailability+' '})),{saved:true})
 await api.declineShift(form({shift_id:shift,reason:' '+fullDecline+' '}))
 assert.deepEqual(f.writes.map(([rpc,args])=>[rpc,args.p_reason]),[
  ['upt_set_event_availability_with_reason',fullAvailability],['upt_respond_shift',fullDecline],
 ])
})

test('Original over-limit roster reasons and short decline reasons never write or refresh',async t=>{
 const f=fixture(t)
 const availability={event_id:event,response:'cannot',setup_available:'no',breakdown_available:'yes'}
 await assert.rejects(api.setEventAvailability(form({...availability,reason:'É'.repeat(1001)})),/1.000 tekens/)
 await assert.rejects(api.declineShift(form({shift_id:shift,reason:'É'.repeat(501)})),/500 tekens/)
 await assert.rejects(api.declineShift(form({shift_id:shift,reason:'🚲🎧'})),/Geef een reden/)
 assert.deepEqual(f.writes,[])
 assert.deepEqual(f.refresh,[])
})
