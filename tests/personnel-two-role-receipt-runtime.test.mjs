import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const source=new URL('../lib/actions/personnel-dual-roles.ts',import.meta.url).href
const slot=Symbol.for('upt.personnel.receipt.fixture')
const state='globalThis[Symbol.for("upt.personnel.receipt.fixture")]'
const bridge=(script)=>({url:'data:text/javascript,'+encodeURIComponent(script),shortCircuit:true})
const imports=registerHooks({resolve(id,context,next){
 if(context.parentURL===source){
  if(id==='next/cache')return bridge('export const revalidatePath=path=>'+state+'.paths.push(path)')
  if(id==='next/navigation')return bridge('export const redirect=path=>{'+state+'.redirects.push(path);throw Error("fixture redirect")}')
  if(id==='@/lib/supabase/crew-server')return bridge('export const createClient=async()=>'+state+'.db')
  if(id==='@/lib/actions/auth')return bridge('export const getCurrentUser=async()=>'+state+'.actor')
  if(id==='@/lib/personnel-workspace'||id==='@/lib/personnel-role-revision'||id==='@/lib/request-deadline')
   return next(new URL('../'+id.split('/').at(-1)+'.ts',source).href,context)
 }
 return next(id,context)
}})
const {savePersonnelRoleSlot}=await import(source).finally(()=>imports.deregister())

const id='10000000-0000-4000-8000-000000000001'
const timestamp='2026-12-01T04:30:45.123456+00:00'
const valid={user_id:id,roles_revision:timestamp,role_one:'staff',role_two:'promotion',save_slot:'1',personnel_origin:'administration'}
const exact={roleOne:'staff',roleTwo:'promotion'}
const stateInit={error:null}
function form(partial={}){
 const f=new FormData()
 for(const [k,v] of Object.entries({...valid,...partial}))if(v!==null)f.set(k,v)
 return f
}
function fixture(t,{actor={realIsAdmin:true,isAdmin:true,approved:true,account_blocked:false},data=exact,error=null,stalled=false}={}){
 const calls=[],paths=[],redirects=[],signals=[]
 globalThis[slot]={actor,paths,redirects,db:{rpc(name,args){calls.push([name,args])
  const q={retry(enabled){assert.equal(enabled,false);return q},abortSignal(signal){assert.ok(signal instanceof AbortSignal);signals.push(signal);return q},
   then(resolve,reject){return (stalled?new Promise(()=>{}):Promise.resolve({data,error})).then(resolve,reject)}}
  return q
 }}}
 t.after(()=>delete globalThis[slot])
 return {calls,paths,redirects,signals}
}
test('exact receipt refreshes the admin views and preserves the originating portal',async t=>{
 const f=fixture(t)
 await assert.rejects(savePersonnelRoleSlot(stateInit,form()),/fixture redirect/)
 assert.deepEqual(f.calls,[['upt_admin_set_personnel_roles_if_current',{
  p_user:id,p_role_one:'staff',p_role_two:'promotion',p_confirm_head:false,p_expected_updated_at:timestamp,p_save_slot:1,
 }]])
 assert.ok(f.paths.includes('/portals/administration/personnel'))
 assert.deepEqual(f.redirects,['/portals/administration/personnel?view=approvals&feedback=roles_saved&user='+id])
})

for(const [label,data] of [
 ['no receipt',null],['array',[exact]],['missing slot',{roleOne:'staff'}],
 ['different slot',{roleOne:'staff',roleTwo:'administration'}],['wrong primary role',{roleOne:'promotion',roleTwo:'staff'}],
]){
 test('role save never reports success for '+label,async t=>{
  const f=fixture(t,{data})
  assert.deepEqual(await savePersonnelRoleSlot(stateInit,form()),{error:null,reload:true,unconfirmed:true})
  assert.equal(f.calls.length,1)
  assert.deepEqual(f.paths,[])
  assert.deepEqual(f.redirects,[])
 })
}

test('removing the second role accepts only an explicit null in its receipt',async t=>{
 const f=fixture(t,{data:{roleOne:'staff',roleTwo:null}})
 await assert.rejects(savePersonnelRoleSlot(stateInit,form({role_two:'none',save_slot:'2',personnel_origin:null})),/fixture redirect/)
 assert.equal(f.calls[0][1].p_role_two,null)
 assert.equal(f.calls[0][1].p_save_slot,2)
 assert.deepEqual(f.redirects,['/personnel?feedback=roles_saved&user='+id])
})

for(const [label,fields,expected] of [
 ['missing revision',{roles_revision:null},{error:null,reload:true}],
 ['invalid revision',{roles_revision:'old'},{error:null,reload:true}],
 ['wrong identifier',{user_id:'unknown'},/Ongeldige rolkeuze/],
 ['wrong slot',{save_slot:'3'},/Ongeldige rolkeuze/],
 ['same roles',{role_one:'staff',role_two:'staff'},/verschillend/],
 ['conflicting event roles',{role_two:'responsible_lead'},/niet toegestaan/],
 ['conflicting leadership roles',{role_one:'head',role_two:'right_hand'},/niet toegestaan/],
 ['leadership already includes administration',{role_one:'administration',role_two:'head'},/niet toegestaan/],
]){
 test('role form handles '+label+' without writes',async t=>{
  const f=fixture(t)
  const result=await savePersonnelRoleSlot(stateInit,form(fields))
  if(expected instanceof RegExp)assert.match(result.error,expected)
  else assert.deepEqual(result,expected)
  assert.deepEqual(f.calls,[])
  assert.deepEqual(f.redirects,[])
 })
}

test('a stale version returns to explicit reload, not the success route',async t=>{
 const f=fixture(t,{error:{code:'40001'}})
 assert.deepEqual(await savePersonnelRoleSlot(stateInit,form()),{error:null,reload:true})
 assert.equal(f.calls.length,1)
 assert.deepEqual(f.redirects,[])
})

test('Original role save times out exactly once and keeps the existing page for verification',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 const f=fixture(t,{stalled:true})
 const pending=savePersonnelRoleSlot(stateInit,form())
 await new Promise(resolve=>setImmediate(resolve))
 assert.equal(f.calls.length,1)
 t.mock.timers.tick(6000)
 const result=await Promise.race([pending,new Promise(resolve=>setImmediate(()=>resolve('save still pending')))])
 assert.deepEqual(result,{error:null,reload:true,unconfirmed:true})
 assert.equal(f.signals[0].aborted,true)
 assert.equal(f.calls.length,1)
 assert.deepEqual(f.paths,[])
 assert.deepEqual(f.redirects,[])
})

test('Original role save reports confirmed business refusals without changing the current portal',async t=>{
 t.mock.method(console,'error',()=>{})
 for(const [code,expected] of [
  ['23514',/Draag eerst/],['42501',/Alleen de Hoofdadmin/],['23505',/al toegewezen/],
  ['22023',/rolcombinatie/],['PGRST000',/niet uitgevoerd/],
 ]){
  const f=fixture(t,{error:{code}})
  const state=await savePersonnelRoleSlot(stateInit,form())
  assert.match(state.error,expected)
  assert.equal(f.calls.length,1)
  assert.equal(f.signals.length,1)
  assert.deepEqual(f.redirects,[])
 }
})

test('the Original personnel form distinguishes an omitted second role from an unavailable or overlapping choice',async t=>{
 const clear=fixture(t,{data:{roleOne:'staff',roleTwo:null}})
 await assert.rejects(savePersonnelRoleSlot(stateInit,form({role_two:null,save_slot:'2'})),/fixture redirect/)
 assert.equal(clear.calls[0][1].p_role_two,null)
 for(const [fields,error] of [
  [{role_two:'retired promotion tier'},/Ongeldige rolkeuze/],
  [{role_one:'responsible_lead',role_two:'staff'},/niet toegestaan/],
  [{role_one:'left_hand',role_two:'administration'},/niet toegestaan/],
 ]){
  const pending=fixture(t)
  assert.match((await savePersonnelRoleSlot(stateInit,form(fields))).error,error)
  assert.deepEqual(pending.calls,[])
  assert.deepEqual(pending.redirects,[])
 }
})

test('a standard personnel colleague sees that role editing belongs to an administrator and retains the current view',async t=>{
 const f=fixture(t,{actor:{realIsAdmin:false,isAdmin:false,approved:true,account_blocked:false}})
 assert.deepEqual(await savePersonnelRoleSlot(stateInit,form()),{error:'Je hebt geen toestemming om rollen te wijzigen.'})
 assert.deepEqual(f.calls,[])
 assert.deepEqual(f.paths,[])
 assert.deepEqual(f.redirects,[])
})
