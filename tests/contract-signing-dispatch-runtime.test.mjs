import assert from 'node:assert/strict'
import test from 'node:test'
import {registerHooks} from 'node:module'

const route=new URL('../lib/administration/contract-signing-dispatch.ts',import.meta.url).href
const moduleUrl=source=>'data:text/javascript,'+encodeURIComponent(source)
const observation=new URL('../lib/administration/contract-signing-observation.ts',import.meta.url).href
const getFixture='const f=()=>globalThis.__syntheticSigningDispatch'
const dependencies={
 'server-only':moduleUrl('export {}'),
 './documenso':moduleUrl(getFixture+';export const signingDispatchEnabled=()=>f().config.enabled===true'),
 './contract-dispatch-readiness':moduleUrl(getFixture+';export const checkContractDispatchReadiness=input=>f().readiness(input)'),
 './documenso-envelope':moduleUrl(getFixture+';export const getContractSigningStatus=id=>f().read(id);export const distributeContractSigningDraft=input=>f().send(input)'),
}
const hook=registerHooks({resolve(id,ctx,next){
 if(ctx.parentURL===route&&Object.hasOwn(dependencies,id))return {shortCircuit:true,url:dependencies[id]}
 if(ctx.parentURL===route&&id==='./contract-signing-status')return next(observation,ctx)
 if(ctx.parentURL===observation&&id.startsWith('.'))return next(new URL(id+'.ts',observation).href,ctx)
 return next(id,ctx)
}})
const {dispatchApprovedSigningEnvelope:dispatch}=await import(route).finally(()=>hook.deregister())
const envelopeId='fixture-envelope-01'
const record={documentType:'artist_agreement',documentId:'fixture-agreement',version:2,sourceSha256:'a'.repeat(64),envelopeId,state:'draft'}

function fixture(t,config={}){
 const document={id:record.documentId},pdf=new Uint8Array([37,80,68,70]),recipientEmail='nobody@example.test'
 const events=[]
 t.mock.method(globalThis,'fetch',()=>{throw Error('Network forbidden in this fixture')})
 globalThis.__syntheticSigningDispatch={
  config:{enabled:true,...config},
  async readiness(input){events.push(['readiness',input]);return config.readiness??{ready:true}},
  async read(id){events.push(['read',id]);return config.remote??{id:envelopeId,status:'DRAFT'}},
  async send(input){events.push(['send',input]);if(config.sendError)throw config.sendError},
 }
 t.after(()=>delete globalThis.__syntheticSigningDispatch)
 const ledger={
  async load(key){events.push(['load',key]);return Object.hasOwn(config,'latest')?config.latest:record},
  async transition(input){events.push(['transition',input]);return config.changed??true},
 }
 return {events,kinds:()=>events.map(([kind])=>kind),run:extra=>dispatch({document,pdf,recipientEmail,ledger,record,confirmedByOperator:true,...extra})}
}

test('signing dispatch makes no reads or writes without exact confirmation or while disabled',async t=>{
 const f=fixture(t,{enabled:false})
 await assert.rejects(f.run({confirmedByOperator:1}),/Explicit dispatch confirmation/)
 await assert.rejects(f.run(),/Signing dispatch disabled/)
 assert.deepEqual(f.events,[])
})

for(const [name,latest] of [['missing',null],['stale hash',{...record,sourceSha256:'b'.repeat(64)}],['different envelope',{...record,envelopeId:'fixture-other'}]]){
 test('signing dispatch stops at '+name+' ledger',async t=>{
  const f=fixture(t,{latest})
  await assert.rejects(f.run(),/Signing ledger changed/)
  assert.deepEqual(f.events,[['load',{documentType:record.documentType,documentId:record.documentId,version:2}]])
 })
}

for(const [name,remote,status] of [
 ['confirmed same sent envelope',{id:envelopeId,status:'PENDING'},'already_sent'],
 ['unexpected remote status',{id:envelopeId,status:'DRAFT'},null],
 ['different remote identity',{id:'fixture-other',status:'PENDING'},null],
]){
 test('signing dispatch rereads '+name+' without sending again',async t=>{
  const f=fixture(t,{latest:{...record,state:'sent'},remote})
  if(status)assert.equal(await f.run(),status)
  else await assert.rejects(f.run(),/Remote signing status needs reconciliation/)
  assert.deepEqual(f.kinds(),['load','read'])
 })
}

test('signing dispatch holds a sent record with no stored envelope',async t=>{
 const latest={...record,state:'sent',envelopeId:null}
 const f=fixture(t,{latest})
 await assert.rejects(f.run({record:latest}),/Sent signing record has no envelope/)
 assert.deepEqual(f.kinds(),['load'])
})

test('signing dispatch does not consult provider if local document evidence is not ready',async t=>{
 const f=fixture(t,{readiness:{ready:false,blockers:['fixture approval missing']}})
 await assert.rejects(f.run(),/Signing dispatch blocked: fixture approval missing/)
 assert.deepEqual(f.kinds(),['load','readiness'])
})

test('signing dispatch rejects a mismatched provider identity without notifying or writing',async t=>{
 const f=fixture(t,{remote:{id:'fixture-other',status:'DRAFT'}})
 await assert.rejects(f.run(),/Remote envelope identity mismatch/)
 assert.deepEqual(f.kinds(),['load','readiness','read'])
})

for(const changed of [true,false]){
 test('signing dispatch reconciles a prior pending invitation without resending, transition='+changed,async t=>{
  const f=fixture(t,{remote:{id:envelopeId,status:'PENDING'},changed})
  if(changed)assert.equal(await f.run(),'already_sent')
  else await assert.rejects(f.run(),/Signing ledger conflict/)
  assert.deepEqual(f.kinds(),['load','readiness','read','transition'])
  assert.deepEqual(f.events.at(-1),['transition',{envelopeId,expectedState:'draft',nextState:'sent'}])
 })
}

test('signing dispatch does not attempt to deliver a completed remote envelope',async t=>{
 const f=fixture(t,{remote:{id:envelopeId,status:'COMPLETED'}})
 await assert.rejects(f.run(),/no longer dispatchable/)
 assert.deepEqual(f.kinds(),['load','readiness','read'])
})

test('signing dispatch never repeats or commits an uncertain delivery',async t=>{
 const f=fixture(t,{sendError:new Error('fixture provider timeout')})
 await assert.rejects(f.run(),/fixture provider timeout/)
 assert.deepEqual(f.kinds(),['load','readiness','read','send'])
})

for(const changed of [true,false]){
 test('signing dispatch sends once and confirms only a checked ledger transition='+changed,async t=>{
  const f=fixture(t,{changed})
  if(changed)assert.equal(await f.run(),'sent')
  else await assert.rejects(f.run(),/Invitation sent but ledger update failed/)
  assert.deepEqual(f.kinds(),['load','readiness','read','send','transition'])
  assert.deepEqual(f.events.slice(-2),[
   ['send',{envelopeId,dispatchApproved:true}],
   ['transition',{envelopeId,expectedState:'draft',nextState:'sent'}],
  ])
 })
}
