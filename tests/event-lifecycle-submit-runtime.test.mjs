import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const source=new URL('../components/events/use-event-lifecycle-submit.ts',import.meta.url).href
const slot=Symbol.for('upt.event-lifecycle-submit.fixture')
const loader=registerHooks({resolve(id,context,next){
 if(context.parentURL!==source)return next(id,context)
 if(id==='react')return {shortCircuit:true,url:'data:text/javascript,'+encodeURIComponent(
  'export const useState=value=>[value,()=>{}]; export const useActionState=(action,initial)=>{const f=globalThis[Symbol.for("upt.event-lifecycle-submit.fixture")];return [f.state??initial,action,f.pending]}')}
 if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,context)
 return next(id,context)
}})
// This fixture runs only the submit adapter with the stub above, not a React render.
const {useEventLifecycleSubmit: mountSubmitFixture}=await import(source).finally(()=>loader.deregister())

function fixture(t,state={pending:false}){
 globalThis[slot]=state
 t.after(()=>delete globalThis[slot])
}

test('archive and restore submit the current form once and keep authoritative success',async t=>{
 fixture(t)
 for(const operation of ['archive','restore']){
  const form=new FormData()
  form.set('eventId','fixture-event')
  let count=0
  const flow=mountSubmitFixture('nl',operation,async (previous,next)=>{
   assert.deepEqual(previous,{error:null})
   assert.equal(next,form)
   count++
   return {error:null}
  })
  assert.equal(flow.locked,false)
  assert.equal(flow.reason,'')
  assert.deepEqual(await flow.action(flow.state,form),{error:null})
  assert.equal(count,1)
 }
})

test('in-flight transitions expose the busy lock',t=>{
 fixture(t,{pending:true})
 const flow=mountSubmitFixture('nl','archive',()=>assert.fail('never submitted'))
 assert.equal(flow.pending,true)
 assert.equal(flow.locked,true)
})

for(const [locale,pattern] of Object.entries({nl:/niet worden bevestigd/i,en:/was not confirmed/i,fr:/pas confirmé/i,de:/bestätig/i})){
 test('uncertain event transition stays locked and never submits a second write: '+locale,async t=>{
  fixture(t)
  const form=new FormData()
  for(const respond of [async()=>undefined,async()=>({unconfirmed:true,error:'server detail'}),async()=>({error:12}),
   async()=>{throw new Error('fixture transport disconnected')} ]){
   let count=0
   const flow=mountSubmitFixture(locale,'archive',(...args)=>{count++;return respond(...args)})
   const receipt=await flow.action(flow.state,form)
   assert.equal(receipt.unconfirmed,true)
   assert.match(receipt.error,pattern)
   assert.equal(await flow.action(receipt,form),receipt)
   assert.equal(count,1)
   globalThis[slot].state=receipt
   assert.equal(mountSubmitFixture(locale,'archive',()=>assert.fail('never submitted')).locked,true)
   delete globalThis[slot].state
  }
 })
}

test('a known rejection uses the requested UI language and remains editable',async t=>{
 fixture(t)
 for(const operation of ['archive','restore']){
  const flow=mountSubmitFixture('en',operation,async()=>({error:'fixture server decline'}))
  const result=await flow.action(flow.state,new FormData())
  assert.equal(result.unconfirmed,undefined)
  assert.equal(typeof result.error,'string')
  assert.notEqual(result.error,'fixture server decline')
  globalThis[slot].state=result
  assert.equal(mountSubmitFixture('en',operation,()=>assert.fail('never submitted')).locked,false)
  delete globalThis[slot].state
 }
})
