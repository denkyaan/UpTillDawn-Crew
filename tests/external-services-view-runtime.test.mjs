import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {setImmediate as tick} from 'node:timers/promises'

const slot='globalThis.externalServiceViewFixture'
const stubs={
 'server-only':'export {}',
 './integration-management-access':'export const integrationManagementAccess=()=>'+slot+'.access()',
 './integration-store':'export const listIntegrationSummaries=(...args)=>'+slot+'.list(...args)',
 './provider-user-oauth':'export const userOAuthReady=()=>false',
 './integration-crypto':'export const validIntegrationMasterKey=()=>false',
}
const target=new URL('../lib/administration/external-services-view-data.ts',import.meta.url).href
const hook=registerHooks({resolve(id,ctx,next){
 if(ctx.parentURL!==target)return next(id,ctx)
 if(Object.hasOwn(stubs,id))return {url:'data:text/javascript,'+encodeURIComponent(stubs[id]),shortCircuit:true}
 if(id==='../request-deadline'||id==='../complete-row-pages')
  return next(new URL(id+'.ts',target).href,ctx)
 return next(id,ctx)
}})
const {loadExternalServicesView}=await import(target).finally(()=>hook.deregister())

const event={id:'dc0dc5cb-800a-4f8c-a4fb-2679eef96754',name:'Fixture only'}
const services=[{id:'weeztix'}]
function setup(t,{access=true,list=async()=>[{provider:'weeztix',privateValue:'must not be sent'}],page=async()=>({data:[event],count:1,error:null})}={}){
 const calls=[]
 const db={from(table){
  assert.equal(table,'events')
  calls.push('events')
  const q={select(){return q},order(){return q},range(){return q},
   retry(value){assert.equal(value,false);return q},
   abortSignal(signal){assert.ok(signal instanceof AbortSignal);return page(signal)}}
  return q
 }}
 globalThis.externalServiceViewFixture={
  access:async()=>({ok:access,db}),
  list(arg){assert.equal(arg,db);calls.push('lookup');return list()},
 }
 t.after(()=>delete globalThis.externalServiceViewFixture)
 return calls
}
test('integration outage does not stop independent signed event data from loading',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 const held=Promise.withResolvers()
 const calls=setup(t,{list:()=>held.promise})
 const pending=loadExternalServicesView(services)
 await tick()
 assert.deepEqual(calls,['lookup','events'])
 t.mock.timers.tick(4500)
 const result=await pending
 assert.deepEqual(result.lookup,{available:false,rows:[]})
 assert.deepEqual(result.events,{data:[event],error:null})
 held.resolve([{provider:'weeztix'}])
})
test('event failure does not hide confirmed integration settings or expose unrelated metadata',async t=>{
 setup(t,{page:async()=>({data:null,count:null,error:{message:'private'}})})
 const result=await loadExternalServicesView(services)
 assert.deepEqual(result.lookup,{available:true,rows:[{provider:'weeztix'}]})
 assert.deepEqual(result.events,{data:null,error:true})
 assert.ok(!JSON.stringify(result).includes('private'))
})
test('unapproved integrations view performs no settings or event reads',async t=>{
 const calls=setup(t,{access:false})
 const result=await loadExternalServicesView(services)
 assert.deepEqual(result.access,{ok:false})
 assert.deepEqual(result.lookup,{available:false,rows:[]})
 assert.equal(result.events,null)
 assert.deepEqual(calls,[])
})

test('Original integration permissions outage does not look like confirmed access denial',async t=>{
 const calls=setup(t)
 globalThis.externalServiceViewFixture.access=async()=>({ok:false,status:503})
 await assert.rejects(loadExternalServicesView(services),{message:'integration_access_unavailable'})
 assert.deepEqual(calls,[])
})
