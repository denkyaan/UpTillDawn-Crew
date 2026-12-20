import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {eventConfigurationUnconfirmedResponse} from '../lib/events/event-configuration-receipt.ts'
import {decode,encode} from '../lib/migration/wire.ts'
import {nativeCatalogActionResponse} from '../modern/src/api/native-catalog-event-actions.ts'
import {emergencySaveUnconfirmedResponse} from '../lib/events/emergency-save-confirmation.ts'

const source=new URL('../lib/actions/events.ts',import.meta.url).href
const slot=Symbol.for('upt.original.lifecycle.fixture')
const state='globalThis[Symbol.for("upt.original.lifecycle.fixture")]'
const aliases={
 '@/lib/supabase/crew-server':'export const createClient=async()=>'+state+'.db',
 '@/lib/save-success':'export const revalidatePath=async path=>'+state+'.effects.push(path); export const markSaveSuccess=async state=>'+state+'.effects.push(state)',
 'next/navigation':'export const redirect=path=>{throw Error("REDIRECT:"+path)}',
}
const hook=registerHooks({resolve(id,context,next){
 if(context.parentURL!==source)return next(id,context)
 if(Object.hasOwn(aliases,id))return {url:'data:text/javascript,'+encodeURIComponent(aliases[id]),shortCircuit:true}
 if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,context)
 return next(id,context)
}})
const actions=await import(source).finally(()=>hook.deregister())

const id=n=>'d9000000-0000-4000-8000-'+String(n).padStart(12,'0')
const [actor,event]=[1,2].map(id)
const ok=data=>({data,error:null})
function fixture({receipt=ok(null),transport='builder',sync}={}){
 const sends=[],effects=[],signals=[]
 const root={
  auth:{getUser:async()=>ok({user:{id:actor}})},
  rpc(name,args){
   if(name==='upt_is_approved'||name==='upt_is_admin')return Promise.resolve(ok(true))
   sends.push([name,args])
   const finish=()=>name==='upt_sync_workplace_catalog_to_event'&&sync!==undefined?(typeof sync==='function'?sync():sync):typeof receipt==='function'?receipt():receipt
   if(transport==='promise')return Promise.resolve().then(finish)
   return {retry(flag){assert.equal(flag,false);return this},async abortSignal(signal){
    assert.equal(signal.aborted,false)
    signals.push(signal)
    return finish()
   }}
  },
 }
 return {sends,effects,signals,db:root}
}
function fields(options){
 const fd=new FormData()
 for(const [name,value] of Object.entries({event_id:event,...options}))if(value!==undefined)fd.set(name,value)
 return fd
}
async function run(desk,operation,options,caret){
 const form=fields(options),prior=[...form]
 globalThis[slot]=desk
 try{
  const result=await caret(()=>operation(form))
  assert.deepEqual([...form],prior)
  return result
 }finally{delete globalThis[slot]}
}
const call=invoke=>invoke()
const mode=[
 ['closeEvent','event_closed','upt_close_event'],
 ['archiveEvent','event_archived','upt_archive_event'],
 ['restoreEvent','event_restored','upt_restore_event'],
]

test('Original event close, archive and restore preserve explicit choices and refresh only on the exact void receipt',async()=>{
 for(const [operation,success,rpc] of mode)for(const [force,reason,normalized] of [['on','  Organizer note  ','Organizer note'],['',' ',undefined]]){
  const desk=fixture({transport:force?'builder':'promise'})
  await run(desk,actions[operation],{force,reason},call)
  const expected=operation==='closeEvent'?{p_event:event,p_force:!!force,p_reason:normalized}:
   operation==='restoreEvent'?{p_event:event,p_reason:normalized}:force?{p_event:event,p_reason:normalized}:{p_event:event}
  assert.deepEqual(desk.sends,[[operation==='archiveEvent'&&force?'upt_force_archive_event':rpc,expected]])
  assert.deepEqual(desk.effects,['/events','/admin',success])
  assert.equal(desk.signals.length,force?1:0)
 }
})

test('Original event state preserves actual rejection reasons and never retries or refreshes an uncertain lifecycle write',async()=>{
 const interrupted=()=>{throw new Error('Temporary lifecycle response unavailable')}
 for(const [operation] of mode)for(const [stored,reason] of [
  [{data:null,error:{code:'23514',message:'Blocked pending crew checkout'}},'Blocked pending crew checkout'],
  [{data:null,error:{code:'P0001'}},null],
  [{data:false,error:null},undefined],
  [{data:null},undefined],
  [{data:null,error:{code:'PGRST000'}},undefined],
  [interrupted,undefined],
 ]){
  const desk=fixture({receipt:stored})
  const expected=reason?{message:reason}:reason===null?/mislukt/:{cause:'event_configuration_unconfirmed'}
  await run(desk,actions[operation],{force:'',reason:'Still reviewing'},invoke=>assert.rejects(invoke,expected))
  assert.equal(desk.sends.length,1)
  assert.deepEqual(desk.effects,[])
 }
})

test('Original archive and restore keep local editor receipt state separate from definite validation failure',async()=>{
 for(const action of ['archiveEventWithState','restoreEventWithState']){
  const operation=fd=>actions[action]({error:null},fd)
  const ready=fixture()
  assert.deepEqual(await run(ready,operation,{},call),{error:null})
  const unknown=fixture({receipt:ok(false)})
  const receipt=await run(unknown,operation,{},call)
  assert.match(receipt.error,/niet worden bevestigd/)
  assert.equal(receipt.unconfirmed,true)
  assert.equal(unknown.sends.length,1)
  assert.deepEqual(unknown.effects,[])
  const missing=fixture()
  const invalid=await run(missing,operation,{event_id:undefined},call)
  assert.equal(typeof invalid.error,'string')
  assert.equal(invalid.unconfirmed,undefined)
  assert.deepEqual(missing.sends,[])
 }
})

test('Original event-state and emergency confirmation messages stay in the current locale and direct staff to verify before retry',async()=>{
 for(const [cookie,accept,trail] of [
  ['a=x; uptilldawn-language=fr','en',/réessay/i],
  ['uptilldawn-language=bad','de-AT',/erneut/i],
  ['a=x','en-GB',/trying again/i],
  ['a=x','pt',/opnieuw/i],
  [null,null,/opnieuw/i],
 ]){
  const headers=new Headers()
  if(cookie)headers.set('cookie',cookie)
  if(accept)headers.set('accept-language',accept)
  const query=new Request('https://crew.fixture.invalid/event',{headers})
  for(const [response,code] of [
   [eventConfigurationUnconfirmedResponse(query),'event_configuration_unconfirmed'],
   [emergencySaveUnconfirmedResponse(query),'emergency_save_unconfirmed'],
  ]){
   assert.equal(response.status,409)
   assert.equal(response.headers.get('cache-control'),'private, no-store')
   const json=await response.json()
   assert.equal(json.code,code)
   assert.match(json.error,trail)
  }
 }
})

test('Event templates capture exact selected sections and synchronize only a confirmed new event in its current portal',async()=>{
 const template=id(11),created=id(12)
 const valid={template_id:template,name:' Friday setup ',start_at:'2035-09-10T20:30:00+02:00',end_at:'2035-09-11T03:00:00+02:00'}
 const scopeFor=origin=>origin==='administration'?'/portals/administration/modules/events?view=management&event='+created:'/events?event='+created
 const configured=ok({workplaces:2,items:7})
 const rejected={data:null,error:{code:'23514'}}
 const unknown='event_configuration_unconfirmed'
 const writeFor=(mode,patch)=>mode==='capture'?['upt_capture_event_template',{
  p_event:event,p_name:'Friday template',p_sections:patch.section_briefing==='on'?['briefing']:['workplaces','tasks','checklists','inventory'],
 }]:['upt_apply_event_template_v2',{p_template:template,p_name:'Friday setup',p_start:valid.start_at,p_end:valid.end_at,
  p_venue:patch.venue?.trim()||undefined,p_address:patch.address?.trim()||undefined}]
 for(const row of [
  {name:'capture public Event desk and choose only selected sections',mode:'capture',patch:{section_workplaces:'on',section_briefing:'off',section_tasks:'on',section_checklists:'on',section_inventory:'on'},receipt:ok(template),saved:true},
  {name:'capture briefing alone without syncing',mode:'capture',patch:{section_briefing:'on'},receipt:ok(template),saved:true},
  {name:'reject capture with no selected sections',mode:'capture',patch:{section_workplaces:'off'},code:'event_template_sections'},
  {name:'reject missing template name',mode:'capture',patch:{template_name:' ',section_tasks:'on'},code:'event_template_invalid'},
  {name:'empty optional venue is not replacement data',mode:'apply',patch:{venue:'  '},receipt:ok(created),sync:configured,saved:true},
  {name:'confirmed no-op setup is successful',mode:'apply',patch:{venue:' Local theatre ',address:' Stage entrance 1 '},receipt:ok(created),sync:ok({workplaces:0,items:0}),saved:true},
  {name:'fall back within Admin event detail if inventory setup false',mode:'apply',patch:{event_workspace:'crew'},receipt:ok(created),sync:ok(false),retry:true},
  {name:'fall back within Office when catalog setup loses its response',mode:'apply',patch:{event_workspace:'administration'},receipt:ok(created),sync:()=>{throw new Error('Temporary catalog interruption')},retry:true},
  {name:'partial setup counts do not confirm completion',mode:'apply',patch:{event_workspace:'administration'},receipt:ok(created),sync:ok({workplaces:2}),retry:true},
  {name:'declined template cannot create or synchronize an event',mode:'apply',patch:{},receipt:rejected,code:'event_template_rejected'},
  {name:'declined capture never refreshes event lists',mode:'capture',patch:{section_briefing:'on'},receipt:rejected,code:'event_template_rejected'},
  {name:'missing resulting event cannot authorize synchronization',mode:'apply',patch:{},receipt:ok(null),code:unknown},
  {name:'ambiguous creation keeps the form unrefreshed',mode:'apply',patch:{},receipt:{data:created},code:unknown},
  {name:'ambiguous capture does not offer a fake template',mode:'capture',patch:{section_briefing:'on'},receipt:ok({id:template}),code:unknown},
  {name:'impossible civil date gets a validation result before RPC',mode:'apply',patch:{start_at:'2035-02-29T20:30:00+02:00'},code:'event_template_dates'},
  {name:'missing timezone is not silently interpreted',mode:'apply',patch:{start_at:'2035-09-10T20:30:00'},code:'event_template_dates'},
  {name:'end cannot be earlier after converting timezone',mode:'apply',patch:{start_at:'2035-09-10T20:30:00+02:00',end_at:'2035-09-10T19:00:00+01:00'},code:'event_template_dates'},
  {name:'invalid template selection',mode:'apply',patch:{template_id:'previous draft'},code:'event_template_invalid'},
 ]){
  for(const runtime of ['original','native']){
   const {mode,patch,receipt,sync}=row
   const operation=mode==='capture'?'captureEventTemplate':'applyEventTemplate'
   const input={...(mode==='capture'?{template_name:' Friday template '}:valid),...patch}
   const desk=fixture({receipt,sync})
   if(runtime==='original'){
    const care=row.retry||row.code===unknown?fn=>assert.rejects(fn(),row.retry?{message:'REDIRECT:'+scopeFor(patch.event_workspace)+'&workplace_setup=retry'}:{cause:unknown}):call
    const result=await run(desk,actions[operation],input,care)
    if(row.saved)assert.deepEqual(result,{saved:true},row.name)
    else if(row.code&&row.code!==unknown)assert.deepEqual(result,{code:row.code},row.name)
    assert.deepEqual(desk.effects,row.saved||row.retry?(mode==='capture'?['/events']:['/events','/workplaces','/inventory','/briefings']):[],row.name)
   }else{
    const selected='lib/actions/events.ts#'+operation
    const body=new FormData()
    body.set('_id',selected)
    body.set('_args',JSON.stringify(encode([fields(input)],body)))
    const request=new Request('https://fixture.invalid/api/migration/actions',{method:'POST',
     headers:{origin:'https://fixture.invalid','accept-language':'en'},body})
    const response=await nativeCatalogActionResponse(request,desk.db,selected)
    const payload=await response.json()
    assert.equal(response.status,row.code===unknown?409:200,row.name)
    assert.equal(response.headers.get('cache-control'),'private, no-store',row.name)
    if(row.retry)assert.deepEqual(payload,{redirect:scopeFor(patch.event_workspace)+'&workplace_setup=retry'},row.name)
    else if(row.code===unknown)assert.equal(payload.code,unknown,row.name)
    else{
     assert.equal(payload.refresh,Boolean(row.saved),row.name)
     assert.deepEqual(decode(payload.value,new FormData()),row.saved?{saved:true}:{code:row.code},row.name)
    }
   }
   const expected=receipt?[writeFor(mode,patch)]:[]
   if(mode==='apply'&&(row.saved||row.retry))expected.push(['upt_sync_workplace_catalog_to_event',{p_event:created}])
   assert.deepEqual(desk.sends,expected,row.name+' '+runtime)
  }
 }
})

async function runNativeCatalog(selected,input,db){
 const body=new FormData()
 body.set('_id',selected)
 body.set('_args',JSON.stringify(encode([input instanceof FormData?input:fields(input)],body)))
 const request=new Request('https://fixture.invalid/api/migration/actions',{method:'POST',
  headers:{origin:'https://fixture.invalid','accept-language':'en'},body})
 const response=await nativeCatalogActionResponse(request,db,selected)
 assert.equal(response.headers.get('cache-control'),'private, no-store')
 return [response,await response.json()]
}

test('Native catalog saves normal setup edits exactly once and only follows confirmed writes with scoped future refresh',async()=>{
 const workplace=id(25),item=id(26),second=id(27)
 const notice='upt-save-success=catalog_sync_incomplete;'
 for(const [operation,rpc,input,expected,receipt,result] of [
  ['createCatalogWorkplace','upt_create_workplace_catalog',{name:'  Door team  ',description:'  Left gate  ',minimum_staff:'2',target_staff:'3',maximum_staff:'4',sort_order:'1'},
   {p_name:'Door team',p_description:'Left gate',p_minimum_staff:2,p_target_staff:3,p_maximum_staff:4,p_sort_order:1},ok(workplace),200],
  ['updateCatalogWorkplace','upt_update_workplace_catalog',{workplace_id:workplace,name:'Door crew',is_active:'on'},
   {p_workplace:workplace,p_name:'Door crew',p_description:undefined,p_minimum_staff:0,p_target_staff:0,p_maximum_staff:undefined,p_sort_order:0,p_is_active:true},ok(null),200],
  ['createCatalogItem','upt_create_workplace_catalog_item',{workplace_id:workplace,name:' Scanner ',category:' Devices ',quantity:'6'},
   {p_workplace:workplace,p_name:'Scanner',p_category:'Devices',p_quantity:6},ok(item),200],
  ['updateCatalogItem','upt_update_workplace_catalog_item',{item_id:item,name:'Old scanner',category:' ',quantity:'0'},
   {p_item:item,p_name:'Old scanner',p_category:undefined,p_quantity:0,p_is_active:false},ok(null),200],
  ['createCatalogWorkplace',null,{name:'Door',minimum_staff:'3',target_staff:'2'},null,null,422],
  ['updateCatalogWorkplace',null,{workplace_id:workplace,name:'Door',target_staff:'4',maximum_staff:'2'},null,null,422],
  ['createCatalogItem',null,{workplace_id:workplace,name:'Scanner',quantity:'-1'},null,null,422],
  ['createCatalogItem','upt_create_workplace_catalog_item',{workplace_id:workplace,name:'Scanner'},
   {p_workplace:workplace,p_name:'Scanner',p_category:undefined,p_quantity:0},ok(null),409],
  ['updateCatalogItem','upt_update_workplace_catalog_item',{item_id:item,name:'Scanner'},
   {p_item:item,p_name:'Scanner',p_category:undefined,p_quantity:0,p_is_active:false},{data:null,error:{code:'23514'}},422],
 ]){
  for(const partial of result===200?[false,true]:[false]){
   const desk=fixture({receipt,sync:ok({workplaces:2,items:6})})
   let readers=0
   desk.db.from=table=>{
    readers++
    assert.equal(table,'events')
    return {select(columns,options){
     assert.deepEqual([columns,options],['id',{count:'exact'}])
     return {neq(key,value){
      assert.deepEqual([key,value],['status','archived'])
      return {gte(key,value){
       assert.equal(key,'end_at')
       assert.ok(Number.isFinite(Date.parse(value)))
       return Promise.resolve({...ok([{id:second}]),count:partial?2:1})
      }}
     }}
    }}
   }
   const [response,payload]=await runNativeCatalog('lib/actions/workplace-catalog.ts#'+operation,input,desk.db)
   assert.equal(response.status,result,operation)
   assert.deepEqual(desk.sends,[...(rpc?[[rpc,expected]]:[]),...(result===200?[['upt_sync_workplace_catalog_to_event',{p_event:second}]]:[])])
   assert.equal(readers,result===200?1:0)
   if(result===200){
    assert.equal(payload.refresh,true)
    assert.equal(decode(payload.value,new FormData()),undefined)
   }else{
    assert.equal(payload.code,result===409?'workplace_catalog_creation_unconfirmed':'action_failed')
    assert.notEqual(payload.refresh,true)
   }
   assert.equal(response.headers.get('set-cookie')?.startsWith(notice)??false,partial)
  }
 }
})

test('Native checklist creation distinguishes unavailable and missing workplace lookup from a confirmed write or rejection',async()=>{
 const workplace=id(29),checklist=id(30)
 const lookup=ok({id:workplace,event_id:event})
 for(const [kind,role,read,receipt,status,code,write] of [
  ['opening','responsible_lead',lookup,ok(checklist),200,null,true],
  ['closing','admin',lookup,ok(checklist),200,null,true],
  ['safety','',lookup,ok(checklist),200,null,true],
  ['custom','responsible_lead',lookup,{data:null,error:{code:'23505'}},422,'action_failed',true],
  ['safety','responsible_lead',lookup,ok(null),409,'checklist_creation_unconfirmed',true],
  ['opening','responsible_lead',ok(null),null,422,'action_failed',false],
  ['opening','responsible_lead',{data:null,error:{code:'PGRST000'}},null,503,'checklist_workplace_unavailable',false],
  ['opening','responsible_lead',ok({id:workplace,event_id:null}),null,503,'checklist_workplace_unavailable',false],
  ['opening','responsible_lead',()=>{throw Error('Temporary workplace response interruption')},null,503,'checklist_workplace_unavailable',false],
  ['weekly','responsible_lead',lookup,null,422,'action_failed',false],
 ]){
  const desk=fixture({receipt})
  const rpc=desk.db.rpc
  desk.db.rpc=(name,args)=>name==='upt_current_profile'
   ?Promise.resolve(ok([{approved:true,role:'responsible_lead'}]))
   :name==='upt_current_effective_role'?Promise.resolve(ok(role)):rpc(name,args)
  let reads=0
  desk.db.from=table=>{
   assert.equal(table,'workplaces')
   return {select(columns){
    assert.equal(columns,'id,event_id')
    return {eq(key,value){
     assert.deepEqual([key,value],['id',workplace])
     return {retry(flag){assert.equal(flag,false);return this},abortSignal(signal){assert.equal(signal.aborted,false);return this},async maybeSingle(){
      reads++
      return typeof read==='function'?read():read
     }}
    }}
   }}
  }
  const [response,payload]=await runNativeCatalog('lib/actions/uptilldawn.ts#createOperationalChecklist',
   {kind,workplace_id:workplace,title:'  Check lighting  ',description:'  Inspect aisle  '},desk.db)
  assert.equal(response.status,status,kind)
  assert.equal(reads,kind==='weekly'?0:1)
  assert.equal(payload.code,code??undefined)
  assert.equal(Boolean(payload.refresh),status===200)
  if(status===503)assert.match(payload.error,/Nothing was saved/)
  if(status===409)assert.match(payload.error,/Check the checklist on this page/)
  assert.deepEqual(desk.sends,write?[['upt_create_operational_checklist',{
   p_event:event,p_workplace:workplace,p_kind:kind,p_title:'Check lighting',p_description:'Inspect aisle',
  }]]:[])
 }
})

test('Native event copy rejects invalid dates locally and confirms only an independent event before refreshing',async()=>{
 const selected='lib/actions/uptilldawn.ts#duplicateEvent'
 const newer=id(55),start='2035-09-10T20:30:00+02:00',end='2035-09-11T03:00:00+02:00'
 for(const [options,receipt,status,expectedCode] of [
  [{start_at:' ',end_at:end},null,200,'event_edit_dates'],
  [{start_at:start,end_at:end},ok(newer),200,undefined],
  [{start_at:start,end_at:end},ok(event),409,'event_configuration_unconfirmed'],
  [{start_at:start,end_at:end},ok(event.toUpperCase()),409,'event_configuration_unconfirmed'],
  [{},ok(null),409,'event_configuration_unconfirmed'],
  [{}, {data:newer},409,'event_configuration_unconfirmed'],
  [{}, {data:null,error:{code:'23505'}},200,'event_create_rejected'],
  [{},()=>{throw Error('Temporary service interruption')},409,'event_configuration_unconfirmed'],
  [{name:' '},null,200,'event_edit_invalid'],
  [{start_at:'2035-02-29T20:30:00+02:00',end_at:end},null,200,'event_edit_invalid'],
  [{start_at:end,end_at:start},null,200,'event_edit_dates'],
 ]){
  const desk=fixture({receipt})
  const input={name:'  Next run  ',start_at:start,end_at:end,...options}
  const [response,payload]=await runNativeCatalog(selected,input,desk.db)
  assert.equal(response.status,status,JSON.stringify(options))
  if(status===409){
   assert.equal(payload.code,expectedCode)
   assert.match(payload.error,/Check the event list before trying again/)
  }else if(expectedCode){
   assert.deepEqual(decode(payload.value,new FormData()),{code:expectedCode})
   assert.equal(payload.refresh,false)
  }else{
   assert.deepEqual(decode(payload.value,new FormData()),{saved:true})
   assert.equal(payload.refresh,true)
  }
  assert.deepEqual(desk.sends,receipt?[['upt_duplicate_event',{
   p_event:event,p_name:'Next run',p_start:input.start_at,p_end:input.end_at,
  }]]:[])
 }
})

test('Native direct archive and legacy delete wording both require one confirmed reversible archive',async()=>{
 for(const operation of ['archiveEvent','deleteEvent'])for(const [receipt,status,code] of [
  [ok(null),200,undefined],
  [ok(false),409,'event_configuration_unconfirmed'],
  [{data:null,error:{code:'23514'}},422,'action_failed'],
  [{data:null,error:{code:'PGRST000'}},409,'event_configuration_unconfirmed'],
  [()=>{throw Error('Temporary archive response interruption')},409,'event_configuration_unconfirmed'],
 ]){
  const desk=fixture({receipt})
  const [response,payload]=await runNativeCatalog('lib/actions/uptilldawn.ts#'+operation,{},desk.db)
  assert.equal(response.status,status,operation)
  assert.equal(payload.code,code)
  assert.equal(Boolean(payload.refresh),status===200)
  assert.deepEqual(desk.sends,[['upt_archive_event',{p_event:event}]])
 }
})

test('Original and native event templates retain the draft when the editor submits ambiguous repeated controls',async()=>{
 const template=id(76)
 const start='2035-09-10T20:30:00+02:00',end='2035-09-11T03:00:00+02:00'
 for(const [operation,fieldsToRepeat] of [
  ['captureEventTemplate',{event_id:id(77),template_name:'Old draft',section_tasks:'off',section_briefing:'on'}],
  ['applyEventTemplate',{template_id:id(77),name:'Old draft',start_at:end,end_at:start,venue:'Another venue',address:'Other address',event_workspace:'crew'}],
 ]){
  const selected='lib/actions/events.ts#'+operation
  const fieldsForTemplate=()=>fields(operation==='captureEventTemplate'
   ?{template_name:'Summer rehearsal',section_tasks:'on',section_briefing:'off'}
   :{template_id:template,name:'Summer rehearsal',start_at:start,end_at:end,venue:'Theatre',address:'Side door',event_workspace:'administration'})
  for(const [key,value] of Object.entries(fieldsToRepeat)){
   const input=fieldsForTemplate()
   input.append(key,value)
   const code=key.startsWith('section_')?'event_template_sections':
    key==='start_at'||key==='end_at'?'event_template_dates':'event_template_invalid'
   const original=fixture({receipt:ok(template),sync:ok({workplaces:0,items:0})})
   globalThis[slot]=original
   try{
    assert.deepEqual(await actions[operation](input),{code},key)
   }finally{delete globalThis[slot]}
   assert.deepEqual(original.sends,[],key)
   assert.deepEqual(original.effects,[],key)
   const native=fixture({receipt:ok(template),sync:ok({workplaces:0,items:0})})
   const body=new FormData()
   body.set('_id',selected)
   body.set('_args',JSON.stringify(encode([input],body)))
   const response=await nativeCatalogActionResponse(new Request('https://fixture.invalid/api/migration/actions',{method:'POST',
    headers:{origin:'https://fixture.invalid'},body}),native.db,selected)
   assert.equal(response.status,200,key)
   const reply=await response.json()
   assert.equal(reply.refresh,false,key)
   assert.deepEqual(decode(reply.value,new FormData()),{code},key)
   assert.deepEqual(native.sends,[],key)
   assert.equal([...input.getAll(key)].length,2)
  }
  const corrected=Object.fromEntries(fieldsForTemplate())
  const fresh=fixture({receipt:ok(template),sync:ok({workplaces:0,items:0})})
  const [response,payload]=await runNativeCatalog(selected,corrected,fresh.db)
  assert.equal(response.status,200)
  assert.equal(payload.refresh,true)
  assert.deepEqual(decode(payload.value,new FormData()),{saved:true})
  assert.equal(fresh.sends.length,operation==='captureEventTemplate'?1:2)
 }
})

test('native catalog editor never saves stale competing workplace or inventory controls and accepts the corrected draft',async()=>{
 const workplace=id(85),item=id(86)
 for(const [operation,draft,stale,expectedRpc] of [
  ['createCatalogWorkplace',{name:'Stage',minimum_staff:'1',target_staff:'2',maximum_staff:'3'},
   {name:'Previous plan',target_staff:'3',maximum_staff:'4'},'upt_create_workplace_catalog'],
  ['updateCatalogWorkplace',{workplace_id:workplace,name:'Stage',minimum_staff:'1',target_staff:'2',is_active:'on'},
   {workplace_id:item,is_active:'off',sort_order:'5'},'upt_update_workplace_catalog'],
  ['createCatalogItem',{workplace_id:workplace,name:'Radio',quantity:'2',category:'Equipment'},
   {workplace_id:item,quantity:'4',category:'Spare'},'upt_create_workplace_catalog_item'],
  ['updateCatalogItem',{item_id:item,name:'Radio',quantity:'2',is_active:'on'},
   {item_id:workplace,quantity:'4',is_active:'off'},'upt_update_workplace_catalog_item'],
 ]){
  const selected='lib/actions/workplace-catalog.ts#'+operation
  const corrected=fields({...draft,sort_order:'0'})
  const receipt=operation.startsWith('create')?ok(item):ok(null)
  for(const [key,value] of Object.entries(stale)){
   const submitted=fields({...draft,sort_order:'0'})
   submitted.append(key,value)
   const f=fixture({receipt})
   f.db.from=()=>assert.fail('an ambiguous draft must not enumerate future events')
   const [response,body]=await runNativeCatalog(selected,submitted,f.db)
   assert.equal(response.status,422,operation+' '+key)
   assert.deepEqual(body,{code:'action_failed',error:'De actie kon niet worden uitgevoerd. Probeer opnieuw.'})
   assert.equal(submitted.getAll(key).length,2)
   assert.deepEqual(f.sends,[])
  }
  const fresh=fixture({receipt})
  fresh.db.from=()=>({select:()=>({neq:()=>({gte:()=>Promise.resolve({...ok([]),count:0})})})})
  const [response,body]=await runNativeCatalog(selected,corrected,fresh.db)
  assert.equal(response.status,200)
  assert.equal(body.refresh,true)
  assert.deepEqual(fresh.sends.map(([rpc])=>rpc),[expectedRpc])
 }
})

test('Original event lifecycle rejects a stale editor that supplies multiple event, decision or reason controls',async()=>{
 for(const [operation,keys] of [['closeEvent',['event_id','force','reason']],['archiveEvent',['event_id','force','reason']],['restoreEvent',['event_id','reason']]]){
  for(const key of keys){
   const draft=fields({force:'on',reason:'End of rehearsal'})
   draft.append(key,key==='event_id'?id(71):key==='force'?'off':'Previous note')
   const desk=fixture(),before=[...draft]
   globalThis[slot]=desk
   try{await assert.rejects(actions[operation](draft),/Controleer je invoer/)}
   finally{delete globalThis[slot]}
   assert.deepEqual([...draft],before)
   assert.deepEqual(desk.sends,[],operation+' '+key)
   assert.deepEqual(desk.effects,[])
  }
 }
 for(const operation of ['archiveEvent','deleteEvent']){
  const selected='lib/actions/uptilldawn.ts#'+operation
  const draft=fields({});draft.append('event_id',id(71))
  const desk=fixture()
  const [unconfirmed,body]=await runNativeCatalog(selected,draft,desk.db)
  assert.equal(unconfirmed.status,422)
  assert.equal(body.code,'action_failed')
  assert.deepEqual(desk.sends,[])
  const [ok,result]=await runNativeCatalog(selected,{},desk.db)
  assert.equal(ok.status,200)
  assert.equal(result.refresh,true)
  assert.deepEqual(desk.sends,[['upt_archive_event',{p_event:event}]])
 }
})

test('native checklist creation supports SDK reads without optional cancellation methods and blank optional descriptions',async()=>{
 const workplace=id(72),checklist=id(73)
 for(const context of ['success','not found','incomplete','unavailable']){
  const desk=fixture({receipt:ok(checklist)})
  const rpc=desk.db.rpc
  desk.db.rpc=(name,args)=>name==='upt_current_profile'?Promise.resolve(ok([{approved:true,role:'responsible_lead'}])):
   name==='upt_current_effective_role'?Promise.resolve(ok('responsible_lead')):rpc(name,args)
  let reads=0
  desk.db.from=name=>{
   assert.equal(name,'workplaces')
   return {select:()=>({eq:()=>({async maybeSingle(){
    reads++
    if(context==='incomplete')return {data:{id:workplace,event_id:event}}
    if(context==='unavailable')throw Error('Local directory temporarily unavailable')
    return ok(context==='not found'?null:{id:workplace,event_id:event})
   }})})}
  }
  const [response,body]=await runNativeCatalog('lib/actions/uptilldawn.ts#createOperationalChecklist',{
   kind:'opening',workplace_id:workplace,title:'Check wristbands',
  },desk.db)
  assert.equal(reads,1)
  assert.equal(response.status,{success:200,'not found':422,incomplete:503,unavailable:503}[context])
  assert.equal(Boolean(body.refresh),context==='success')
  assert.deepEqual(desk.sends,context==='success'?[['upt_create_operational_checklist',{
   p_event:event,p_workplace:workplace,p_kind:'opening',p_title:'Check wristbands',p_description:'',
  }]]:[])
 }
})
