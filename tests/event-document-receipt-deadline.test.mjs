import test from 'node:test'
import assert from 'node:assert/strict'
import {archiveEventDocumentAndCleanup,confirmUploadedEventDocument,confirmedDocumentWorkplace,eventDocumentArchiveUnconfirmedResponse,EventDocumentArchiveUnconfirmed,uploadEventDocumentOnce} from '../lib/crew/event-document-write-confirmation.ts'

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
 const result=assert.rejects(uploadEventDocumentOnce(args.p_storage_path,()=>{
  uploads++;entered.resolve();return receipt.promise
 }),{name:'EventDocumentUnconfirmed'})
 await entered.promise
 t.mock.timers.tick(25000)
 await result
 receipt.resolve({error:null})
 await new Promise(resolve=>setImmediate(resolve))
 assert.equal(uploads,1)
 await assert.rejects(uploadEventDocumentOnce(args.p_storage_path,async()=>({error:{message:'unconfirmed'}})),{name:'EventDocumentUnconfirmed'})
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

test('document archive announces cleanup only for an exact object receipt, not a contradictory list',async()=>{
 const path=actor+'/document/'+id+'.txt'
 const other=actor+'/document/'+event+'.txt'
 function fixture(archived=path){
  const calls=[]
  const archive=()=>{
   calls.push('archive')
   const query={retry(enabled){assert.equal(enabled,false);return query},abortSignal(signal){
    assert.equal(signal.aborted,false);return Promise.resolve({data:archived,error:null})
   }}
   return query
  }
  return {archive,calls,cleanup(receipt){return async selected=>{calls.push(selected);return receipt}}}
 }
 for(const archived of [null,'',actor+'/avatars/'+id+'.txt',actor+'/document/'+id+'.mp4']){
  const f=fixture(archived)
  await assert.rejects(archiveEventDocumentAndCleanup(f.archive,f.cleanup({data:[{name:path}],error:null})),
   {name:'EventDocumentArchiveUnconfirmed',phase:'archive'})
  assert.deepEqual(f.calls,['archive'])
 }
 for(const receipt of [
  {data:null,error:null},{data:[],error:null},{data:[null],error:null},{data:[{}],error:null},
  {data:[{name:other}],error:null},{data:[{name:path},{name:other}],error:null},
  {data:[{name:path},{name:path}],error:null},{data:[{name:path}],error:{message:'unconfirmed'}},
 ]){
  const f=fixture()
  await assert.rejects(archiveEventDocumentAndCleanup(f.archive,f.cleanup(receipt)),{name:'EventDocumentArchiveUnconfirmed',phase:'cleanup'})
  assert.deepEqual(f.calls,['archive',path])
 }
 const ok=fixture()
 await archiveEventDocumentAndCleanup(ok.archive,ok.cleanup({data:[{name:path}],error:null}))
 assert.deepEqual(ok.calls,['archive',path])
})

test('document share is blocked by inactive, unavailable or out-of-scope workplace reads',async()=>{
 for(const data of [null,[],{event_id:actor,is_active:true},{event_id:event},{event_id:event,is_active:false}]){
  assert.equal(await confirmedDocumentWorkplace(event,async()=>({data,error:null})),false)
 }
 assert.equal(await confirmedDocumentWorkplace(event,async()=>({data:{event_id:event,is_active:true}})),false)
 assert.equal(await confirmedDocumentWorkplace(event,async()=>({data:{event_id:event,is_active:true},error:null})),true)
 const cancelled=new AbortController()
 cancelled.abort()
 assert.equal(await confirmedDocumentWorkplace(event,async()=>assert.fail('cancelled workplace read started'),cancelled.signal),false)
})

test('document cleanup messages distinguish an already archived document in four languages',async()=>{
 for(const [lang,archive,cleanup] of [
  ['nl','niet bevestigd','niet opnieuw'],
  ['fr','n’est pas confirmé','pas à nouveau'],
  ['en','could not be confirmed','Do not archive it again'],
  ['de','nicht bestätigt','nicht erneut'],
 ]){
  for(const [phase,phrase] of [['archive',archive],['cleanup',cleanup]]){
   const req=new Request('https://fixture.invalid/event/documents',{headers:{cookie:'uptilldawn-language='+lang,'accept-language':'en-US'}})
   const result=eventDocumentArchiveUnconfirmedResponse(req,new EventDocumentArchiveUnconfirmed(phase))
   const body=await result.json()
   assert.equal(result.status,409)
   assert.equal(result.headers.get('Cache-Control'),'private, no-store')
   assert.equal(body.code,'document_'+phase+'_unconfirmed')
   assert.ok(body.error.includes(phrase),lang+': '+phase)
  }
 }
})

test('a document save recovers from a lost receipt only when the observed document keeps the same workplace and options',async()=>{
 const workplace='30000000-0000-4000-8000-000000000004'
 const payload={...args,p_workplace:workplace,p_description:'  Crew instructions  ',p_offline_critical:true}
 const saved={...row,workplace_id:workplace,description:'Crew instructions',offline_critical:true}
 const observed=lookup(async()=>({data:saved,error:null}))
 let writes=0
 const save=async()=>{writes++;throw new Error('Connection interrupted after submit')}
 await confirmUploadedEventDocument(observed.db,actor,payload,save)
 assert.equal(observed.reads(),1)
 for(const data of [{...saved,workplace_id:null},{...saved,description:null},{...saved,offline_critical:false}]){
  const conflicting=lookup(async()=>({data,error:null}))
  await assert.rejects(confirmUploadedEventDocument(conflicting.db,actor,payload,save),{name:'EventDocumentUnconfirmed'})
  assert.equal(conflicting.reads(),1)
 }
 assert.equal(writes,4)
})

test('an interrupted archive never starts file cleanup after the editor leaves',async()=>{
 const view=new AbortController(),started=Promise.withResolvers(),transport=Promise.withResolvers()
 const path=actor+'/document/'+id+'.txt'
 const archive=()=>{
  const query={retry(enabled){assert.equal(enabled,false);return query},abortSignal(signal){
   started.resolve(signal)
   return transport.promise
  }}
  return query
 }
 const result=assert.rejects(archiveEventDocumentAndCleanup(archive,()=>assert.fail('cancelled archive started cleanup'),view.signal),
  {name:'EventDocumentArchiveUnconfirmed',phase:'archive'})
 const active=await started.promise
 view.abort()
 await result
 assert.equal(active.aborted,true)
 transport.resolve({data:path,error:null})
})
