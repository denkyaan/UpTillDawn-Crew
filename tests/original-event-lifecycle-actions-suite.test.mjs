import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {eventConfigurationUnconfirmedResponse} from '../lib/events/event-configuration-receipt.ts'
import {emergencySaveUnconfirmedResponse} from '../lib/events/emergency-save-confirmation.ts'

const source=new URL('../lib/actions/events.ts',import.meta.url).href
const slot=Symbol.for('upt.original.lifecycle.fixture')
const state='globalThis[Symbol.for("upt.original.lifecycle.fixture")]'
const aliases={
 '@/lib/supabase/crew-server':'export const createClient=async()=>'+state+'.db',
 '@/lib/save-success':'export const revalidatePath=async path=>'+state+'.effects.push(path); export const markSaveSuccess=async state=>'+state+'.effects.push(state)',
 'next/navigation':'export const redirect=path=>{throw Error("REDIRECT:"+path)}',
}
const hook=registerHooks({resolve(id,context,next){
 if(context.parentURL!==source)return next(id,context)
 if(Object.hasOwn(aliases,id))return {url:'data:text/javascript,'+encodeURIComponent(aliases[id]),shortCircuit:true}
 if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,context)
 return next(id,context)
}})
const actions=await import(source).finally(()=>hook.deregister())

const id=n=>'d9000000-0000-4000-8000-'+String(n).padStart(12,'0')
const [actor,event]=[1,2].map(id)
const ok=data=>({data,error:null})
function fixture({receipt=ok(null),transport='builder'}={}){
 const sends=[],effects=[],signals=[]
 const root={
  auth:{getUser:async()=>ok({user:{id:actor}})},
  rpc(name,args){
   if(name==='upt_is_approved'||name==='upt_is_admin')return Promise.resolve(ok(true))
   sends.push([name,args])
   const finish=()=>typeof receipt==='function'?receipt():receipt
   if(transport==='promise')return Promise.resolve().then(finish)
   return {retry(flag){assert.equal(flag,false);return this},async abortSignal(signal){
    assert.equal(signal.aborted,false)
    signals.push(signal)
    return finish()
   }}
  },
 }
 return {sends,effects,signals,db:root}
}
function fields(options){
 const fd=new FormData()
 for(const [name,value] of Object.entries({event_id:event,...options}))if(value!==undefined)fd.set(name,value)
 return fd
}
async function run(desk,operation,options,caret){
 const form=fields(options),prior=[...form]
 globalThis[slot]=desk
 try{
  const result=await caret(()=>operation(form))
  assert.deepEqual([...form],prior)
  return result
 }finally{delete globalThis[slot]}
}
const call=invoke=>invoke()
const mode=[
 ['closeEvent','event_closed','upt_close_event'],
 ['archiveEvent','event_archived','upt_archive_event'],
 ['restoreEvent','event_restored','upt_restore_event'],
]

test('Original event close, archive and restore preserve explicit choices and refresh only on the exact void receipt',async()=>{
 for(const [operation,success,rpc] of mode)for(const [force,reason,normalized] of [['on','  Organizer note  ','Organizer note'],['',' ',undefined]]){
  const desk=fixture({transport:force?'builder':'promise'})
  await run(desk,actions[operation],{force,reason},call)
  const expected=operation==='closeEvent'?{p_event:event,p_force:!!force,p_reason:normalized}:
   operation==='restoreEvent'?{p_event:event,p_reason:normalized}:force?{p_event:event,p_reason:normalized}:{p_event:event}
  assert.deepEqual(desk.sends,[[operation==='archiveEvent'&&force?'upt_force_archive_event':rpc,expected]])
  assert.deepEqual(desk.effects,['/events','/admin',success])
  assert.equal(desk.signals.length,force?1:0)
 }
})

test('Original event state preserves actual rejection reasons and never retries or refreshes an uncertain lifecycle write',async()=>{
 const interrupted=()=>{throw new Error('Temporary lifecycle response unavailable')}
 for(const [operation] of mode)for(const [stored,reason] of [
  [{data:null,error:{code:'23514',message:'Blocked pending crew checkout'}},'Blocked pending crew checkout'],
  [{data:null,error:{code:'P0001'}},null],
  [{data:false,error:null},undefined],
  [{data:null},undefined],
  [{data:null,error:{code:'PGRST000'}},undefined],
  [interrupted,undefined],
 ]){
  const desk=fixture({receipt:stored})
  const expected=reason?{message:reason}:reason===null?/mislukt/:{cause:'event_configuration_unconfirmed'}
  await run(desk,actions[operation],{force:'',reason:'Still reviewing'},invoke=>assert.rejects(invoke,expected))
  assert.equal(desk.sends.length,1)
  assert.deepEqual(desk.effects,[])
 }
})

test('Original archive and restore keep local editor receipt state separate from definite validation failure',async()=>{
 for(const action of ['archiveEventWithState','restoreEventWithState']){
  const operation=fd=>actions[action]({error:null},fd)
  const ready=fixture()
  assert.deepEqual(await run(ready,operation,{},call),{error:null})
  const unknown=fixture({receipt:ok(false)})
  const receipt=await run(unknown,operation,{},call)
  assert.match(receipt.error,/niet worden bevestigd/)
  assert.equal(receipt.unconfirmed,true)
  assert.equal(unknown.sends.length,1)
  assert.deepEqual(unknown.effects,[])
  const missing=fixture()
  const invalid=await run(missing,operation,{event_id:undefined},call)
  assert.equal(typeof invalid.error,'string')
  assert.equal(invalid.unconfirmed,undefined)
  assert.deepEqual(missing.sends,[])
 }
})

test('Original event-state and emergency confirmation messages stay in the current locale and direct staff to verify before retry',async()=>{
 for(const [cookie,accept,trail] of [
  ['a=x; uptilldawn-language=fr','en',/réessay/i],
  ['uptilldawn-language=bad','de-AT',/erneut/i],
  ['a=x','en-GB',/trying again/i],
  ['a=x','pt',/opnieuw/i],
  [null,null,/opnieuw/i],
 ]){
  const headers=new Headers()
  if(cookie)headers.set('cookie',cookie)
  if(accept)headers.set('accept-language',accept)
  const query=new Request('https://crew.fixture.invalid/event',{headers})
  for(const [response,code] of [
   [eventConfigurationUnconfirmedResponse(query),'event_configuration_unconfirmed'],
   [emergencySaveUnconfirmedResponse(query),'emergency_save_unconfirmed'],
  ]){
   assert.equal(response.status,409)
   assert.equal(response.headers.get('cache-control'),'private, no-store')
   const json=await response.json()
   assert.equal(json.code,code)
   assert.match(json.error,trail)
  }
 }
})
