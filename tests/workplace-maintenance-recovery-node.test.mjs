import test from 'node:test'
import assert from 'node:assert/strict'
import {insertWorkplace,saveWorkplace,workplaceMaintenanceCopy} from '../lib/crew/workplace-maintenance.ts'

const workplace='b1000000-0000-4000-8000-000000000001'
const event='b1000000-0000-4000-8000-000000000002'
const ok=data=>Promise.resolve({data,error:null})
const rejected={code:'workplace_edit_rejected'}
const noWrite=()=>assert.fail('an unconfirmed preflight must not start a write')

test('workplace creation respects an explicit position, an empty event, a gap and the position cap',async()=>{
 for(const [requested,previous,expected] of [[15,undefined,15],[null,null,0],[null,20,30],[null,9995,10000]]){
  let reads=0, inserts=0
  const result=await insertWorkplace(requested,signal=>{
   reads++;assert.ok(signal instanceof AbortSignal)
   return ok(previous===null?null:{sort_order:previous})
  },(id,sortOrder,signal)=>{
   inserts++;assert.ok(signal instanceof AbortSignal)
   assert.match(id,/^[a-f0-9-]{36}$/)
   assert.equal(sortOrder,expected)
   return ok({id})
  })
  assert.deepEqual(result,{saved:true})
  assert.equal(reads,requested===null?1:0)
  assert.equal(inserts,1)
 }
})

test('temporary workplace lookups do not guess an event or turn a missing order receipt into an empty list',async()=>{
 const interrupted=()=>Promise.reject(TypeError('fixture connection lost'))
 for(const read of [interrupted,()=>ok(null),()=>ok({event_id:'missing-event'}),()=>ok({event_id:null})]){
  assert.deepEqual(await saveWorkplace(workplace,read,noWrite),rejected)
 }
 for(const read of [interrupted,()=>ok(undefined),()=>ok({sort_order:1.5}),()=>ok({sort_order:10001})]){
  assert.deepEqual(await insertWorkplace(null,read,noWrite),rejected)
 }
})

test('an explicit database rejection allows recovery, while an uncertain save or create is not replayed',async()=>{
 const existing=()=>ok({event_id:event}), order=()=>ok({sort_order:40})
 for(const run of [write=>saveWorkplace(workplace,existing,write),write=>insertWorkplace(null,order,write)]){
  let writes=0
  assert.deepEqual(await run(()=>{writes++;return Promise.resolve({data:null,error:{code:'23514'}})}),rejected)
  assert.equal(writes,1)
  await assert.rejects(run(()=>{writes++;return ok(null)}),{cause:'platform_operation_unknown'})
  assert.equal(writes,2)
  assert.deepEqual(await run((id,value)=>{
   writes++
   if(typeof value==='string')assert.deepEqual([id,value],[workplace,event])
   else assert.equal(value,50)
   return ok({id})
  }),{saved:true})
  assert.equal(writes,3)
 }
})

test('leaving the page stops the pending lookup or propagates cancellation to an in-flight workplace write',async()=>{
 for(const run of [
  (read,write,signal)=>saveWorkplace(workplace,read,write,signal),
  (read,write,signal)=>insertWorkplace(null,read,write,signal),
 ]){
  const done=Promise.withResolvers(),started=Promise.withResolvers()
  const controller=new AbortController()
  let readSignal
  const pending=run(signal=>{readSignal=signal;started.resolve();return done.promise},noWrite,controller.signal)
  try{
   await started.promise
   controller.abort()
   assert.deepEqual(await pending,rejected)
   assert.equal(readSignal.aborted,true)
  }finally{done.resolve(await ok({event_id:event,sort_order:40}))}
  let writeSignal
  const writing=new AbortController()
  const persisted=await run(()=>ok({event_id:event,sort_order:40}),(id,_value,signal)=>{
   writeSignal=signal
   const response=Promise.withResolvers()
   signal.addEventListener('abort',()=>{response.reject(signal.reason)},{once:true})
   writing.abort()
   return response.promise
  },writing.signal).catch(error=>error)
  assert.equal(persisted.cause,'platform_operation_unknown')
  assert.equal(writeSignal.aborted,true)
 }
})

test('workplace planning provides localized help and retry messages in all four app languages',()=>{
 for(const [locale,title,retry] of [
  ['nl','Inactieve werkplekken','Werkplekken opnieuw laden'],
  ['fr','Postes inactifs','Recharger les postes'],
  ['en','Inactive workplaces','Reload workplaces'],
  ['de','Inaktive Arbeitsplätze','Arbeitsplätze neu laden'],
 ]){
  const copy=workplaceMaintenanceCopy(locale)
  assert.equal(copy.title,title)
  assert.equal(copy.refresh,retry)
  assert.ok(copy.help&&copy.unknown&&copy.failed)
  assert.equal(Object.keys(copy.errors).length,4)
  assert.ok(Object.values(copy.errors).every(Boolean))
 }
})
