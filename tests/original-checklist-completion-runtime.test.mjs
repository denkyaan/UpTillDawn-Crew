import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const context='globalThis.checklistCompletionFixture'
const stubs={
 '@/lib/supabase/crew-server':'export const createClient=async()=>'+context+'.db',
 '@/lib/save-success':'export const revalidatePath=async path=>'+context+'.effects.push(path);export const markSaveSuccess=async event=>'+context+'.success?.push(event)',
 '@/lib/actions/auth':'export const getCurrentUser=async()=>{throw Error("unexpected lookup")}',
 '@/lib/geoapify':'export const geocodeGeoapify=async()=>{throw Error("no real provider")};export const drivingRouteGeoapify=geocodeGeoapify',
 'next/navigation':'export const redirect=()=>{throw Error("unexpected navigation")}',
 'server-only':'export {}',
}
const hook=registerHooks({resolve(id,s,next){
 if(stubs[id])return {url:'data:text/javascript,'+encodeURIComponent(stubs[id]),shortCircuit:true}
 if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,s)
 return next(id,s)
}})
const {completeOperationalChecklistItem,removeOperationalChecklistItem,reopenOperationalChecklistItem,archiveEventDocument,archiveEvent,deleteEvent}=await import('../lib/actions/uptilldawn.ts').finally(()=>hook.deregister())

const key=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0')
const [actor,item,other]=[1,2,3].map(key)
function data(photo=true){
 const form=new FormData()
 form.set('item_id',item)
 if(photo)form.set('photo',new File([new Uint8Array([137,80,78,71,13,10,26,10,0,0,0,0])],'fixture.png',{type:'image/png'}))
 return form
}
const ok=data=>({data,error:null})
function fixture(t,{reply=ok(null),matches=true,uploadReply={error:null},cleanupError,verificationError}={}){
 const changes=[],refresh=[]
 let path
 globalThis.checklistCompletionFixture={effects:refresh,db:{
  auth:{getUser:async()=>({data:{user:{id:actor}},error:null})},
  rpc:(name,args)=>{
   if(name==='upt_current_profile')return ok([{approved:true,role:'staff'}])
   if(name==='upt_current_effective_role')return ok('staff')
   assert.equal(name,'upt_set_operational_checklist_item')
   return {retry(enabled){assert.equal(enabled,false);return this},async abortSignal(signal){
    assert.equal(signal.aborted,false)
    changes.push(['write',args])
    if(reply instanceof Error)throw reply
    return reply
   }}
  },
  from:table=>{
   assert.equal(table,'checklist_items')
   const query={
    select:fields=>{assert.equal(fields,'id,completed_by,completed_at,photo_path');return query},
    eq:(column,value)=>{assert.deepEqual([column,value],['id',item]);return query},
    retry:enabled=>{assert.equal(enabled,false);return query},
    abortSignal:signal=>{assert.equal(signal.aborted,false);return query},
    maybeSingle:async()=>{changes.push(['read',item]);if(verificationError)throw verificationError;return ok({id:item,completed_by:matches?actor:other,completed_at:'2034-01-03T08:00:00Z',photo_path:path})},
   }
   return query
  },
  storage:{from:bucket=>{
   assert.equal(bucket,'work-media')
   return {
    upload:async where=>{path=where;changes.push(['upload',path]);if(uploadReply instanceof Error)throw uploadReply;return typeof uploadReply==='function'?uploadReply():uploadReply},
    remove:async paths=>{changes.push(['remove',paths]);if(cleanupError)throw cleanupError;return {error:null}},
   }
  }},
 }}
 t.after(()=>delete globalThis.checklistCompletionFixture)
 return {changes,refresh}
}

test('original checklist keeps and confirms the uploaded photo through one signed lookup',async t=>{
 const f=fixture(t,{reply:Error('connection interrupted')})
 assert.deepEqual(await completeOperationalChecklistItem(data()),{saved:true})
 const [[,path]]=f.changes
 assert.ok(path.startsWith(actor+'/checklist/'+item+'/'))
 assert.deepEqual(f.changes,[['upload',path],['write',{p_item:item,p_complete:true,p_photo_path:path}],['read',item]])
 assert.deepEqual(f.refresh,['/tasks','/workplaces','/inventory'])
})
test('original checklist refuses a mismatched recovery actor without replay, deletion or success',async t=>{
 const f=fixture(t,{reply:{error:{code:'FETCH_ERROR'}},matches:false})
 assert.deepEqual(await completeOperationalChecklistItem(data()),{code:'checklist_completion_unknown'})
 assert.deepEqual(f.changes.map(([kind])=>kind),['upload','write','read'])
 assert.deepEqual(f.refresh,[])
})
test('original checklist only cleans an unlinked upload after explicit database rejection',async t=>{
 const f=fixture(t,{reply:{error:{code:'P0001'}}})
 assert.deepEqual(await completeOperationalChecklistItem(data()),{code:'checklist_completion_rejected'})
 const path=f.changes[0][1]
 assert.deepEqual(f.changes,[['upload',path],['write',{p_item:item,p_complete:true,p_photo_path:path}],['remove',[path]]])
 assert.deepEqual(f.refresh,[])
})
test('original checklist without a photo needs a valid write receipt and cannot confirm an old completion',async t=>{
 const f=fixture(t,{reply:{data:undefined,error:null}})
 assert.deepEqual(await completeOperationalChecklistItem(data(false)),{code:'checklist_completion_unknown'})
 assert.deepEqual(f.changes,[['write',{p_item:item,p_complete:true}]])
 assert.deepEqual(f.refresh,[])
})

test('Original checklist deadline leaves an unconfirmed photo alone and never submits a completion',async t=>{
 let release,begin
 const started=new Promise(resolve=>{begin=resolve})
 const f=fixture(t,{uploadReply:()=>new Promise(resolve=>{release=resolve;begin()})})
 t.mock.timers.enable({apis:['setTimeout']})
 const result=completeOperationalChecklistItem(data())
 await started
 t.mock.timers.tick(19000)
 assert.deepEqual(await result,{code:'checklist_completion_unknown'})
 release({error:null})
 await new Promise(resolve=>setImmediate(resolve))
 assert.deepEqual(f.changes.map(([kind])=>kind),['upload'])
 assert.deepEqual(f.refresh,[])
})

const photoPath=actor+'/checklist/'+item+'/'+other+'.png'
const documentPath=actor+'/document/'+other+'.pdf'
function maintenanceFixture(t,{role='responsible_lead',observed=item,write=ok(null),cleanup,document=false,readActiveRole,readError,beforePhoto=photoPath}={}){
 const changes=[],refresh=[]
 globalThis.checklistCompletionFixture={effects:refresh,db:{
  auth:{getUser:async()=>ok({user:{id:actor}})},
  rpc:async(name,args)=>{
   if(name==='upt_current_profile')return ok([{approved:true,role}])
   if(name==='upt_current_effective_role')return readActiveRole?readActiveRole():ok(role)
   assert.ok(['upt_remove_operational_checklist_item','upt_set_operational_checklist_item','upt_archive_event_document'].includes(name))
   changes.push(['write',name,args])
   if(write instanceof Error)throw write
   return write
  },
  from(table){
   assert.equal(document,false)
   assert.equal(table,'checklist_items')
   const query={
    select(fields){assert.equal(fields,'id,photo_path');return query},
    eq(key,value){assert.deepEqual([key,value],['id',item]);return query},
    retry(enabled){assert.equal(enabled,false);return query},
    abortSignal(signal){assert.ok(signal instanceof AbortSignal);return query},
    async maybeSingle(){changes.push(['read',item]);if(readError)throw readError;return ok({id:observed,photo_path:beforePhoto})},
   }
   return query
  },
  storage:{from(bucket){
   assert.equal(bucket,'work-media')
   return {async remove(paths){changes.push(['cleanup',paths]);if(cleanup instanceof Error)throw cleanup;return cleanup??ok(paths.map(name=>({name})))}}
  }},
 }}
 t.after(()=>delete globalThis.checklistCompletionFixture)
 return {changes,refresh}
}

const maintenanceCases=[
 {action:removeOperationalChecklistItem,rpc:'upt_remove_operational_checklist_item',args:{p_item:item}},
 {action:reopenOperationalChecklistItem,rpc:'upt_set_operational_checklist_item',args:{p_item:item,p_complete:false}},
]
for(const {action,rpc,args} of maintenanceCases){
 test('original '+rpc+' renews the views only when the exact checklist update and photo cleanup were confirmed',async t=>{
  const confirmed=maintenanceFixture(t)
  await action(data(false))
  assert.deepEqual(confirmed.changes,[['read',item],['write',rpc,args],['cleanup',[photoPath]]])
  assert.deepEqual(confirmed.refresh,['/tasks','/workplaces','/inventory'])
  const wrong=maintenanceFixture(t,{observed:other})
  await assert.rejects(action(data(false)),{cause:'checklist_item_read_unconfirmed'})
  assert.deepEqual(wrong.changes,[['read',item]])
  assert.deepEqual(wrong.refresh,[])
  const no=maintenanceFixture(t,{write:{data:null,error:{code:'P0001'}}})
  await assert.rejects(action(data(false)),/checklistpunt kon niet worden gewijzigd/)
  assert.deepEqual(no.changes,[['read',item],['write',rpc,args]])
  assert.deepEqual(no.refresh,[])
  const lost=maintenanceFixture(t,{cleanup:ok([{name:documentPath}])})
  await assert.rejects(action(data(false)),{cause:'checklist_item_cleanup_unconfirmed'})
  assert.deepEqual(lost.changes,[['read',item],['write',rpc,args],['cleanup',[photoPath]]])
  assert.deepEqual(lost.refresh,[])
 })
}

test('removing a checklist item enforces the manager boundary before touching media or checklist rows',async t=>{
 const f=maintenanceFixture(t,{role:'employee'})
 await assert.rejects(removeOperationalChecklistItem(data(false)),/Geen toegang/)
 assert.deepEqual(f.changes,[])
 assert.deepEqual(f.refresh,[])
})

test('checklist maintenance performs no read, mutation or photo removal when the active role stalls',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 const entered=Promise.withResolvers(),reply=Promise.withResolvers()
 const f=maintenanceFixture(t,{readActiveRole(){entered.resolve();return reply.promise}})
 const rejected=assert.rejects(removeOperationalChecklistItem(data(false)),/De aanvraag kon niet worden verwerkt/)
 try{
  await entered.promise
  t.mock.timers.tick(6500)
  await rejected
  assert.deepEqual(f.changes,[])
 }finally{
  reply.resolve(ok('responsible_lead'))
  await new Promise(resolve=>setImmediate(resolve))
  t.mock.timers.reset()
 }
 assert.deepEqual(f.changes,[])
 assert.deepEqual(f.refresh,[])
})

test('archiving a document uses the exact signed private receipt and never cleans up an unconfirmed archive',async t=>{
 const form=new FormData()
 form.set('document_id',item)
 for(const [result,confirm] of [[ok(documentPath),true],[ok(photoPath),false],[ok(null),false]]){
  const f=maintenanceFixture(t,{document:true,write:result})
  if(confirm){
   await archiveEventDocument(form)
   assert.deepEqual(f.refresh,['/events','/inventory','/portals/administration/modules/documents'])
  }else{
   await assert.rejects(archiveEventDocument(form),{name:'EventDocumentArchiveUnconfirmed',phase:'archive'})
   assert.deepEqual(f.refresh,[])
  }
  assert.deepEqual(f.changes,[['write','upt_archive_event_document',{p_document:item}],...(confirm?[['cleanup',[documentPath]]]:[])])
 }
})

test('a rejected or interrupted upload does not submit checklist completion',async t=>{
 for(const [uploadReply,kind] of [[{error:{code:'upload_rejected'}},'rejected'],[Error('upload unavailable'),'unknown']]){
  const f=fixture(t,{uploadReply})
  assert.deepEqual(await completeOperationalChecklistItem(data()),{code:'checklist_completion_'+kind})
  assert.deepEqual(f.changes.map(([kind])=>kind),['upload'])
  assert.deepEqual(f.refresh,[])
 }
 const invalid=fixture(t)
 const form=data(false)
 form.set('photo',new File(['fixture does not have a PNG header'],'fixture.png',{type:'image/png'}))
 assert.deepEqual(await completeOperationalChecklistItem(form),{code:'checklist_completion_rejected'})
 assert.deepEqual(invalid.changes,[])
 assert.deepEqual(invalid.refresh,[])
})


for(const [action,expectedPaths] of [[archiveEvent,['/events']],[deleteEvent,['/events','/admin']]]){
 test('original '+action.name+' refreshes only on the explicit void archive response',async t=>{
  const effects=[],success=[],calls=[]
  let reply=ok(undefined)
  globalThis.checklistCompletionFixture={effects,success,db:{
   auth:{getUser:async()=>ok({user:{id:actor}})},
   rpc(name,args){
    if(name==='upt_is_approved'||name==='upt_is_admin')return Promise.resolve(ok(true))
    assert.equal(name,'upt_archive_event')
    assert.deepEqual(args,{p_event:item})
    calls.push(name)
    let once=false
    const pending={
     retry(value){assert.equal(value,false);once=true;return pending},
     abortSignal(signal){assert.ok(signal instanceof AbortSignal);assert.equal(once,true);return Promise.resolve(reply)},
    }
    return pending
   },
  }}
  t.after(()=>delete globalThis.checklistCompletionFixture)
  const form=new FormData()
  form.set('event_id',item)
  await assert.rejects(action(form),{name:'EventConfigurationUnconfirmed'})
  assert.deepEqual(effects,[])
  assert.deepEqual(success,[])
  assert.equal(calls.length,1)
  reply={data:null,error:{code:'P0001'}}
  await assert.rejects(action(form),/Evenement archiveren mislukt/)
  assert.deepEqual(effects,[])
  assert.deepEqual(success,[])
  assert.equal(calls.length,2)
  reply=ok(null)
  await action(form)
  assert.deepEqual(effects,expectedPaths)
  assert.deepEqual(success,['event_archived'])
  assert.equal(calls.length,3)
 })
}

test('original text-only checklist item can be reopened or removed without requesting photo storage',async t=>{
 for(const {action,rpc,args} of maintenanceCases){
  const f=maintenanceFixture(t,{beforePhoto:null})
  await action(data(false))
  assert.deepEqual(f.changes,[['read',item],['write',rpc,args]])
  assert.deepEqual(f.refresh,['/tasks','/workplaces','/inventory'])
 }
})

test('original checklist review distinguishes unavailable row, uncertain write, and confirmed row with interrupted cleanup',async t=>{
 for(const {action,rpc,args} of maintenanceCases){
  for(const [options,cause,expected] of [
   [{readError:new TypeError('Fixture checklist row did not load')},'checklist_item_read_unconfirmed',[['read',item]]],
   [{write:new TypeError('Fixture checklist acknowledgement lost')},'checklist_item_write_unconfirmed',[['read',item],['write',rpc,args]]],
   [{cleanup:new TypeError('Fixture photo cleanup unavailable')},'checklist_item_cleanup_unconfirmed',[['read',item],['write',rpc,args],['cleanup',[photoPath]]]],
  ]){
   const f=maintenanceFixture(t,options)
   await assert.rejects(action(data(false)),{cause})
   assert.deepEqual(f.changes,expected)
   assert.deepEqual(f.refresh,[])
  }
 }
})

test('original checklist completion keeps a definite no-photo refusal editable and treats unavailable cleanup separately',async t=>{
 const definite={data:null,error:{code:'P0001'}}
 const noPhoto=fixture(t,{reply:definite})
 assert.deepEqual(await completeOperationalChecklistItem(data(false)),{code:'checklist_completion_rejected'})
 assert.deepEqual(noPhoto.changes,[['write',{p_item:item,p_complete:true}]])
 assert.deepEqual(noPhoto.refresh,[])
 const cleanup=fixture(t,{reply:definite,cleanupError:new TypeError('Fixture cleanup interrupted')})
 assert.deepEqual(await completeOperationalChecklistItem(data()),{code:'checklist_completion_rejected'})
 assert.deepEqual(cleanup.changes.map(([step])=>step),['upload','write','remove'])
 assert.deepEqual(cleanup.refresh,[])
 const verify=fixture(t,{reply:Error('Fixture save acknowledgement lost'),verificationError:new TypeError('Fixture read unavailable')})
 assert.deepEqual(await completeOperationalChecklistItem(data()),{code:'checklist_completion_unknown'})
 assert.deepEqual(verify.changes.map(([step])=>step),['upload','write','read'])
 assert.deepEqual(verify.refresh,[])
})

test('original checklist reports a photo only once and a missing update acknowledgement cannot delete old media',async t=>{
 const complete=fixture(t)
 assert.deepEqual(await completeOperationalChecklistItem(data()),{saved:true})
 assert.deepEqual(complete.changes.map(([step])=>step),['upload','write'])
 assert.deepEqual(complete.refresh,['/tasks','/workplaces','/inventory'])
 const pending=maintenanceFixture(t,{write:{data:undefined,error:null}})
 await assert.rejects(reopenOperationalChecklistItem(data(false)),{cause:'checklist_item_write_unconfirmed'})
 assert.deepEqual(pending.changes.map(([step])=>step),['read','write'])
 assert.deepEqual(pending.refresh,[])
 const historic=maintenanceFixture(t,{beforePhoto:actor+'/archive/'+other+'.png'})
 await assert.rejects(reopenOperationalChecklistItem(data(false)),{cause:'checklist_item_cleanup_unconfirmed'})
 assert.deepEqual(historic.changes.map(([step])=>step),['read','write'])
 assert.deepEqual(historic.refresh,[])
})
