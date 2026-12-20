import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {existsSync} from 'node:fs'
import {createClient} from '@supabase/supabase-js'
import {encode} from '../lib/migration/wire.ts'

const actor='10000000-0000-4000-8000-000000000001'
const event='10000000-0000-4000-8000-000000000002'
const desk='10000000-0000-4000-8000-000000000003'
const receipt='10000000-0000-4000-8000-000000000004'
const foreign='10000000-0000-4000-8000-000000000005'
const noId='00000000-0000-0000-0000-000000000000'
const server='http://127.0.0.1:55323'
const origin='https://uptilldawn-modern-main.uptilldawn.workers.dev'
const names=['createInventoryTextEntry','createPriceListTextEntry','createEventDocument','createPriceListDocument']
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
function request(name,fd,lang='en',signal){
 const id='lib/actions/uptilldawn.ts#'+name,form=new FormData()
 form.set('_id',id);form.set('_args',JSON.stringify(encode([fd],form)))
 return [new Request(origin+'/api/migration/actions',{method:'POST',headers:{Origin:origin,
  'Sec-Fetch-Site':'same-origin','Cookie':'uptilldawn-language='+lang,'Accept-Language':'nl'},body:form,signal}),id]
}
function fields(name,invalid=false){
 const fd=new FormData()
 for(const [key,value] of Object.entries({event_id:event,workplace_id:name==='createEventDocument'?'':desk,
  title:'Fictitious document',kind:invalid?'invalid':'technical',audience:'employee',
  workplace_name:invalid?'x'.repeat(201):'Drank',price_list_text:'Cola: twee bonnen',content:'Zes kratten'}))fd.set(key,value)
 if(name.endsWith('Document'))fd.set('document',new File(['fixture only'],'fixture.txt',{type:'text/plain'}))
 return fd
}
function fixture(mode,hold){
 const calls=[],uploads=new Set()
 const role=mode.startsWith('remove-lead-')?'responsible_lead':'admin'
 let row=null,scope=null,workId=mode.startsWith('instruction-edit-')?receipt:null
 const fetch=async(raw,options)=>{
  const url=new URL(raw)
  assert.equal(url.origin,server,'requests must stay isolated')
  const path=url.pathname
  if(path.endsWith('/upt_is_admin')||path.endsWith('/upt_is_approved'))return Response.json(true)
  if(path.endsWith('/upt_current_effective_role'))return Response.json(role)
  if(path.endsWith('/upt_current_profile'))return Response.json([{approved:true,account_blocked:false,role}])
  if(path.endsWith('/upt_current_session_context'))
   return Response.json([{id:actor,approved:true,role,effective_role:role,account_blocked:false,is_owner:false}])
  if(path.endsWith('/responsible_assignments')){
   assert.equal(role,'responsible_lead')
   assert.equal(url.searchParams.get('event_id'),'eq.'+event)
   assert.equal(url.searchParams.get('workplace_id'),'eq.'+desk)
   assert.equal(url.searchParams.get('user_id'),'eq.'+actor)
   calls.push(['lead-workplace'])
   return Response.json({workplace_id:mode==='remove-lead-other-workplace'?foreign:desk})
  }
  if(path.endsWith('/upt_feature_allowed')){
   assert.equal(role,'responsible_lead')
   assert.deepEqual(JSON.parse(options.body),{p_feature:'tasks',p_event:event,p_workplace:desk})
   calls.push(['lead-feature'])
   return Response.json(mode==='remove-lead-confirmed')
  }
  if(path.endsWith('/workplaces'))return Response.json({event_id:event,is_active:true})
  if(path.startsWith('/storage/v1/object/work-media/')){
   assert.equal(options.method,'POST')
   const object=path.split('/work-media/')[1]
   const scoped=mode.startsWith('instruction-')?actor+'/'+(mode.endsWith('personal')?'instruction':'briefing')+'/'+workId+'/':actor+'/document/'
   assert.ok(object.startsWith(scoped))
   calls.push(['upload',object]);uploads.add(object)
   if(hold)await hold()
   return Response.json({Key:'work-media/'+object})
  }
  if(mode.startsWith('instruction-')){
   if(path.endsWith('/event_members'))return Response.json({user_id:foreign})
   if(path.endsWith('/briefings')||path.endsWith('/personal_instructions')){
    if(mode.startsWith('instruction-edit-')){
     assert.equal(url.searchParams.get('id'),'eq.'+receipt)
     if(options.method==='GET')return Response.json({event_id:event,workplace_id:desk})
     assert.equal(options.method,'PATCH')
     calls.push(['update'])
     return Response.json({id:receipt,...JSON.parse(options.body)})
    }
    calls.push(['parent',path,options.method])
    assert.equal(options.method,'POST')
    const body=JSON.parse(options.body)
    workId=body.id
    assert.match(workId,/^[0-9a-f-]{36}$/)
    assert.equal(body.created_by,actor)
    assert.equal(body.event_id,event)
    assert.equal(body.workplace_id,desk)
    if(path.endsWith('/personal_instructions'))assert.equal(body.user_id,foreign)
    if(mode.includes('interrupt'))throw Error('fixture interrupted')
    return Response.json(mode.includes('wrong')?{id:receipt}:{id:workId})
   }
   if(path.endsWith('/work_attachments')){
    if(options.method==='HEAD'){
     if(mode.startsWith('instruction-edit-')){
      const key=mode.endsWith('personal')?'personal_instruction_id':'briefing_id'
      assert.equal(url.searchParams.get(key),'eq.'+receipt)
      calls.push(['count'])
      if(mode.includes('-missing-'))return new Response(null)
      if(mode.includes('-negative-'))return new Response(null,{headers:{'Content-Range':'*/-1'}})
      if(mode.includes('-outage-'))return new Response(null,{status:503})
      return new Response(null,{headers:{'Content-Range':mode.includes('-full-')?'*/10':mode.includes('-room-')?'*/9':'*/0'}})
     }
     return new Response(null,{headers:{'Content-Range':'*/0'}})
    }
    calls.push(['metadata'])
    return Response.json(null)
   }
  }
  if(path.endsWith('/checklist_items')){
   const item=mode==='checklist-wrong-row'?foreign:receipt
   const photo=mode==='checklist-wrong-photo'?foreign:receipt
   return Response.json({id:item,photo_path:actor+'/checklist/'+photo+'/'+desk+'.jpg'})
  }
  if(path.endsWith('/upt_remove_operational_checklist_item')||path.endsWith('/upt_set_operational_checklist_item')){
   const reopen=path.endsWith('/upt_set_operational_checklist_item')
   assert.deepEqual(JSON.parse(options.body),reopen?{p_item:receipt,p_complete:false}:{p_item:receipt})
   calls.push(['checklist-write'])
   if(mode==='checklist-held')await hold(options.signal)
   if(mode==='checklist-rejected')return Response.json({code:'P0001',message:'fixture rejection'},{status:400})
   return Response.json(mode==='checklist-unknown'?{unexpected:true}:null)
  }
  if(path.endsWith('/task_assignments')){
   if(mode==='remove-held-lookup')await hold(options.signal)
   return Response.json({id:mode==='remove-stale'?foreign:receipt,tasks:{event_id:event,workplace_id:desk}})
  }
  if(path.endsWith('/upt_remove_task_assignment')){
   assert.deepEqual(JSON.parse(options.body),{p_assignment:receipt})
   calls.push(['remove-assignment'])
   if(mode==='remove-unavailable')return Response.json({message:'fixture unavailable'},500)
   return Response.json(mode==='remove-unexpected'?{unexpected:true}:null)
  }
  if(path.endsWith('/upt_archive_event_document')){
   assert.deepEqual(JSON.parse(options.body),{p_document:receipt})
   calls.push(['archive'])
   if(mode==='archive-held')await hold(options.signal)
   return Response.json(mode==='archive-missing'?null:mode==='archive-invalid'?{unconfirmed:true}:actor+'/document/'+receipt+'.txt')
  }
  if(path==='/storage/v1/object/work-media'&&options.method==='DELETE'){
   if(mode.startsWith('checklist-')){
    const name=actor+'/checklist/'+receipt+'/'+desk+'.jpg'
    assert.deepEqual(JSON.parse(options.body).prefixes,[name])
    calls.push(['checklist-cleanup'])
    return mode==='checklist-cleanup-error'?Response.json({message:'fixture storage outage'},{status:403}):Response.json(mode==='checklist-cleanup-empty'?[]:[{name}])
   }
   if(mode.startsWith('archive-')){
    const args=JSON.parse(options.body)
    calls.push(['archived-delete',args])
    assert.deepEqual(args.prefixes,[actor+'/document/'+receipt+'.txt'])
    if(mode==='archive-cleanup-error')return Response.json({message:'private storage fixture'},403)
    if(mode==='archive-cleanup-unexpected')return Response.json({ok:true})
    if(mode==='archive-cleanup-empty')return Response.json([])
    if(mode==='archive-cleanup-other')return Response.json([{name:actor+'/document/'+foreign+'.txt'}])
    return Response.json([{name:args.prefixes[0]}])
   }
   calls.push(['delete'])
   for(const p of JSON.parse(options.body).prefixes)uploads.delete(p)
   return Response.json([])
  }
  if(path.endsWith('/upt_create_event_document')){
   scope=JSON.parse(options.body)
   assert.ok(uploads.has(scope.p_storage_path),'metadata follows actual upload')
   calls.push(['register'])
   if(!['missing','lookup-error'].includes(mode))row={id:receipt,event_id:scope.p_event,workplace_id:scope.p_workplace,uploaded_by:actor,
    storage_path:scope.p_storage_path,kind:scope.p_kind,audience:scope.p_audience,title:scope.p_title,
    file_name:scope.p_file_name,file_size_bytes:scope.p_file_size_bytes,is_active:true}
   if(mode==='ok')return Response.json(receipt)
   if(mode==='nil-receipt'||mode==='nil-lookup')return Response.json(noId)
   if(mode==='broken-response')return Response.json({unexpected:true})
   if(mode==='lost-response')throw new Error('simulated dropped reply after commit')
   return Response.json({code:'upstream_fixture'},503)
  }
  if(path.endsWith('/event_documents')){
   calls.push(['verify',Object.fromEntries(url.searchParams)])
   assert.equal(options.method,'GET')
   assert.equal(url.searchParams.get('event_id'),'eq.'+event)
   assert.equal(url.searchParams.get('workplace_id'),scope.p_workplace?'eq.'+desk:'is.null')
   assert.equal(url.searchParams.get('uploaded_by'),'eq.'+actor)
   assert.equal(url.searchParams.get('storage_path'),'eq.'+scope.p_storage_path)
   if(mode==='lookup-error')return Response.json({code:'42501'},403)
   if(mode==='wrong-scope')return Response.json([{...row,workplace_id:foreign}])
   if(mode==='wrong-object')return Response.json([{...row,storage_path:actor+'/document/other.txt'}])
   if(mode==='duplicated')return Response.json([row,row])
   if(mode==='nil-lookup')return Response.json([{...row,id:noId}])
   return Response.json(row?[row]:[])
  }
  throw Error('Unexpected fixture request '+path)
 }
 const db=createClient(server,'fixture',{global:{fetch},auth:{persistSession:false,autoRefreshToken:false}})
 db.auth.getUser=async()=>({data:{user:{id:actor}},error:null})
 return {db,calls,uploads}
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
    assert.equal(value.status,409)
    assert.equal((await value.json()).code,'task_removal_unconfirmed')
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
