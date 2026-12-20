import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const context='globalThis.personnelApprovalFixture'
const stubs={
 '@/lib/supabase/crew-server':'export const createClient=async()=>'+context+'.db',
 '@/lib/save-success':'export const revalidatePath=async path=>'+context+'.effects.push(path);export const markSaveSuccess=async()=>{}',
 '@/lib/actions/auth':'export const getCurrentUser=async()=>({isAdmin:true})',
 '@/lib/geoapify':'export const geocodeGeoapify=async()=>{throw Error("no real provider")};export const drivingRouteGeoapify=geocodeGeoapify',
 'next/navigation':'export const redirect=path=>{throw Error(path)}',
 'server-only':'export {}',
}
const hook=registerHooks({resolve(id,s,next){
 if(stubs[id])return {url:'data:text/javascript,'+encodeURIComponent(stubs[id]),shortCircuit:true}
 if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,s)
 return next(id,s)
}})
const {approvePersonnelAccount,setAccountStatus}=await import('../lib/actions/uptilldawn.ts').finally(()=>hook.deregister())



const actor='10000000-0000-4000-8000-000000000001'
const target='10000000-0000-4000-8000-000000000002'
const next='10000000-0000-4000-8000-000000000003'
const ok=(data=null)=>({data,error:null})
const account='upt_admin_set_account',gate='upt_require_first_profile',pending='upt_admin_pending_profiles'
const form=(values={})=>{const fd=new FormData();for(const [k,v] of Object.entries({user_id:target,role:'staff',status:'approved',...values}))fd.set(k,v);return fd}
function setup(t,results={}){
 const calls=[],effects=[]
 globalThis.personnelApprovalFixture={effects,db:{
  auth:{getUser:async()=>ok({user:{id:actor}})},
  rpc(name,args){
   calls.push([name,args])
   if(name==='upt_is_approved'||name==='upt_is_admin')return Promise.resolve(ok(true))
   const out=Object.hasOwn(results,name)?results[name]:ok()
   const read=async()=>{if(out instanceof Error)throw out;return out}
   if(name===pending){
    let signal
    const q={select:()=>q,neq:()=>q,order:()=>q,limit:()=>q,
     retry:enabled=>{assert.equal(enabled,false);return q},
     abortSignal:value=>{assert.ok(value instanceof AbortSignal);signal=value;return q},
     maybeSingle:()=>typeof out==='function'?out(signal):read(),
    }
    return q
   }
   if(name===account||name===gate){
    if(typeof out==='function')return {then(resolve,reject){return out(undefined).then(resolve,reject)},retry(enabled){assert.equal(enabled,false);return this},abortSignal:out}
    const result=read()
    return Object.assign(result,{retry(enabled){assert.equal(enabled,false);return this},abortSignal(signal){assert.ok(signal instanceof AbortSignal);return this}})
   }
   return read()
  }
 }}
 t.after(()=>delete globalThis.personnelApprovalFixture)
 return {calls,effects}
}
test('confirmed approval focuses the next exact pending profile inside Administration',async t=>{
 const f=setup(t,{[pending]:ok({id:next})})
 await assert.rejects(approvePersonnelAccount(form({personnel_origin:'administration'})),{message:'/portals/administration/personnel?view=approvals&feedback=approved&user='+next+'&focus=approval'})
 assert.deepEqual(f.calls.slice(2),[[account,{p_user:target,p_approved:true,p_role:'staff'}],[gate,{p_user:target}],[pending,undefined]])
 assert.deepEqual(f.effects,['/personnel','/portals/administration/personnel','/crew','/notifications'])
})
test('an unavailable, invalid or stale queue cannot invalidate the approval or redirect to a bad profile',async t=>{
 for(const response of [new Error('queue unavailable'),{data:{id:next},error:{code:'timeout'}},ok({id:'not-an-id'}),ok({id:target}),ok(null)]){
  const f=setup(t,{[pending]:response})
  await assert.rejects(approvePersonnelAccount(form()),{message:'/personnel?feedback=approved'})
  assert.equal(f.calls.filter(([name])=>name===account).length,1)
 }
})
test('partial acknowledgements never unlock the next approval step or produce a saved message',async t=>{
 const incomplete={data:null}
 const first=setup(t,{[account]:incomplete})
 await assert.rejects(approvePersonnelAccount(form()),{message:'/personnel?feedback=approval_unconfirmed'})
 assert.deepEqual(first.calls.slice(2).map(([name])=>name),[account])
 assert.deepEqual(first.effects,[])
 const second=setup(t,{[gate]:incomplete})
 await assert.rejects(approvePersonnelAccount(form()),{message:'/personnel?feedback=profile_gate_unconfirmed'})
 assert.deepEqual(second.calls.slice(2).map(([name])=>name),[account,gate])
 assert.deepEqual(second.effects,[])
 const status=setup(t,{[account]:incomplete})
 await assert.rejects(setAccountStatus(form()),{message:'/personnel?feedback=role_error'})
 assert.deepEqual(status.calls.slice(2).map(([name])=>name),[account])
})
test('legacy account status accepts explicit confirmation but never sends a self-demotion',async t=>{
 const f=setup(t)
 await assert.rejects(setAccountStatus(form({status:'pending'})),{message:'/personnel?feedback=role_saved'})
 assert.deepEqual(f.calls.slice(2),[[account,{p_user:target,p_approved:false,p_role:'staff'}]])
 const self=setup(t)
 await assert.rejects(setAccountStatus(form({user_id:actor})),{message:'/personnel?feedback=role_error'})
 assert.equal(self.calls.length,2)
})

test('confirmed Administration approval completes when the optional queue is stalled',async t=>{
 const started=Promise.withResolvers(),release=Promise.withResolvers()
 const f=setup(t,{[pending]:signal=>{started.resolve(signal);return release.promise}})
 t.mock.timers.enable({apis:['setTimeout']})
 try{
  const result=assert.rejects(approvePersonnelAccount(form({personnel_origin:'administration'})),
   {message:'/portals/administration/personnel?view=approvals&feedback=approved'})
  const signal=await started.promise
  t.mock.timers.tick(3000)
  await result
  assert.equal(signal.aborted,true)
  release.resolve(ok({id:next}))
  await new Promise(resolve=>setImmediate(resolve))
  assert.deepEqual(f.calls.slice(2).map(([name])=>name),[account,gate,pending])
  assert.deepEqual(f.effects,['/personnel','/portals/administration/personnel','/crew','/notifications'])
 }finally{release.resolve();t.mock.timers.reset()}
})

test('a late approval or profile-gate receipt causes an explicit same-portal stop without replay',async t=>{
 for(const [op,code,writes] of [[account,'approval_unconfirmed',[account]],[gate,'profile_gate_unconfirmed',[account,gate]]]){
  const started=Promise.withResolvers(),release=Promise.withResolvers()
  const f=setup(t,{[op]:signal=>{started.resolve(signal);return release.promise}})
  t.mock.timers.enable({apis:['setTimeout']})
  try{
   const result=assert.rejects(approvePersonnelAccount(form({personnel_origin:'administration'})),{
    message:'/portals/administration/personnel?view=approvals&feedback='+code,
   })
   const signal=await Promise.race([started.promise,result.then(()=>null)])
   assert.ok(signal instanceof AbortSignal)
   t.mock.timers.tick(8000)
   await result
   assert.equal(signal.aborted,true)
   release.resolve(ok())
   await new Promise(resolve=>setImmediate(resolve))
   assert.deepEqual(f.calls.slice(2).map(([name])=>name),writes)
   assert.deepEqual(f.effects,[])
  }finally{release.resolve(ok());t.mock.timers.reset()}
 }
})

test('legacy account status stops a stalled update and never reports late success or repeats the mutation',async t=>{
 const started=Promise.withResolvers(),release=Promise.withResolvers()
 const f=setup(t,{[account]:signal=>{started.resolve(signal);return release.promise}})
 t.mock.timers.enable({apis:['setTimeout']})
 let outcome
 const result=setAccountStatus(form({status:'pending'})).catch(error=>{outcome=error.message})
 try{
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(f.calls.filter(([name])=>name===account).length,1)
  t.mock.timers.tick(8000)
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(outcome,'/personnel?feedback=role_error')
  assert.equal((await started.promise).aborted,true)
 }finally{
  release.resolve(ok())
  await result
 }
 assert.equal(f.calls.filter(([name])=>name===account).length,1)
})
