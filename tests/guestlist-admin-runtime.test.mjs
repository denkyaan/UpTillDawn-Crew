import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const source=new URL('../lib/actions/guestlist.ts',import.meta.url).href
const slot=Symbol.for('upt.guestlist.admin.fixture')
const state='globalThis[Symbol.for("upt.guestlist.admin.fixture")]'
const hook=registerHooks({resolve(id,ctx,next){
 if(ctx.parentURL===source){
  if(id==='@/lib/supabase/crew-server')return {url:'data:text/javascript,export const createClient=async()=>'+state+'.db',shortCircuit:true}
  if(id==='@/lib/server-locale')return {url:'data:text/javascript,export const requestUiLocale=async()=>"nl"',shortCircuit:true}
  if(id==='@/lib/request-deadline')return next(new URL('../request-deadline.ts',source).href,ctx)
  if(id==='@/lib/guestlist-create-receipt-copy')return next(new URL('../guestlist-create-receipt-copy.ts',source).href,ctx)
  if(id==='@/lib/save-success')return {url:'data:text/javascript,export const revalidatePath=async path=>'+state+'.paths.push(path)',shortCircuit:true}
 }
 return next(id,ctx)
}})
const actions=await import(source).finally(()=>hook.deregister())

const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0')
const event=id(1),entry=id(2),workplace=id(3),actor=id(4)
const ok={data:null,error:null}
const flag={data:true,error:null}
const cases=[
 ['addGuestlistEntry',{event_id:event,name:'  Fictieve artiest  ',entry_type:'artist',spots:'3',notes:' Bel afspraak '},
  'upt_guestlist_add_entry',{p_event:event,p_name:'Fictieve artiest',p_entry_type:'artist',p_spots:3,p_notes:'Bel afspraak'}],
 ['updateGuestlistEntry',{entry_id:entry,name:' Fictieve gast ',entry_type:'guest',spots:'1',notes:' '},
  'upt_guestlist_update_entry',{p_entry:entry,p_name:'Fictieve gast',p_entry_type:'guest',p_spots:1,p_notes:undefined}],
 ['removeGuestlistEntry',{entry_id:entry},'upt_guestlist_remove_entry',{p_entry:entry}],
 ['setBackstageWorkplace',{event_id:event,workplace_id:workplace},'upt_guestlist_set_backstage_workplace',{p_event:event,p_workplace:workplace}],
 ['setArtistHospitality',{entry_id:entry,drinks:' Water ',hospitality_notes:' '.repeat(2)+'x'.repeat(3001)},
  'upt_guestlist_set_artist_hospitality',{p_entry:entry,p_drinks:'Water',p_notes:'x'.repeat(3000)}],
]
function form(fields){
 const result=new FormData()
 for(const [key,value] of Object.entries(fields))result.set(key,value)
 return result
}
function fixture(t,opts={}){
 const calls=[],paths=[]
 globalThis[slot]={paths,db:{
  auth:{getUser:async()=>opts.session??{data:{user:{id:actor}},error:null}},
  rpc:(name,args)=>{
   calls.push([name,args])
   if(name==='upt_is_approved')return Promise.resolve(opts.approved??flag)
   if(name==='upt_is_admin')return Promise.resolve(opts.admin??flag)
   const result=opts.response??(name==='upt_guestlist_add_entry'?{data:entry,error:null}:ok)
   if(!['upt_guestlist_add_entry','upt_guestlist_update_entry','upt_guestlist_remove_entry'].includes(name))return Promise.resolve(result)
   return {retry(enabled){assert.equal(enabled,false);return this},abortSignal(signal){
    assert.ok(signal instanceof AbortSignal)
    return Promise.resolve(opts.transport?opts.transport(signal):result)
   }}
  },
 }}
 t.after(()=>delete globalThis[slot])
 return {calls,paths}
}
const authCalls=[['upt_is_approved',undefined],['upt_is_admin',{uid:actor}]]
for(const [action,values,rpc,args] of cases){
 test(action+' writes only the intended data and refreshes the same views',async t=>{
  const {calls,paths}=fixture(t)
  await actions[action](form(values))
  assert.deepEqual(calls,[...authCalls,[rpc,args]])
  assert.deepEqual(paths,['/guestlist','/admin/platform'])
 })
 test(action+' does not refresh or repeat a refused write',async t=>{
  const {calls,paths}=fixture(t,{response:{data:null,error:{message:'Wijziging geweigerd'}}})
  await assert.rejects(actions[action](form(values)),/Wijziging geweigerd/)
  assert.deepEqual(calls,[...authCalls,[rpc,args]])
  assert.deepEqual(paths,[])
 })
}

for(const [label,opts,count] of [
 ['no session',{session:{data:{user:null},error:null}},0],
 ['session check failed',{session:{data:{user:{id:actor}},error:{message:'unavailable'}}},0],
 ['unapproved account',{approved:{data:false,error:null}},2],
 ['approval check unavailable',{approved:{data:true,error:{message:'unavailable'}}},2],
 ['role check unavailable',{admin:{data:true,error:{message:'unavailable'}}},2],
 ['unconfirmed role result',{admin:{data:'true',error:null}},2],
])test('guestlist refuses writes after '+label,async t=>{
 const {calls,paths}=fixture(t,opts)
 await assert.rejects(actions.addGuestlistEntry(form(cases[0][1])),/Aanmelden vereist|Geen toegang/)
 assert.deepEqual(calls,authCalls.slice(0,count))
 assert.deepEqual(paths,[])
})

for(const [title,action,fields] of [
 ['blank names','addGuestlistEntry',{...cases[0][1],name:' '}],
 ['fractional guest counts','updateGuestlistEntry',{...cases[1][1],spots:'1.5'}],
 ['blank guest counts','updateGuestlistEntry',{...cases[1][1],spots:''}],
 ['whitespace guest counts','updateGuestlistEntry',{...cases[1][1],spots:'  '}],
 ['missing guest counts','updateGuestlistEntry',{entry_id:entry,name:'Fictieve gast',entry_type:'guest'}],
 ['unknown guest categories','updateGuestlistEntry',{...cases[1][1],entry_type:'unknown'}],
 ['missing entry','removeGuestlistEntry',{}],
 ['wrong workplace ID type','setBackstageWorkplace',{...cases[3][1],workplace_id:'not-an-id'}],
])test('guestlist refuses '+title+' before sending a write',async t=>{
 const {calls,paths}=fixture(t)
 await assert.rejects(actions[action](form(fields)))
 assert.deepEqual(calls,authCalls)
 assert.deepEqual(paths,[])
})

for(const data of [null,'','record unknown'])test('guestlist creation does not treat an unconfirmed entry as saved: '+String(data),async t=>{
 const {calls,paths}=fixture(t,{response:{data,error:null}})
 await assert.rejects(actions.addGuestlistEntry(form(cases[0][1])),/niet bevestigd/)
 assert.deepEqual(calls,[...authCalls,[cases[0][2],cases[0][3]]])
 assert.deepEqual(paths,[])
})


for(const [action,values,rpc,args] of cases.slice(1,3)){
 test(action+' releases a stalled change as unconfirmed, with no replay or cache refresh',async t=>{
  const entered=Promise.withResolvers(),reply=Promise.withResolvers()
  t.mock.timers.enable({apis:['setTimeout']})
  const {calls,paths}=fixture(t,{transport:signal=>{entered.resolve(signal);return reply.promise}})
  const pending=assert.rejects(actions[action](form(values)),/Controleer eerst de gastenlijst/)
  const signal=await entered.promise
  try{
   assert.equal(signal.aborted,false)
   t.mock.timers.tick(8_000)
   await pending
   assert.equal(signal.aborted,true)
   assert.deepEqual(calls,[...authCalls,[rpc,args]])
   assert.deepEqual(paths,[])
  }finally{reply.resolve(ok)}
  await new Promise(resolve=>setImmediate(resolve))
  assert.deepEqual(paths,[])
  assert.equal(calls.length,3)
 })
 test(action+' does not mistake an incomplete RPC envelope for void success',async t=>{
  const {calls,paths}=fixture(t,{response:{data:undefined,error:null}})
  await assert.rejects(actions[action](form(values)),/Controleer eerst de gastenlijst/)
  assert.deepEqual(calls,[...authCalls,[rpc,args]])
  assert.deepEqual(paths,[])
 })
}

test('original signed guest entry defaults omitted spots to one and never creates placeholder notes',async t=>{
 const {calls,paths}=fixture(t)
 await actions.addGuestlistEntry(form({event_id:event,name:'Fictieve gast',entry_type:'guest'}))
 assert.deepEqual(calls,[...authCalls,['upt_guestlist_add_entry',{
  p_event:event,p_name:'Fictieve gast',p_entry_type:'guest',p_spots:1,p_notes:undefined,
 }]])
 assert.deepEqual(paths,['/guestlist','/admin/platform'])
})

test('original guestlist honors edited notes and lets operators clear artist drinks and backstage notes explicitly',async t=>{
 const {calls,paths}=fixture(t)
 await actions.updateGuestlistEntry(form({...cases[1][1],notes:' Nieuw ontvangstpunt '}))
 await actions.setArtistHospitality(form({entry_id:entry}))
 await actions.setArtistHospitality(form({entry_id:entry,drinks:' ',hospitality_notes:' '}))
 assert.deepEqual(calls.filter(([name])=>name.startsWith('upt_guestlist_')),[
  [cases[1][2],{...cases[1][3],p_notes:'Nieuw ontvangstpunt'}],
  ['upt_guestlist_set_artist_hospitality',{p_entry:entry,p_drinks:undefined,p_notes:undefined}],
  ['upt_guestlist_set_artist_hospitality',{p_entry:entry,p_drinks:undefined,p_notes:undefined}],
 ])
 assert.deepEqual(paths,Array.from({length:3},()=>['/guestlist','/admin/platform']).flat())
})

test('original guestlist acknowledges neither interrupted creation nor a change that carries a database error',async t=>{
 const failed=fixture(t,{transport:()=>Promise.reject(TypeError('fixture connection gone'))})
 await assert.rejects(actions.addGuestlistEntry(form(cases[0][1])),/niet bevestigd/)
 assert.deepEqual(failed.calls,[...authCalls,[cases[0][2],cases[0][3]]])
 assert.deepEqual(failed.paths,[])
 const uncertain=fixture(t,{response:{data:null,error:undefined}})
 await assert.rejects(actions.removeGuestlistEntry(form(cases[2][1])),/Controleer eerst de gastenlijst/)
 assert.deepEqual(uncertain.calls,[...authCalls,[cases[2][2],cases[2][3]]])
 assert.deepEqual(uncertain.paths,[])
})
