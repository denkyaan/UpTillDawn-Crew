import test from 'node:test'
import assert from 'node:assert/strict'
import {archiveEventDocumentAndCleanup,confirmUploadedEventDocument,uploadEventDocumentOnce} from '../lib/crew/event-document-write-confirmation.ts'

const id='30000000-0000-4000-8000-000000000001'
const event='30000000-0000-4000-8000-000000000002'
const actor='30000000-0000-4000-8000-000000000003'
const args={p_event:event,p_storage_path:actor+'/document/fixture.txt',p_kind:'technical',p_audience:'employee',
 p_title:'Fictitious list',p_file_name:'fixture.txt',p_file_size_bytes:3,p_mime_type:'text/plain'}
const row={id,event_id:event,uploaded_by:actor,workplace_id:null,storage_path:args.p_storage_path,kind:args.p_kind,
 audience:args.p_audience,title:args.p_title,file_name:args.p_file_name,file_size_bytes:3,is_active:true,
 description:null,mime_type:'text/plain',offline_critical:false}

function lookup(load){
 let reads=0,signal
 const query={eq(){return query},is(){return query},retry(value){assert.equal(value,false);return query},
  abortSignal(value){signal=value;return query},maybeSingle(){reads++;return load()}}
 return {db:{from(relation){assert.equal(relation,'event_documents');return {select(){return query}}}},
  reads:()=>reads,signal:()=>signal}
}

test('an incomplete insert or lookup envelope cannot accidentally confirm the upload',async()=>{
 const incomplete=lookup(async()=>({data:row}))
 await assert.rejects(confirmUploadedEventDocument(incomplete.db,actor,args,async()=>({data:id})),
  {name:'EventDocumentUnconfirmed'})
 assert.equal(incomplete.reads(),1)
 const complete=lookup(async()=>({data:row,error:null}))
 await confirmUploadedEventDocument(complete.db,actor,args,async()=>({data:id,error:undefined}))
 assert.equal(complete.reads(),1)
})

test('an upload awaiting fallback parsing stops at its deadline without replay or cleanup',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 const fixture=lookup(()=>new Promise(()=>{}))
 let writes=0
 const finished=assert.rejects(confirmUploadedEventDocument(fixture.db,actor,args,async()=>{writes++;throw Error('response missing')}),
  {name:'EventDocumentUnconfirmed'})
 for(let i=0;i<16&&!fixture.signal();i++)await Promise.resolve()
 assert.equal(fixture.reads(),1)
 assert.equal(fixture.signal().aborted,false)
 t.mock.timers.tick(5999)
 assert.equal(fixture.signal().aborted,false)
 t.mock.timers.tick(1)
 await finished
 assert.equal(fixture.signal().aborted,true)
 assert.equal(writes,1)
})

test('a disconnected upload is attempted once and a late storage receipt never appears confirmed',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 const receipt=Promise.withResolvers(),entered=Promise.withResolvers()
 let uploads=0
 const result=assert.rejects(uploadEventDocumentOnce(()=>{
  uploads++;entered.resolve();return receipt.promise
 }),{name:'EventDocumentUnconfirmed'})
 await entered.promise
 t.mock.timers.tick(25000)
 await result
 receipt.resolve({error:null})
 await new Promise(resolve=>setImmediate(resolve))
 assert.equal(uploads,1)
 await assert.rejects(uploadEventDocumentOnce(async()=>({error:{message:'unconfirmed'}})),{name:'EventDocumentUnconfirmed'})
})

test('file cleanup times out after one confirmed archive and never repeats either request',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 const path=actor+'/document/'+id+'.txt'
 const entered=Promise.withResolvers(),receipt=Promise.withResolvers()
 let archives=0,removals=0
 const pending=archiveEventDocumentAndCleanup(()=>{
  archives++
  const query={retry(enabled){assert.equal(enabled,false);return query},abortSignal(){return Promise.resolve({data:path,error:null})}}
  return query
 },selected=>{
  assert.equal(selected,path)
  removals++;entered.resolve()
  return receipt.promise
 })
 const result=assert.rejects(pending,{name:'EventDocumentArchiveUnconfirmed',phase:'cleanup'})
 await entered.promise
 t.mock.timers.tick(6000)
 await result
 receipt.resolve({data:[{name:path}],error:null})
 await new Promise(resolve=>setImmediate(resolve))
 assert.deepEqual([archives,removals],[1,1])
})
