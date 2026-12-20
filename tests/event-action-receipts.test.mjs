import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {translateActionUi} from '../lib/ui-translation-catalog-actions.ts'

const subject=new URL('../lib/actions/events.ts',import.meta.url).href
const catalogSubject=new URL('../lib/actions/workplace-catalog.ts',import.meta.url).href
const bridge='globalThis.__eventReceiptFixture'
const hook=registerHooks({resolve(specifier,context,next){
 if(![subject,catalogSubject].includes(context.parentURL))return next(specifier,context)
 const fixtures={
  '@/lib/supabase/crew-server':'export const createClient=async()=>'+bridge+'.db',
  '@/lib/save-success':'export const revalidatePath=async path=>'+bridge+'.paths.push(path);export const markSaveSuccess=async event=>'+bridge+'.success.push(event)',
  '@/lib/facebook-event':'export const fetchFacebookEventInfo=async url=>'+bridge+'.facebook(url)',
  'next/navigation':'export const redirect=path=>{'+bridge+'.redirects.push(path);throw new Error("fixture_redirect")}'
 }
 if(fixtures[specifier])return {url:'data:text/javascript,'+fixtures[specifier],shortCircuit:true}
 if(specifier.startsWith('@/lib/events/'))return next(new URL('../events/'+specifier.split('/').at(-1)+'.ts',subject).href,context)
 if(specifier.startsWith('@/modern/'))return next(new URL('../../'+specifier.slice(2)+'.ts',subject).href,context)
 return next(specifier,context)
}})
const [actions,catalog]=await Promise.all([import(subject),import(catalogSubject)]).finally(()=>hook.deregister())

const actor='10000000-0000-4000-8000-000000000001'
const event='10000000-0000-4000-8000-000000000002'
const template='10000000-0000-4000-8000-000000000003'
const start='2026-12-20T20:00:00+01:00',end='2026-12-21T04:00:00+01:00'
const fields={name:'Fixture event',start_at:start,end_at:end}
const form=values=>{const f=new FormData();for(const [key,value]of Object.entries(values))f.set(key,value);return f}

function fixture(t){
 const calls=[],paths=[],success=[],redirects=[],imported=[]
 const state={actor,approved:true,admin:true,insert:{data:{id:event},error:null},
  applied:{data:event,error:null},setup:{data:{workplaces:0,items:0},error:null},responses:{},facebook:null}
 globalThis.__eventReceiptFixture={paths,success,redirects,facebook:async url=>{imported.push(url);if(state.facebook instanceof Error)throw state.facebook;return state.facebook},db:{
  auth:{getUser:async()=>({data:{user:state.actor?{id:state.actor}:null},error:null})},
  rpc(name,args){
   const pending=(async()=>{
   calls.push([name,args])
   if(name==='upt_is_approved')return {data:state.approved,error:null}
   if(name==='upt_is_admin')return {data:state.admin,error:null}
   if(name==='upt_apply_event_template_v2')return state.applied
   if(name==='upt_sync_workplace_catalog_to_event'){if(state.setup instanceof Error)throw state.setup;return state.setup}
   const reply=state.responses[name]
   if(reply instanceof Error)throw reply
   return reply??{data:null,error:null}
   })()
   return Object.assign(pending,{retry(value){assert.equal(value,false);return pending},abortSignal(signal){assert.ok(signal instanceof AbortSignal);return pending}})
  },
  from(table){return {insert(value){calls.push([table,value]);return {select(field){
   assert.equal(field,'id');let once=false,bounded=false
   const q={retry(value){assert.equal(value,false);once=true;return q},abortSignal(signal){assert.ok(signal instanceof AbortSignal);bounded=true;return q},
    single:async()=>{assert.equal(once&&bounded,true);return state.insert}};return q
  }}}}},
 }}
 t.after(()=>delete globalThis.__eventReceiptFixture)
 return {state,calls,paths,success,redirects,imported}
}

test('a known create rejection is retryable without claiming success, but an interrupted write is unknown',async t=>{
 const x=fixture(t)
 x.state.insert={data:null,error:{code:'23505',message:'PRIVATE diagnostic'}}
 assert.deepEqual(await actions.createEvent(form(fields)),{code:'event_create_rejected'})
 assert.deepEqual(x.paths,[])
 x.state.insert={data:null,error:{code:'57014'}}
 await assert.rejects(actions.createEvent(form(fields)),/kon niet worden bevestigd/)
 assert.equal(x.calls.filter(([name])=>name==='events').length,2)
 assert.equal(x.calls.some(([name])=>name==='upt_sync_workplace_catalog_to_event'),false)
 x.state.insert={data:{id:event},error:null}
 assert.deepEqual(await actions.createEvent(form(fields)),{saved:true})
 assert.equal(x.calls.filter(([name])=>name==='upt_sync_workplace_catalog_to_event').length,1)
})

test('a provider outage returns a retryable pre-write result, then manual creation works once',async t=>{
 const x=fixture(t)
 const link='https://www.facebook.com/events/1234567890/'
 x.state.facebook=new Error('PRIVATE upstream response')
 assert.deepEqual(await actions.createEvent(form({...fields,facebook_event_url:link})),{code:'event_create_import_unavailable'})
 assert.deepEqual(x.imported,[link])
 assert.deepEqual(x.calls.map(([name])=>name),['upt_is_approved','upt_is_admin'])
 assert.deepEqual(x.paths,[])
 assert.deepEqual(x.redirects,[])
 assert.deepEqual(await actions.createEvent(form(fields)),{saved:true})
 assert.deepEqual(x.imported,[link])
 assert.equal(x.calls.filter(([name])=>name==='events').length,1)
 assert.equal(x.calls.filter(([name])=>name==='upt_sync_workplace_catalog_to_event').length,1)
})

test('invalid creation receipt is not a successful create and never starts workplace setup',async t=>{
 const x=fixture(t)
 for(const data of [{}, {id:'pending'},null]){
  x.state.insert={data,error:null}
  x.calls.length=0
  await assert.rejects(actions.createEvent(form(fields)),/kon niet worden bevestigd/)
  assert.equal(x.calls.filter(([name])=>name==='events').length,1)
  assert.equal(x.calls.some(([name])=>name==='upt_sync_workplace_catalog_to_event'),false)
  assert.deepEqual(x.paths,[])
 }
})
test('unverified application of a template does not run follow-up writes or imply the event failed to save',async t=>{
 const x=fixture(t)
 for(const data of [null,'pending',{id:event}]){
  x.state.applied={data,error:null}
  x.calls.length=0
  await assert.rejects(actions.applyEventTemplate(form({template_id:template,...fields})),/kon niet worden bevestigd/)
  assert.equal(x.calls.filter(([name])=>name==='upt_apply_event_template_v2').length,1)
  assert.equal(x.calls.some(([name])=>name==='upt_sync_workplace_catalog_to_event'),false)
  assert.deepEqual(x.paths,[])
 }
})
test('template capture counts only a real template ID as confirmed and never repeats the write',async t=>{
 const x=fixture(t)
 const data=form({event_id:event,template_name:'Fixture template',section_tasks:'on'})
 for(const reply of [{data:null,error:null},{data:'pending',error:null},Error('transport lost')]){
  x.state.responses.upt_capture_event_template=reply
  const before=x.calls.length
  await assert.rejects(actions.captureEventTemplate(data),/kon niet worden bevestigd/)
  assert.equal(x.calls.slice(before).filter(([name])=>name==='upt_capture_event_template').length,1)
  assert.deepEqual(x.paths,[])
 }
 x.state.responses.upt_capture_event_template={data:template,error:null}
 assert.deepEqual(await actions.captureEventTemplate(data),{saved:true})
 assert.deepEqual(x.paths,['/events'])
})

test('template rejections retain editable input, do not report success or begin event setup',async t=>{
 const x=fixture(t)
 for(const rejected of [{code:'23505',message:'PRIVATE diagnostic'},{code:'42501',message:'PRIVATE permission'}]){
  x.state.applied={data:null,error:rejected}
  x.state.responses.upt_capture_event_template={data:null,error:rejected}
  for(const [operation,input] of [['applyEventTemplate',form({template_id:template,...fields})],
   ['captureEventTemplate',form({event_id:event,template_name:'Fixture template',section_tasks:'on'})]]){
   assert.deepEqual(await actions[operation](input),{code:'event_template_rejected'})
  }
  assert.deepEqual(x.paths,[])
  assert.equal(x.calls.some(([name])=>name==='upt_sync_workplace_catalog_to_event'),false)
 }
})
test('confirmed creation begins setup once and keeps recovery in the active portal',async t=>{
 const x=fixture(t)
 const deadline='2026-12-20T12:00:00+01:00'
 x.state.setup=new Error('synthetic unavailable')
 await assert.rejects(actions.createEvent(form({...fields,event_workspace:'administration',address:'Fixture street',latitude:'50.85',longitude:'4.35',registration_deadline:deadline,max_joiners:'12'})),/fixture_redirect/)
 const [write]=x.calls.filter(([name])=>name==='events')
 assert.equal(write[1].address,'Fixture street')
 assert.equal(write[1].latitude,50.85)
 assert.equal(write[1].longitude,4.35)
 assert.equal(write[1].registration_deadline,deadline)
 assert.equal(write[1].max_joiners,12)
 assert.deepEqual(x.calls.filter(([name])=>name==='upt_sync_workplace_catalog_to_event'),[['upt_sync_workplace_catalog_to_event',{p_event:event}]])
 assert.deepEqual(x.redirects,['/portals/administration/modules/events?view=management&event='+event+'&workplace_setup=retry'])
})
test('replacing a typed address with imported metadata never keeps old location coordinates',async t=>{
 const x=fixture(t)
 const link='https://example.invalid/synthetic-event'
 x.state.facebook={name:'Imported fixture',venue:'Imported venue',address:'Imported address'}
 await actions.createEvent(form({...fields,facebook_event_url:link,latitude:'50.5',longitude:'4.2'}))
 const [write]=x.calls.filter(([name])=>name==='events')
 assert.deepEqual(x.imported,[link])
 assert.equal(write[1].name,'Imported fixture')
 assert.equal(write[1].address,'Imported address')
 assert.equal(write[1].latitude,null)
 assert.equal(write[1].longitude,null)
 assert.deepEqual(x.redirects,[])
})
test('invalid dates, a late deadline, incomplete coordinates and unauthorized users perform no event writes',async t=>{
 const x=fixture(t)
 assert.deepEqual(await actions.createEvent(form({...fields,end_at:start})),{code:'event_edit_dates'})
 assert.deepEqual(await actions.createEvent(form({...fields,registration_deadline:end})),{code:'event_edit_deadline'})
 assert.deepEqual(await actions.createEvent(form({...fields,latitude:'51.0'})),{code:'event_edit_invalid'})
 assert.deepEqual(await actions.createEvent(form({name:'Fixture'})),{code:'event_edit_dates'})
 assert.deepEqual(await actions.applyEventTemplate(form({template_id:template,...fields,end_at:start})),{code:'event_template_dates'})
 x.state.admin=false
 await assert.rejects(actions.createEvent(form(fields)),/Geen toegang/)
 x.state.actor=null
 await assert.rejects(actions.createEvent(form(fields)),/Aanmelden vereist/)
 assert.ok(x.calls.every(([name])=>name==='upt_is_admin'||name==='upt_is_approved'))
})
test('template save, event close, archive and restore preserve precise inputs and success state',async t=>{
 const x=fixture(t)
 assert.deepEqual(await actions.captureEventTemplate(form({event_id:event,template_name:'Fixture template'})),{code:'event_template_sections'})
 x.state.responses.upt_capture_event_template={data:template,error:null}
 await actions.captureEventTemplate(form({event_id:event,template_name:' Fixture template ',section_inventory:'on',section_tasks:'on'}))
 await actions.applyEventTemplate(form({template_id:template,...fields,address:' New street ',venue:' Room A '}))
 await actions.closeEvent(form({event_id:event,force:'on',reason:' Fixture reason '}))
 await actions.archiveEvent(form({event_id:event}))
 await actions.archiveEvent(form({event_id:event,force:'on',reason:' explicit '}))
 await actions.restoreEvent(form({event_id:event,reason:' reopen '}))
 assert.deepEqual(x.calls.find(([name])=>name==='upt_capture_event_template'),['upt_capture_event_template',{p_event:event,p_name:'Fixture template',p_sections:['tasks','inventory']}])
 assert.deepEqual(x.calls.find(([name])=>name==='upt_apply_event_template_v2'),['upt_apply_event_template_v2',{p_template:template,p_name:fields.name,p_start:start,p_end:end,p_venue:'Room A',p_address:'New street'}])
 assert.deepEqual(x.calls.find(([name])=>name==='upt_close_event'),['upt_close_event',{p_event:event,p_force:true,p_reason:'Fixture reason'}])
 assert.deepEqual(x.calls.find(([name])=>name==='upt_force_archive_event'),['upt_force_archive_event',{p_event:event,p_reason:'explicit'}])
 assert.deepEqual(x.calls.find(([name])=>name==='upt_restore_event'),['upt_restore_event',{p_event:event,p_reason:'reopen'}])
 assert.deepEqual(x.success,['event_closed','event_archived','event_archived','event_restored'])
 x.state.responses.upt_archive_event={data:null,error:{code:'P0001',message:'fixture rejected archive'}}
 x.state.responses.upt_restore_event={data:null,error:{code:'P0001',message:'fixture rejected restore'}}
 assert.deepEqual(await actions.archiveEventWithState({error:null},form({event_id:event})),{error:'fixture rejected archive'})
 assert.deepEqual(await actions.restoreEventWithState({error:null},form({event_id:event})),{error:'fixture rejected restore'})
 x.state.responses.upt_archive_event={data:null}
 x.state.responses.upt_restore_event={data:null}
 for(const result of [await actions.archiveEventWithState({error:null},form({event_id:event})),
  await actions.restoreEventWithState({error:null},form({event_id:event}))]){
  assert.equal(result.unconfirmed,true)
  assert.match(result.error,/Controleer het evenementenoverzicht/)
 }
 assert.deepEqual(x.success,['event_closed','event_archived','event_archived','event_restored'])
})

test('the uncertain-save advice tells users in all four languages to check the event list first',()=>{
 const message='De opslag kon niet worden bevestigd. Controleer het evenementenoverzicht voordat je opnieuw opslaat.'
 assert.equal(translateActionUi(message,'nl'),message)
 assert.match(translateActionUi(message,'en'),/Check the events list before trying again/)
 assert.match(translateActionUi(message,'fr'),/Vérifiez la liste des événements avant de réessayer/)
 assert.match(translateActionUi(message,'de'),/Prüfe die Veranstaltungsliste, bevor du erneut speicherst/)
})

test('event lifecycle never announces an unconfirmed close, archive or restore, and does not replay',async t=>{
 const subject=fixture(t)
 const input=form({event_id:event,force:'on',reason:'synthetic explicit reason'})
 const regular=form({event_id:event})
 const invalid=[{data:undefined,error:null},{data:null},{data:{id:event},error:null},{error:null},new Error('connection lost'),{data:null,error:{code:'PGRST000'}}]
 for(const [method,rpc,fields] of [
  ['closeEvent','upt_close_event',input],['archiveEvent','upt_archive_event',regular],
  ['archiveEvent','upt_force_archive_event',input],['restoreEvent','upt_restore_event',regular]
 ]){
  for(const outcome of invalid){
   subject.state.responses[rpc]=outcome
   subject.calls.length=0;subject.paths.length=0
   await assert.rejects(actions[method](fields),{name:'EventConfigurationUnconfirmed'})
   assert.deepEqual(subject.paths,[])
   assert.deepEqual(subject.success,[])
   assert.equal(subject.calls.filter(([name])=>name===rpc).length,1)
  }
 }
})

test('confirmed event creation or template application keeps setup retry when the catalog receipt is unverifiable',async t=>{
 const x=fixture(t)
 for(const [name,input] of [['createEvent',fields],['applyEventTemplate',{...fields,template_id:template}]]){
  for(const setup of [{data:null,error:null},{data:{workplaces:1},error:null},{data:{workplaces:1,items:-1},error:null}]){
   x.state.setup=setup
   x.calls.length=0
   x.redirects.length=0
   await assert.rejects(actions[name](form({...input,event_workspace:'administration'})),/fixture_redirect/)
   assert.deepEqual(x.redirects,['/portals/administration/modules/events?view=management&event='+event+'&workplace_setup=retry'])
   assert.equal(x.calls.filter(([operation])=>operation===(name==='createEvent'?'events':'upt_apply_event_template_v2')).length,1)
   assert.deepEqual(x.calls.filter(([operation])=>operation==='upt_sync_workplace_catalog_to_event'),[['upt_sync_workplace_catalog_to_event',{p_event:event}]])
  }
 }
})

test('original event-scoped recovery clears the notice only with explicit counts, including zero',async t=>{
 const x=fixture(t)
 const data=form({event_id:event,event_workspace:'administration',workplace_setup:'retry'})
 x.state.setup={data:null,error:null}
 await assert.rejects(catalog.syncCatalogToEvent(data),/Synchronisatie niet bevestigd/)
 assert.deepEqual(x.paths,[])
 assert.deepEqual(x.redirects,[])
 x.state.setup={data:{workplaces:0,items:0},error:null}
 await assert.rejects(catalog.syncCatalogToEvent(data),/fixture_redirect/)
 assert.deepEqual(x.redirects,['/portals/administration/modules/events?view=management&event='+event])
 assert.deepEqual(x.calls.filter(([operation])=>!['upt_is_admin','upt_is_approved'].includes(operation)),[
  ['upt_sync_workplace_catalog_to_event',{p_event:event}],['upt_sync_workplace_catalog_to_event',{p_event:event}],
 ])
})

test('original normal closure and restoration omit optional reasons and only clear old UI feedback after confirmation',async t=>{
 const x=fixture(t)
 await actions.closeEvent(form({event_id:event}))
 assert.deepEqual(await actions.archiveEventWithState({error:'Previous archive attempt'},form({event_id:event})),{error:null})
 assert.deepEqual(await actions.restoreEventWithState({error:'Previous restore attempt',unconfirmed:true},form({event_id:event,reason:'  '})),{error:null})
 assert.deepEqual(x.calls.filter(([name])=>['upt_close_event','upt_archive_event','upt_restore_event'].includes(name)),[
  ['upt_close_event',{p_event:event,p_force:false,p_reason:undefined}],
  ['upt_archive_event',{p_event:event}],
  ['upt_restore_event',{p_event:event,p_reason:undefined}],
 ])
 assert.deepEqual(x.success,['event_closed','event_archived','event_restored'])
 assert.deepEqual(x.paths,['/events','/admin','/events','/admin','/events','/admin'])
})

test('original lifecycle forms explain an explicit rejection without an upstream message and never announce success',async t=>{
 const x=fixture(t)
 for(const name of ['upt_close_event','upt_archive_event','upt_restore_event'])x.state.responses[name]={data:null,error:{code:'P0001',message:''}}
 const input=form({event_id:event})
 await assert.rejects(actions.closeEvent(input),{message:'Evenement afsluiten mislukt.'})
 assert.deepEqual(await actions.archiveEventWithState({error:null},input),{error:'Evenement archiveren mislukt.'})
 assert.deepEqual(await actions.restoreEventWithState({error:null},input),{error:'Evenement herstellen mislukt.'})
 assert.deepEqual(x.paths,[])
 assert.deepEqual(x.success,[])
 const calls=x.calls.map(([name])=>name).filter(name=>name.startsWith('upt_')&&!name.startsWith('upt_is_'))
 assert.deepEqual(calls,['upt_close_event','upt_archive_event','upt_restore_event'])
})
