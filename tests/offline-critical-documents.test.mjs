import test from 'node:test'
import assert from 'node:assert/strict'
import {collectOfflineCriticalDocuments,offlineDocumentFailure} from '../lib/offline-critical-documents.ts'

const row=(id,change={})=>({id,event_id:'event',kind:'plan',title:'Fresh title',description:null,file_name:'plan.pdf',mime_type:'application/pdf',storage_path:'event/'+id,updated_at:'latest',events:{name:'Fresh event'},...change})
const old=(id,change={})=>({...row(id),key:'crew:'+id,userId:'crew',event_name:'Old event',title:'Old title',updated_at:'previous',blob:new Blob(['last known working']),...change})
const transient={data:null,error:{status:503}}
const ok={data:new Blob(['fresh']),error:null}

test('retains the old blob and version only for a freshly authorized identical resource on a transient error',async()=>{
 const previous=old('same')
 const comparison=await collectOfflineCriticalDocuments('crew',[
  row('same'),row('changed',{storage_path:'event/new'}),row('moved',{event_id:'other-event'}),
  row('different-user'),row('different-key'),
 ],[
  previous,old('changed'),old('moved'),old('revoked'),
  old('different-user',{userId:'other',key:'other:different-user'}),
  old('different-key',{key:'other:different-key'}),
 ],async()=>transient)
 assert.deepEqual(comparison,{documents:[previous],stale:true})
 assert.equal(await comparison.documents[0].blob.text(),'last known working')
 assert.equal(comparison.documents[0].updated_at,'previous')
})

test('drops denied, missing, unknown, and malformed file results even when earlier blob matches',async()=>{
 const errors=[{status:401},{status:403},{statusCode:'404'},{status:500,statusCode:'AccessDenied'},
  {status:400,statusCode:'NoSuchKey'},new Error('unexpected'),null]
 const ids=errors.map((_,i)=>String(i))
 const result=await collectOfflineCriticalDocuments('crew',ids.map(id=>row(id)),ids.map(id=>old(id)),
  async path=>({data:null,error:errors[Number(path.split('/').at(-1))]}))
 assert.deepEqual(result,{documents:[],stale:false})
})

test('retries known network/gateway errors but not generic errors or generic aborts',()=>{
 assert.equal(offlineDocumentFailure({name:'StorageUnknownError',originalError:new TypeError('Failed to fetch')}),'transient')
 assert.equal(offlineDocumentFailure(new DOMException('timeout','TimeoutError')),'transient')
 assert.equal(offlineDocumentFailure({status:502}),'transient')
 assert.equal(offlineDocumentFailure({status:503,statusCode:'403'}),'denied')
 assert.equal(offlineDocumentFailure({code:'42501'}),'denied')
 assert.equal(offlineDocumentFailure({code:'PGRST301'}),'denied')
 assert.equal(offlineDocumentFailure({name:'AuthSessionMissingError',status:400}),'denied')
 assert.equal(offlineDocumentFailure({code:'session_not_found',status:400}),'denied')
 assert.equal(offlineDocumentFailure(new TypeError('Invalid response')),'unknown')
 assert.equal(offlineDocumentFailure(new DOMException('cancelled','AbortError')),'unknown')
})

test('a later successful retry replaces stale bytes and no revoked entry survives a fresh empty manifest',async()=>{
 const result=await collectOfflineCriticalDocuments('crew',[row('same')],[old('same')],async()=>ok)
 assert.equal(result.stale,false)
 assert.equal(result.documents[0].updated_at,'latest')
 assert.equal(await result.documents[0].blob.text(),'fresh')
 assert.deepEqual(await collectOfflineCriticalDocuments('crew',[],[old('same')],async()=>assert.fail()),{documents:[],stale:false})
})

test('unchanged current bytes are not downloaded again; cancelled scope prevents a staged result',async()=>{
 const current=await collectOfflineCriticalDocuments('crew',[row('same')],[old('same',{updated_at:'latest'})],async()=>assert.fail())
 assert.equal(current.documents[0].title,'Fresh title')
 let active=true
 const cancelled=await collectOfflineCriticalDocuments('crew',[row('same')],[old('same')],
  async()=>{active=false;return ok},()=>active)
 assert.equal(cancelled,null)
})
