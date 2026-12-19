import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const sources=Object.fromEntries(['documenso','external-services-view-data','signing-preflight'].map(file=>
 [file,new URL('../src/compat/'+file+'.ts',import.meta.url).href]))
const known=new Set(Object.values(sources))
const slot=Symbol.for('upt.compat-integration-panel.fixture')
const hook=registerHooks({resolve(id,context,next){
 if(id==='../original/transport'&&known.has(context.parentURL))return {shortCircuit:true,
  url:'data:text/javascript,'+encodeURIComponent('export const invokeOriginalRead=(...args)=>globalThis[Symbol.for("upt.compat-integration-panel.fixture")](...args)')}
 return next(id,context)
}})
const [documenso,services,preflight]=await Promise.all(Object.values(sources).map(source=>import(source))).finally(()=>hook.deregister())

test('Main integration panel uses only the exact signed read for each view and never enables native signature dispatch',async t=>{
 const seen=[]
 const answer={observed:true}
 globalThis[slot]=async (...args)=>{seen.push(args);return answer}
 t.after(()=>delete globalThis[slot])
 const workspace=[{id:'banking',state:'needs_setup'}]
 const agreement={bookingId:'synthetic booking',agreementVersionId:'synthetic version'}
 assert.equal(await services.loadExternalServicesView(workspace),answer)
 assert.equal(await documenso.checkSigningConnection(),answer)
 assert.equal(await preflight.getArtistSigningDispatchPreflight(agreement),answer)
 assert.equal(documenso.signingDispatchEnabled(),false)
 assert.deepEqual(seen,[['external-services-view',[workspace]],['signing-connection',[]],['artist-signing-preflight',[agreement]]])
})

test('Main integration panel read propagates unavailable instead of inventing a confirmed result or replaying',async t=>{
 let count=0
 const unavailable=new Error('Synthetic transport failed')
 globalThis[slot]=async ()=>{count++;throw unavailable}
 t.after(()=>delete globalThis[slot])
 for(const read of [()=>services.loadExternalServicesView([]),documenso.checkSigningConnection,()=>preflight.getArtistSigningDispatchPreflight({})]){
  const before=count
  await assert.rejects(read(),error=>error===unavailable)
  assert.equal(count,before+1)
 }
})
