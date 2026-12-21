import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {existsSync} from 'node:fs'
import {createClient} from '@supabase/supabase-js'
import {event,desk,receipt,foreign,names,request,fields,fixture as createFixture} from './fixtures/event-document-write-fixtures.mjs'

const fixture=(...args)=>createFixture(createClient,...args)

const stubs={
 '@/lib/supabase/crew-server':'export const createClient=async()=>globalThis.__documentFixtureClient',
 '@/lib/actions/auth':'export const getCurrentUser=async()=>null',
 '@/lib/save-success':'export const revalidatePath=async()=>{}; export const markSaveSuccess=async()=>{}',
 '@/lib/geoapify':'export const drivingRouteGeoapify=async()=>{}; export const geocodeGeoapify=async()=>{}',
 '@/lib/facebook-event':'export const fetchFacebookEventInfo=async()=>{}',
 'next/navigation':'export const redirect=()=>{throw Error("unexpected redirect")}',
 'server-only':'export {}',

}
async function loadHandlers(){
 const root=new URL('../',import.meta.url)
 const hooks=registerHooks({resolve(id,context,next){
  if(Object.hasOwn(stubs,id))return {
   url:'data:text/javascript,'+encodeURIComponent(stubs[id]),shortCircuit:true,
  }
  if(id.startsWith('@/'))return next(new URL(id.slice(2)+'.ts',root).href,context)
  if(id.startsWith('.')&&!/\.[a-z]+$/i.test(id)&&context.parentURL?.startsWith(root.href)){
   const candidate=new URL(id+'.ts',context.parentURL)
   if(existsSync(candidate))return next(candidate.href,context)
  }
  return next(id,context)
 }})
 try{
  const [original,cashier,crew,operations]=await Promise.all([
   import('../lib/actions/uptilldawn.ts'),
   import('../modern/src/api/native-wave-nine-safe-actions.ts'),
   import('../modern/src/api/native-final-crew-actions.ts'),
   import('../modern/src/api/native-mega-operations-actions.ts'),
  ])
  return {...original,nativeText:cashier.nativeWaveNineResponse,
   nativeFile:crew.finalCrewActionResponse,nativeArchive:operations.megaOperationsResponse}
 }finally{hooks.deregister()}
}
test('Both document action runtimes preserve the object on a lost response and only recover the exact signed metadata',async t=>{
 const h=await loadHandlers()
 const labels={nl:'Opslaan van het document',en:'Document saving',fr:'L’enregistrement du document',de:'Das Speichern des Dokuments'}
 for(const name of names)await t.test(name,async()=>{
  for(const runtime of ['Next','Main'])for(const mode of ['ok','lost-response','broken-response','missing','lookup-error','wrong-scope','wrong-object','duplicated','nil-receipt','nil-lookup']){
   const {db,calls,uploads}=fixture(mode)
   const fd=fields(name)
   const verified=['ok','lost-response','broken-response','nil-receipt'].includes(mode)
   globalThis.__documentFixtureClient=db
   try{
    if(runtime==='Next'){
     if(verified)await h[name](fd)
     else await assert.rejects(h[name](fd),{name:'EventDocumentUnconfirmed'})
    }else{
     const lang=Object.keys(labels)[['missing','lookup-error','wrong-scope','wrong-object'].indexOf(mode)]??'nl'
     const [req,id]=request(name,fd,lang)
     const response=await h[name.endsWith('Document')?'nativeFile':'nativeText'](req,db,id)
     assert.equal(response.status,verified?200:409,mode)
     if(!verified){
      const result=await response.json()
      assert.equal(result.code,'document_unconfirmed')
      assert.ok(result.error.startsWith(labels[lang]))
     }
    }
    assert.equal(uploads.size,1,name+' '+runtime+' '+mode)
    assert.deepEqual(calls.map(x=>x[0]),mode==='ok'?['upload','register']:['upload','register','verify'],name+' '+runtime+' '+mode)
   }finally{delete globalThis.__documentFixtureClient}
  }
 })
 await t.test('oversized workplace name or invalid document type is rejected before upload',async()=>{
  for(const name of ['createPriceListTextEntry','createPriceListDocument','createEventDocument']){
   const {db,calls}=fixture('ok')
   const [req,id]=request(name,fields(name,true))
   assert.equal((await h[name.endsWith('Document')?'nativeFile':'nativeText'](req,db,id)).status,422)
   assert.deepEqual(calls,[])
   globalThis.__documentFixtureClient=db
   try{await assert.rejects(h[name](fields(name,true)));assert.deepEqual(calls,[])}
   finally{delete globalThis.__documentFixtureClient}
  }
 })
})

test('a late upload cannot register, replay or remove a document after timeout or closing a Worker screen',async t=>{
 const h=await loadHandlers()
 t.mock.timers.enable({apis:['setTimeout']})
 for(const name of names)for(const runtime of ['Next','Main']){
  let release,started
  const uploading=new Promise(resolve=>{started=resolve})
  const {db,calls}=fixture('ok',()=>new Promise(resolve=>{release=resolve;started()}))
  const controller=new AbortController()
  globalThis.__documentFixtureClient=db
  try{
   const fd=fields(name)
   const [req,id]=request(name,fd,'fr',controller.signal)
   const result=runtime==='Main'?h[name.endsWith('Document')?'nativeFile':'nativeText'](req,db,id):
    assert.rejects(h[name](fd),{name:'EventDocumentUnconfirmed'})
   await uploading
   if(runtime==='Main'){
    controller.abort()
    const response=await result
    assert.equal(response.status,409)
    assert.equal((await response.json()).code,'document_unconfirmed')
   }else{
    t.mock.timers.tick(25000)
    await result
   }
   release()
   await new Promise(resolve=>setImmediate(resolve))
   assert.deepEqual(calls.map(x=>x[0]),['upload'])
  }finally{delete globalThis.__documentFixtureClient}
 }
})

test('Both document runtimes distinguish uncertain archival from post-archive cleanup failure',async()=>{
 const h=await loadHandlers()
 const labels={nl:'Het document is gearchiveerd',en:'The document is archived',fr:'Le document est archivé',de:'Das Dokument ist archiviert'}
 for(const mode of ['archive-ok','archive-missing','archive-invalid','archive-cleanup-error','archive-cleanup-unexpected','archive-cleanup-empty','archive-cleanup-other']){
  for(const lang of Object.keys(labels)){
   const fd=new FormData()
   fd.set('document_id',receipt)
   const {db,calls}=fixture(mode)
   const [req,id]=request('archiveEventDocument',fd,lang)
   const phase=mode==='archive-ok'?null:mode.startsWith('archive-cleanup-')?'cleanup':'archive'
   const response=await h.nativeArchive(req,db,id)
   assert.equal(response.status,phase?409:200,mode)
   if(phase){
    const result=await response.json()
    assert.equal(result.code,'document_'+phase+'_unconfirmed')
    if(phase==='cleanup')assert.ok(result.error.startsWith(labels[lang]))
   }
   assert.deepEqual(calls.map(x=>x[0]),phase==='archive'?['archive']:['archive','archived-delete'])
   const next=fixture(mode)
   globalThis.__documentFixtureClient=next.db
   try{
    if(phase)await assert.rejects(h.archiveEventDocument(fd),{name:'EventDocumentArchiveUnconfirmed',phase})
    else await h.archiveEventDocument(fd)
    assert.deepEqual(next.calls,calls)
   }finally{delete globalThis.__documentFixtureClient}
  }
 }
})

test('Both task runtimes write only the selected assignment and require its void confirmation',async()=>{
 const h=await loadHandlers()
 const labels={nl:'Verwijdering niet bevestigd',en:'Removal unconfirmed',fr:'Suppression non confirmée',de:'Entfernung nicht bestätigt'}
 for(const mode of ['remove-ok','remove-unexpected','remove-unavailable','remove-stale']){
  for(const lang of Object.keys(labels)){
   const fd=new FormData()
   fd.set('assignment_id',receipt)
   const {db,calls}=fixture(mode)
   const [req,id]=request('removeTaskAssignment',fd,lang)
   const uncertain=['remove-unexpected','remove-unavailable'].includes(mode)
   const response=await h.nativeArchive(req,db,id)
   assert.equal(response.status,uncertain?409:mode==='remove-stale'?422:200,mode)
   if(uncertain){
    const result=await response.json()
    assert.equal(result.code,'task_removal_unconfirmed')
    assert.ok(result.error.startsWith(labels[lang]))
   }
   assert.deepEqual(calls,mode==='remove-stale'?[]:[['remove-assignment']])
   const next=fixture(mode)
   globalThis.__documentFixtureClient=next.db
   try{
    if(uncertain)await assert.rejects(h.removeTaskAssignment(fd),{cause:'task_removal_unconfirmed'})
    else if(mode==='remove-stale')await assert.rejects(h.removeTaskAssignment(fd))
    else await h.removeTaskAssignment(fd)
    assert.deepEqual(next.calls,calls)
   }finally{delete globalThis.__documentFixtureClient}
  }
 }
})

test('Checklist item removal and reopening do not delete scoped evidence after ambiguous writes',async()=>{
 const h=await loadHandlers()
 const cases=[
  ['checklist-ok',200,undefined,['checklist-write','checklist-cleanup']],
  ['checklist-wrong-row',503,'read',[]],
  ['checklist-rejected',422,undefined,['checklist-write']],
  ['checklist-unknown',409,'write',['checklist-write']],
  ['checklist-wrong-photo',409,'cleanup',['checklist-write']],
  ['checklist-cleanup-error',409,'cleanup',['checklist-write','checklist-cleanup']],
  ['checklist-cleanup-empty',409,'cleanup',['checklist-write','checklist-cleanup']],
 ]
 for(const operation of ['removeOperationalChecklistItem','reopenOperationalChecklistItem']){
  for(const [mode,status,phase,log] of cases){
   for(const lang of ['nl','en','fr','de']){
    const fd=new FormData()
    fd.set('item_id',receipt)
    const {db,calls}=fixture(mode)
    const [req,id]=request(operation,fd,lang)
    const response=await h.nativeArchive(req,db,id)
    assert.equal(response.status,status,mode)
    if(phase){
     const result=await response.json()
     assert.equal(result.code,'checklist_item_'+phase+'_unconfirmed')
     assert.ok(result.error.length>20)
    }
    assert.deepEqual(calls.map(x=>x[0]),log)
    const next=fixture(mode)
    globalThis.__documentFixtureClient=next.db
    try{
     if(phase)await assert.rejects(h[operation](fd),{phase})
     else if(status!==200)await assert.rejects(h[operation](fd))
     else await h[operation](fd)
     assert.deepEqual(next.calls,calls)
    }finally{delete globalThis.__documentFixtureClient}
   }
  }
 }
})


test('original briefing and personal instruction only attach after their exact generated ID is confirmed',async()=>{
 const handlers=await loadHandlers()
 for(const [action,kind] of [['createBriefing','briefing'],['createPersonalInstruction','personal']]){
  for(const outcome of ['exact','wrong','interrupt','invalid-input']){
   const {db,calls,uploads}=fixture('instruction-'+outcome+'-'+kind)
   const data=new FormData()
   for(const [key,value] of Object.entries({event_id:event,workplace_id:desk,user_id:foreign,title:'Fixture instruction',body:'Fixture details'}))data.set(key,value)
   data.set('briefing_document',new File(['Fixture'], 'fixture.txt',{type:'text/plain'}))
   globalThis.__documentFixtureClient=db
   try{
    if(outcome==='exact')await handlers[action](data)
    else if(outcome==='invalid-input'){data.set('title','');await assert.rejects(handlers[action](data),{name:'ZodError'})}
    else await assert.rejects(handlers[action](data),{name:'WorkAttachmentUnconfirmed'})
    assert.deepEqual(calls.map(x=>x[0]),outcome==='invalid-input'?[]:outcome==='exact'?['parent','upload','metadata']:['parent'])
    assert.equal(uploads.size,outcome==='exact'?1:0)
   }finally{delete globalThis.__documentFixtureClient}
  }
 }
})


test('briefing edits only upload with a confirmed attachment count that has room',async()=>{
 const handlers=await loadHandlers()
 for(const [action,kind] of [['updateBriefing','briefing'],['updatePersonalInstruction','personal']]){
  for(const [outcome,expected] of [
   ['missing',['count']],['negative',['count']],['outage',['count']],['full',['count']],
   ['room',['count','upload','metadata','update']],['zero',['count','upload','metadata','update']],['text',['update']],
  ]){
   const mode='instruction-edit-'+outcome+'-'+kind
   const data=new FormData()
   data.set('id',receipt);data.set('title','Fixture instruction');data.set('body','Fixture details')
   if(outcome!=='text')data.set('briefing_document',new File(['Fixture'], 'fixture.txt',{type:'text/plain'}))
   const local=fixture(mode), native=fixture(mode)
   const [req,id]=request(action,data,'en')
   const response=await handlers.nativeFile(req,native.db,id)
   const unknown=['missing','negative','outage'].includes(outcome)
   const rejected=unknown||outcome==='full'
   assert.equal(response.status,unknown?503:rejected?422:200,mode)
   if(unknown){
    const copy={
     en:'Could not check the attachment count. Please try again.',
     nl:'Het aantal bijlagen kon niet worden gecontroleerd. Probeer opnieuw.',
     fr:'Impossible de vérifier le nombre de pièces jointes. Réessayez.',
     de:'Die Anzahl der Anhänge konnte nicht geprüft werden. Versuche es erneut.',
    }
    assert.deepEqual(await response.json(),{code:'work_attachment_count_unavailable',error:copy.en})
    for(const lang of ['nl','fr','de']){
     const [localizedReq]=request(action,data,lang)
     const localized=fixture(mode)
     const result=await handlers.nativeFile(localizedReq,localized.db,id)
     assert.equal(result.status,503)
     assert.equal(result.headers.get('Cache-Control'),'private, no-store')
     assert.equal((await result.json()).error,copy[lang])
     assert.deepEqual(localized.calls.map(x=>x[0]),expected,mode)
    }
   }
   assert.deepEqual(native.calls.map(x=>x[0]),expected,mode)
   globalThis.__documentFixtureClient=local.db
   try{
    if(unknown)await assert.rejects(handlers[action](data),{name:'WorkAttachmentCountUnavailable'})
    else if(rejected)await assert.rejects(handlers[action](data))
    else await handlers[action](data)
    assert.deepEqual(local.calls.map(x=>x[0]),expected,mode)
   }finally{delete globalThis.__documentFixtureClient}
  }
 }
})

test('Checklist maintenance cancels the real SDK transport and does not clean up an unconfirmed photo',async t=>{
 const h=await loadHandlers()
 t.mock.timers.enable({apis:['setTimeout']})
 for(const operation of ['removeOperationalChecklistItem','reopenOperationalChecklistItem']){
  const fd=new FormData()
  fd.set('item_id',receipt)
  for(const runtime of ['original','worker']){
   const entered=Promise.withResolvers(),release=Promise.withResolvers()
   const {db,calls}=fixture('checklist-held',signal=>{entered.resolve(signal);return release.promise})
   const parent=new AbortController()
   const [req,id]=request(operation,fd,'fr',parent.signal)
   globalThis.__documentFixtureClient=db
   try{
    const pending=runtime==='worker'?h.nativeArchive(req,db,id):h[operation](fd)
    const result=pending.then(value=>({value}),error=>({error}))
    const signal=await entered.promise
    if(runtime==='worker')parent.abort()
    else t.mock.timers.tick(8000)
    await new Promise(setImmediate)
    const aborted=signal?.aborted
    release.resolve()
    const {value,error}=await result
    assert.equal(aborted,true,runtime+' must stop the in-flight transport')
    if(runtime==='worker'){
     assert.equal(value.status,409)
     assert.equal((await value.json()).code,'checklist_item_write_unconfirmed')
    }else assert.equal(error?.phase,'write')
    assert.deepEqual(calls,[['checklist-write']])
   }finally{
    release.resolve()
    delete globalThis.__documentFixtureClient
   }
  }
 }
})

test('Document archival cancels interrupted transport before touching the private object',async t=>{
 const h=await loadHandlers()
 t.mock.timers.enable({apis:['setTimeout']})
 for(const runtime of ['original','worker']){
  const fd=new FormData()
  fd.set('document_id',receipt)
  const entered=Promise.withResolvers(),release=Promise.withResolvers()
  const {db,calls}=fixture('archive-held',signal=>{entered.resolve(signal);return release.promise})
  const parent=new AbortController()
  const [req,id]=request('archiveEventDocument',fd,'en',parent.signal)
  globalThis.__documentFixtureClient=db
  try{
   const pending=runtime==='worker'?h.nativeArchive(req,db,id):h.archiveEventDocument(fd)
   const result=pending.then(value=>({value}),error=>({error}))
   const signal=await entered.promise
   if(runtime==='worker')parent.abort()
   else t.mock.timers.tick(8000)
   await new Promise(setImmediate)
   const aborted=signal?.aborted
   release.resolve()
   const {value,error}=await result
   assert.equal(aborted,true,runtime+' must stop the archive transport')
   if(runtime==='worker'){
    assert.equal(value.status,409)
    assert.equal((await value.json()).code,'document_archive_unconfirmed')
   }else assert.equal(error?.phase,'archive')
   assert.deepEqual(calls,[['archive']])
  }finally{
   release.resolve()
   delete globalThis.__documentFixtureClient
  }
 }
})

test('Task removal lookup is cancellable and cannot start a removal after its view closes',async t=>{
 const h=await loadHandlers()
 t.mock.timers.enable({apis:['setTimeout']})
 for(const runtime of ['original','worker']){
  const fd=new FormData()
  fd.set('assignment_id',receipt)
  const entered=Promise.withResolvers(),release=Promise.withResolvers()
  const {db,calls}=fixture('remove-held-lookup',signal=>{entered.resolve(signal);return release.promise})
  const parent=new AbortController()
  const [req,id]=request('removeTaskAssignment',fd,'en',parent.signal)
  globalThis.__documentFixtureClient=db
  try{
   const pending=runtime==='worker'?h.nativeArchive(req,db,id):h.removeTaskAssignment(fd)
   const result=pending.then(value=>({value}),error=>({error}))
   const signal=await entered.promise
   if(runtime==='worker')parent.abort()
   else t.mock.timers.tick(6000)
   await new Promise(setImmediate)
   const aborted=signal?.aborted
   release.resolve()
   const {value,error}=await result
   assert.equal(aborted,true,runtime+' must stop the read for the selected assignment')
   if(runtime==='worker'){
    assert.equal(value.status,503)
    assert.deepEqual(await value.json(),{code:'task_removal_check_unavailable',
     error:'The assignment could not be checked. No assignment was removed. Try again.'})
   }else assert.equal(error?.cause,'task_removal_unconfirmed')
   assert.deepEqual(calls,[])
  }finally{
   release.resolve()
   delete globalThis.__documentFixtureClient
  }
 }
})

test('Task removal honors the responsible user’s signed workplace and task capability on both runtimes',async()=>{
 const h=await loadHandlers()
 const operation='removeTaskAssignment'
 const fd=new FormData()
 fd.set('assignment_id',receipt)
 for(const mode of ['remove-lead-confirmed','remove-lead-denied','remove-lead-other-workplace']){
  const authorized=mode==='remove-lead-confirmed',wrongWorkplace=mode==='remove-lead-other-workplace'
  const expected=[['lead-workplace'],...(wrongWorkplace?[]:[['lead-feature']]),...(authorized?[['remove-assignment']]:[])]
  const {db,calls}=fixture(mode)
  const [req,id]=request(operation,fd)
  const response=await h.nativeArchive(req,db,id)
  assert.equal(response.status,authorized?200:422)
  assert.deepEqual(calls,expected)
  const original=fixture(mode)
  globalThis.__documentFixtureClient=original.db
  try{
   if(authorized)await h.removeTaskAssignment(fd)
   else await assert.rejects(h.removeTaskAssignment(fd),wrongWorkplace?/eigen toegewezen werkplek/:/functie is voor jouw rol/)
   assert.deepEqual(original.calls,expected)
  }finally{delete globalThis.__documentFixtureClient}
 }
})

test('original dossier requires a nonempty document before opening storage',async()=>{
 const actions=await loadHandlers()
 for(const input of [null,new File([],'empty.txt',{type:'text/plain'})]){
  const {db,calls,uploads}=fixture('ok')
  globalThis.__documentFixtureClient=db
  try{
   const fd=fields('createEventDocument')
   if(input)fd.set('document',input)
   else fd.delete('document')
   await assert.rejects(actions.createEventDocument(fd),/Kies een document/)
   assert.deepEqual(calls,[])
   assert.equal(uploads.size,0)
  }finally{delete globalThis.__documentFixtureClient}
 }
})

test('Original and native briefing edits retain uncertain files and delete only confirmed metadata paths on a rejected edit',async()=>{
 const handlers=await loadHandlers()
 for(const [operation,kind] of [['updateBriefing','briefing'],['updatePersonalInstruction','personal']]){
  for(const [outcome,expected,retained] of [
   ['unconfirmed-update',['count','upload','metadata','update'],1],
   ['rejected-update-cleanup-error',['count','upload','metadata','update','metadata-cleanup'],1],
   ['rejected-update-cleanup-unconfirmed',['count','upload','metadata','update','metadata-cleanup'],1],
   ['rejected-update-cleanup-confirmed',['count','upload','metadata','update','metadata-cleanup','delete'],0],
  ]){
   const fd=new FormData()
   fd.set('id',receipt);fd.set('title','Stage briefing');fd.set('body','Bring the running order')
   fd.set('briefing_document',new File(['Fixture notes'],'crew.txt',{type:'text/plain'}))
   const rollbackConfirmed=outcome==='rejected-update-cleanup-confirmed'
   const next=fixture('instruction-edit-'+outcome+'-'+kind),native=fixture('instruction-edit-'+outcome+'-'+kind)
   globalThis.__documentFixtureClient=next.db
   try{
    await assert.rejects(handlers[operation](fd),rollbackConfirmed
     ?{message:'Instruction update failed'}:{name:'WorkAttachmentUnconfirmed'})
   }finally{delete globalThis.__documentFixtureClient}
   const [req,id]=request(operation,fd)
   const result=await handlers.nativeFile(req,native.db,id)
   if(!rollbackConfirmed){
    assert.equal(result.status,409)
    assert.match((await result.json()).code,/unconfirmed/)
   }else assert.equal(result.status,422)
   for(const f of [next,native]){
    assert.deepEqual(f.calls.map(x=>x[0]),expected,outcome)
    assert.equal(f.uploads.size,retained,outcome)
   }
  }
 }
})

test('Original and native briefing edits stop a seventh ordinary attachment before checking capacity or writing',async()=>{
 const handlers=await loadHandlers()
 const fd=new FormData()
 fd.set('id',receipt);fd.set('title','Stage briefing');fd.set('body','Map attachment')
 for(let n=0;n<7;n++)fd.append('photos',new File(['Fixture notes'],'notes-'+n+'.txt',{type:'text/plain'}))
 const next=fixture('instruction-edit-room-briefing'),native=fixture('instruction-edit-room-briefing')
 globalThis.__documentFixtureClient=next.db
 try{await assert.rejects(handlers.updateBriefing(fd),/maximaal 6 bijlagen/)}finally{delete globalThis.__documentFixtureClient}
 const [req,id]=request('updateBriefing',fd)
 assert.equal((await handlers.nativeFile(req,native.db,id)).status,422)
 for(const f of [next,native]){
  assert.deepEqual(f.calls,[])
  assert.equal(f.uploads.size,0)
 }
})

test('both event-document runtimes require one explicit selection before uploading or archiving',async()=>{
 const actions=await loadHandlers()
 const replacement={
  event_id:foreign,workplace_id:foreign,title:'Updated title',workplace_name:'Updated desk',
  kind:'crew',audience:'admin',description:'Updated instructions',offline_critical:'off',
  document:new File(['Second attachment'],'second.txt',{type:'text/plain'}),
  content:'Other inventory line',price_list_text:'Other price list',document_id:foreign,
 }
 for(const [name,keys] of [
  ['createEventDocument',['event_id','workplace_id','title','kind','audience','description','offline_critical','document']],
  ['createPriceListDocument',['event_id','workplace_id','workplace_name','document']],
  ['createInventoryTextEntry',['event_id','workplace_id','title','content']],
  ['createPriceListTextEntry',['event_id','workplace_id','workplace_name','price_list_text']],
  ['archiveEventDocument',['document_id']],
 ])for(const key of keys){
  const form=fields(name)
  if(name==='archiveEventDocument')form.set('document_id',receipt)
  if(key==='description')form.set(key,'Initial instructions')
  if(key==='offline_critical')form.set(key,'on')
  form.append(key,replacement[key])
  const mode=name==='archiveEventDocument'?'archive-ok':'ok'
  const native=fixture(mode)
  const [req,id]=request(name,form)
  const nativeHandler=name==='archiveEventDocument'?'nativeArchive':name.endsWith('Document')?'nativeFile':'nativeText'
  assert.equal((await actions[nativeHandler](req,native.db,id)).status,422,name+' '+key)
  assert.deepEqual(native.calls,[],name+' '+key)
  assert.equal(native.uploads.size,0)

  const original=fixture(mode)
  globalThis.__documentFixtureClient=original.db
  try{
   await assert.rejects(actions[name](form),/Opslaan mislukt|Kies een document/,name+' '+key)
   assert.deepEqual(original.calls,[],name+' '+key)
   assert.equal(original.uploads.size,0)
  }finally{delete globalThis.__documentFixtureClient}
 }
})
