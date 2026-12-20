import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const lib=new URL('../lib/',import.meta.url), paths=['actions/personnel.ts','actions/onboarding.ts']
const targets=paths.map(path=>new URL(path,lib).href)
const key=Symbol.for('upt.confirmed.account.actions')
const state='globalThis[Symbol.for("upt.confirmed.account.actions")]'
const bridge=source=>({url:'data:text/javascript,'+encodeURIComponent(source),shortCircuit:true})
const hooks=registerHooks({resolve(id,context,next){
 if(!targets.includes(context.parentURL))return next(id,context)
 if(id==='@/lib/supabase/crew-server')return bridge('export const createClient=async()=>'+state+'.db')
 if(id==='@/lib/client-error-message')return bridge('export const humanizeAppError=()=>"fixture request refused"')
 if(id==='@/lib/save-success')return bridge('export const revalidatePath=async path=>'+state+'.log.push(["refresh",path])')
 if(id.startsWith('@/lib/'))return next(new URL(id.slice(6)+'.ts',lib).href,context)
 return next(id,context)
}})
const [{deletePersonnel,setPersonnelBlock,setPersonnelRole},{completeEventOnboardingStep}]
 =await Promise.all(targets.map(url=>import(url))).finally(()=>hooks.deregister())

const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0')
const [actor,target,event]=[1,2,3].map(id)
const good={data:true,error:null}
const fd=new FormData()
for(const [k,v] of Object.entries({user_id:target,role:'staff',blocked:'true',event_id:event,step:'briefing'}))fd.set(k,v)
const handlers=[deletePersonnel,setPersonnelBlock,setPersonnelRole,completeEventOnboardingStep]
function fixture(t,opts={}){
 const log=[]
 globalThis[key]={log,db:{
  auth:{getUser:async()=>opts.session??{data:{user:{id:actor}},error:null}},
  rpc(name,args){
   log.push(['rpc',name])
   if(name==='upt_is_admin'||name==='upt_is_approved')return Promise.resolve(opts.gate??good)
   if(name==='upt_visible_operational_profiles'){
    const query={select:()=>query,eq:()=>query,maybeSingle:async()=>({data:{id:opts.profileId??target,profile_photo_url:Object.hasOwn(opts,'photo')?opts.photo:'fixture-photo'},error:null})}
    return query
   }
   if(name==='upt_complete_event_onboarding_step'){
    assert.deepEqual(args,{p_event:event,p_step:'briefing'})
    const pending=opts.onboarding instanceof Error?Promise.reject(opts.onboarding):
     Promise.resolve(opts.onboarding??{data:null,error:null})
    return Object.assign(pending,{retry(value){assert.equal(value,false);return this},abortSignal(signal){assert.ok(signal instanceof AbortSignal);return this}})
   }
   if(name==='upt_admin_set_personnel_block'){
    assert.equal(args.p_user,target)
    const result=Object.hasOwn(opts,'block')?opts.block:{data:null,error:null}
    return Object.assign(result instanceof Error?Promise.reject(result):Promise.resolve(result),{
     retry(value){assert.equal(value,false);return this},
     abortSignal(signal){assert.ok(signal instanceof AbortSignal);return this},
    })
   }
   if(name==='upt_admin_set_account'&&args.p_role==='__delete__')return Promise.resolve(opts.deletion??{data:null,error:null})
   if(name==='upt_admin_set_account'){
    assert.deepEqual(args,{p_user:opts.roleTarget??target,p_approved:true,p_role:opts.selectedRole??'staff'})
    const reply=Object.hasOwn(opts,'role')?opts.role:{data:null,error:null}
    return {retry(value){assert.equal(value,false);return this},abortSignal(signal){
     assert.ok(signal instanceof AbortSignal)
     if(typeof reply==='function')return reply(signal)
     return reply instanceof Error?Promise.reject(reply):Promise.resolve(reply)
    },then(resolve,reject){
     return (reply instanceof Error?Promise.reject(reply):Promise.resolve(reply)).then(resolve,reject)
    }}
   }
   return Promise.resolve({data:null,error:null})
  },
  from(table){log.push(['lookup',table]);return {select:()=>({eq:async()=>({data:opts.missingAttachments?null:opts.emptyAttachments?[]:[{storage_path:'fixture-item'}],error:null})})}},
  storage:{from(bucket){return {remove:async()=>{log.push(['remove',bucket]);return {error:opts.cleanupBucket===bucket?{message:'Fixture cleanup outage'}:null}}}}},
 }}
 t.after(()=>delete globalThis[key])
 return log
}
test('a session read error prevents any Personnel or onboarding operation',async t=>{
 const log=fixture(t,{session:{data:{user:{id:actor}},error:{code:'unavailable'}}})
 for(const run of handlers)await assert.rejects(run(fd),/Aanmelden vereist/)
 assert.deepEqual(log,[])
})
test('unconfirmed Admin or onboarding access stops before any data reads or writes',async t=>{
 const log=fixture(t,{gate:{data:true,error:{code:'unavailable'}}})
 for(const run of handlers)await assert.rejects(run(fd),/Geen toegang|NOG NIET GOEDGEKEURD/)
 assert.deepEqual(log,[['rpc','upt_is_admin'],['rpc','upt_is_admin'],['rpc','upt_is_admin'],['rpc','upt_is_approved']])
})
test('personnel account refusal leaves all media untouched',async t=>{
 const log=fixture(t,{deletion:{error:{message:'Material still outstanding'},data:null}})
 await assert.rejects(deletePersonnel(fd))
 assert.equal(log.some(row=>row[0]==='remove'),false)
 assert.deepEqual(log.at(-1),['rpc','upt_admin_set_account'])
})
test('personnel verifies exact profile before it touches records or objects',async t=>{
 const log=fixture(t,{profileId:event})
 await assert.rejects(deletePersonnel(fd),/niet veilig worden gecontroleerd/)
 assert.equal(log.some(row=>row[0]==='remove'||row[1]==='upt_admin_set_account'),false)
})
test('a confirmed fixture account removal precedes only its existing media cleanup',async t=>{
 const log=fixture(t)
 await deletePersonnel(fd)
 assert.deepEqual(log.filter(x=>x[0]==='remove'||x[1]==='upt_admin_set_account'),[
  ['rpc','upt_admin_set_account'],['remove','work-media'],['remove','profile-photos'],
 ])
})
test('missing attachment evidence prevents an account or media deletion',async t=>{
 const log=fixture(t,{missingAttachments:true})
 await assert.rejects(deletePersonnel(fd),/niet veilig worden gecontroleerd/)
 assert.equal(log.some(row=>row[0]==='remove'||row[1]==='upt_admin_set_account'),false)
})
test('an absent block choice cannot default into an account unblock',async t=>{
 const log=fixture(t)
 const incomplete=new FormData()
 incomplete.set('user_id',target)
 await assert.rejects(setPersonnelBlock(incomplete))
 assert.deepEqual(log,[['rpc','upt_is_admin']])
})


test('onboarding does not refresh or replay when the saved step is unconfirmed',async t=>{
 for(const onboarding of [{data:[],error:null},{data:null},{error:null},Error('lost reply')]){
  const log=fixture(t,{onboarding})
  await assert.rejects(completeEventOnboardingStep(fd),{name:'CrewConfirmationUnconfirmed'})
  assert.deepEqual(log,[['rpc','upt_is_approved'],['rpc','upt_complete_event_onboarding_step']])
 }
 const log=fixture(t,{onboarding:{data:null,error:{code:'P0001',message:'private fixture'}}})
 await assert.rejects(completeEventOnboardingStep(fd),/voorbereidingsstap kon niet/)
 assert.deepEqual(log,[['rpc','upt_is_approved'],['rpc','upt_complete_event_onboarding_step']])
 const confirmed=fixture(t)
 await completeEventOnboardingStep(fd)
 assert.deepEqual(confirmed,[['rpc','upt_is_approved'],['rpc','upt_complete_event_onboarding_step'],['refresh','/onboarding'],['refresh','/events']])
})

test('a personnel block action with an unclear receipt never reports success or refreshes',async t=>{
 for(const block of [{data:[],error:null},{data:null},{error:null},Error('connection closed')]){
  const log=fixture(t,{block})
  await assert.rejects(setPersonnelBlock(fd),{name:'CrewConfirmationUnconfirmed'})
  assert.deepEqual(log,[['rpc','upt_is_admin'],['rpc','upt_admin_set_personnel_block']])
 }
 const refused=fixture(t,{block:{data:null,error:{code:'P0001',message:'fixture denied'}}})
 await assert.rejects(setPersonnelBlock(fd),/niet opgeslagen/)
 assert.deepEqual(refused,[['rpc','upt_is_admin'],['rpc','upt_admin_set_personnel_block']])
 const confirmed=fixture(t)
 await setPersonnelBlock(fd)
 assert.ok(confirmed.some(x=>x[0]==='refresh'))
})


test('the legacy role action never refreshes without an exact void confirmation',async t=>{
 for(const role of [{error:null},{data:[],error:null},Error('connection closed')]){
  const log=fixture(t,{role})
  await assert.rejects(setPersonnelRole(fd),{name:'CrewConfirmationUnconfirmed'})
  assert.deepEqual(log,[['rpc','upt_is_admin'],['rpc','upt_admin_set_account']])
 }
 const log=fixture(t)
 await setPersonnelRole(fd)
 assert.equal(log.filter(row=>row[1]==='upt_admin_set_account').length,1)
 assert.deepEqual(log.filter(row=>row[0]==='refresh').map(row=>row[1]),['/crew','/personnel','/workplaces','/events','/'])
})

test('the legacy role action bounds a stalled confirmation and never refreshes afterward',{timeout:1500},async t=>{
 const started=Promise.withResolvers(),release=Promise.withResolvers()
 const log=fixture(t,{role(signal){started.resolve(signal);return release.promise}})
 t.mock.timers.enable({apis:['setTimeout']})
 try{
  const pending=assert.rejects(setPersonnelRole(fd),{name:'CrewConfirmationUnconfirmed'})
  const signal=await started.promise
  t.mock.timers.tick(8000)
  await pending
  assert.equal(signal.aborted,true)
  release.resolve({data:null,error:null})
  await new Promise(resolve=>setImmediate(resolve))
  assert.deepEqual(log,[['rpc','upt_is_admin'],['rpc','upt_admin_set_account']])
 }finally{release.resolve({data:null,error:null});t.mock.timers.reset()}
})

test('original staff role save uses the explicit default and distinguishes a definite business rejection',async t=>{
 const make=(user,role)=>{
  const form=new FormData()
  form.set('user_id',user)
  if(role)form.set('role',role)
  return form
 }
 const omitted=fixture(t)
 await setPersonnelRole(make(target))
 assert.deepEqual(omitted.filter(row=>row[0]==='rpc'),[['rpc','upt_is_admin'],['rpc','upt_admin_set_account']])
 const declined=fixture(t,{selectedRole:'responsible_lead',role:{data:null,error:{code:'P0001'}}})
 await assert.rejects(setPersonnelRole(make(target,'responsible_lead')),/Rolwijziging niet uitgevoerd/)
 assert.deepEqual(declined,[['rpc','upt_is_admin'],['rpc','upt_admin_set_account']])
 const ownRoleUnchanged=fixture(t,{roleTarget:actor,selectedRole:'admin'})
 await setPersonnelRole(make(actor,'admin'))
 assert.equal(ownRoleUnchanged.filter(row=>row[1]==='upt_admin_set_account').length,1)
 const demotion=fixture(t)
 await assert.rejects(setPersonnelRole(make(actor,'staff')),/eigen beheerderstoegang/)
 assert.deepEqual(demotion,[['rpc','upt_is_admin']])
})

test('original personnel account cleanup surfaces remaining assets without assuming the account write failed',async t=>{
 const none=fixture(t,{photo:null,emptyAttachments:true})
 await deletePersonnel(fd)
 assert.equal(none.filter(row=>row[1]==='upt_admin_set_account').length,1)
 assert.equal(none.some(([kind])=>kind==='remove'),false)
 assert.ok(none.some(([kind,route])=>kind==='refresh'&&route==='/personnel'))
 for(const [cleanupBucket,message,attempted] of [
  ['work-media','Account verwijderd; werkbestanden niet opgeruimd.',['work-media']],
  ['profile-photos','Account verwijderd; profielfoto niet opgeruimd.',['work-media','profile-photos']],
 ]){
  const f=fixture(t,{cleanupBucket})
  await assert.rejects(deletePersonnel(fd),{message})
  assert.equal(f.filter(row=>row[1]==='upt_admin_set_account').length,1)
  assert.deepEqual(f.filter(row=>row[0]==='remove').map(([,bucket])=>bucket),attempted)
  assert.equal(f.some(row=>row[0]==='refresh'),false)
 }
})

test('original personnel keeps the administrator’s current account unchanged on accidental block or remove',async t=>{
 const own=new FormData()
 own.set('user_id',actor)
 own.set('blocked','true')
 for(const [handler,phrase] of [[deletePersonnel,/eigen account niet verwijderen/],[setPersonnelBlock,/eigen account niet blokkeren/]]){
  const called=fixture(t)
  await assert.rejects(handler(own),phrase)
  assert.deepEqual(called,[['rpc','upt_is_admin']])
 }
})
