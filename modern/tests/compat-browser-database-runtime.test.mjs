import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const source=new URL('../src/compat/crew-client.ts',import.meta.url).href
const slot=Symbol.for('upt.compat-browser-database.fixture')
const delegates={'../lib/supabase':'supabase','../original/transport':'invokeOriginalRead'}
const hook=registerHooks({resolve(id,context,next){
 const name=context.parentURL===source?delegates[id]:null
 if(!name)return next(id,context)
 return {shortCircuit:true,url:'data:text/javascript,'+encodeURIComponent(
  'export const '+name+'=(...args)=>globalThis[Symbol.for("upt.compat-browser-database.fixture")].'+name+'(...args)')}
}})
const {createClient}=await import(source).finally(()=>hook.deregister())

test('Main browser database forwards ordinary reads to the shared client and keeps Maker unavailability explicit',async t=>{
 const calls=[]
 const auth={name:'session fixture'}
 const db={auth,rpc(...args){assert.equal(this,db);calls.push(['rpc',...args]);return {data:[{approved:true}],error:null}}}
 const state={
  supabase(){calls.push(['connect']);return db},
  async invokeOriginalRead(...args){calls.push(args);return {data:true,error:null}}
 }
 globalThis[slot]=state
 t.after(()=>delete globalThis[slot])
 const client=createClient()
 assert.equal(createClient(),client)
 assert.equal(client.auth,auth)
 assert.deepEqual(client.rpc('upt_my_portal_assignments',{}, {get:true}),{data:[{approved:true}],error:null})
 const args={p_token:'server-managed-god-session'}
 assert.deepEqual(await client.rpc('upt_god_session_valid',args),{data:true,error:null})
 state.invokeOriginalRead=async (...request)=>{calls.push(request);throw Error('offline fixture')}
 const unavailable=await client.rpc('upt_god_upload_security_audit',args)
 assert.equal(unavailable.data,null)
 assert.match(unavailable.error.message,/niet beschikbaar/)
 assert.deepEqual(calls,[
  ['connect'],
  ['rpc','upt_my_portal_assignments',{}, {get:true}],
  ['god-session-rpc',['upt_god_session_valid']],
  ['god-session-rpc',['upt_god_upload_security_audit']],
 ])
})
