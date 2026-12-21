import assert from 'node:assert/strict'
import {encode} from '../../lib/migration/wire.ts'

const actor='10000000-0000-4000-8000-000000000001'
const event='10000000-0000-4000-8000-000000000002'
const desk='10000000-0000-4000-8000-000000000003'
const receipt='10000000-0000-4000-8000-000000000004'
const foreign='10000000-0000-4000-8000-000000000005'
const noId='00000000-0000-0000-0000-000000000000'
const server='http://127.0.0.1:55323'
const origin='https://uptilldawn-modern-main.uptilldawn.workers.dev'
const names=['createInventoryTextEntry','createPriceListTextEntry','createEventDocument','createPriceListDocument']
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
function fixture(createClient,mode,hold){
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
   return Response.json({Key:'work-media/'+object,Id:receipt})
  }
  if(mode.startsWith('instruction-')){
   if(path.endsWith('/event_members'))return Response.json({user_id:foreign})
   if(path.endsWith('/briefings')||path.endsWith('/personal_instructions')){
    if(mode.startsWith('instruction-edit-')){
     assert.equal(url.searchParams.get('id'),'eq.'+receipt)
     if(options.method==='GET')return Response.json({event_id:event,workplace_id:desk})
     assert.equal(options.method,'PATCH')
     calls.push(['update'])
     if(mode.includes('-unconfirmed-update-'))return Response.json({id:receipt,title:'An earlier version'})
     if(mode.includes('-rejected-update-'))return Response.json({code:'23514',message:'Fixture record no longer editable'},{status:400})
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
    if(options.method==='DELETE'){
     const scope=url.searchParams.get('storage_path')
     const inserted=[...uploads]
     for(const object of inserted)assert.ok(scope?.includes(object))
     calls.push(['metadata-cleanup',scope])
     if(mode.includes('-cleanup-error-'))return Response.json({code:'42501',message:'Metadata write unavailable'},{status:403})
     const external=actor+'/briefing/'+foreign+'/unrelated.txt'
     if(mode.includes('-cleanup-unconfirmed-'))return Response.json([{storage_path:external}])
     return Response.json([{storage_path:inserted[0]},{storage_path:external}])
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
   if(mode==='remove-read-unavailable')return Response.json({code:'57014',message:'fixture unavailable'},{status:400})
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
    file_name:scope.p_file_name,file_size_bytes:scope.p_file_size_bytes,is_active:true,
    description:scope.p_description||null,mime_type:scope.p_mime_type,offline_critical:scope.p_offline_critical===true}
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

export {actor,event,desk,receipt,foreign,names,request,fields,fixture}
