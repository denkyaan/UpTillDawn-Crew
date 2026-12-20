import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {syncFutureWorkplaceCatalog} from '../lib/events/workplace-catalog-sync.ts'

const source=new URL('../lib/actions/workplace-catalog.ts',import.meta.url).href
const bridge='globalThis.__fakeWorkplaceSync'
const hook=registerHooks({resolve(id,ctx,next){
 if(ctx.parentURL===source){
  if(id==='@/lib/supabase/crew-server')return {url:'data:text/javascript,export const createClient=async()=>'+bridge+'.db',shortCircuit:true}
  if(id==='@/lib/save-success')return {url:'data:text/javascript,export const revalidatePath=async path=>'+bridge+'.paths.push(path);export const markSaveSuccess=async key=>'+bridge+'.notices.push(key)',shortCircuit:true}
  if(id==='next/navigation')return {url:'data:text/javascript,export const redirect=path=>{throw Error(path)}',shortCircuit:true}
  if(id.startsWith('@/lib/events/'))return next(new URL('../events/'+id.split('/').at(-1)+'.ts',source).href,ctx)
 }
 return next(id,ctx)
}})
const actions=await import(source).finally(()=>hook.deregister())

const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0')
const event=id(1), other=id(2)
const complete={data:[{id:event},{id:other}],error:null,count:2}
const ok={data:{workplaces:1,items:0},error:null}
const blank=()=>new FormData()
const retry=()=>{const f=blank();f.set('catalog_sync_scope','future');return f}
const catalog=()=>{const f=blank();f.set('name','Fixture workplace');return f}

test('complete, empty and invalid scoped listings are distinct; valid duplicate IDs are synchronized only once',async()=>{
 const calls=[],sync=async id=>{calls.push(id);return ok}
 assert.equal(await syncFutureWorkplaceCatalog(async()=>({...complete,data:[] ,count:0}),sync),'complete')
 assert.equal(await syncFutureWorkplaceCatalog(async()=>({data:null,error:{message:'unavailable'}}),sync),'incomplete')
 assert.deepEqual(calls,[])
 assert.equal(await syncFutureWorkplaceCatalog(async()=>({...complete,data:[{id:event},{id:event},{id:other}],count:3}),sync),'incomplete')
 assert.deepEqual(calls,[event,other])
 assert.equal(await syncFutureWorkplaceCatalog(async()=>({...complete,data:[{id:event},{id:'invalid'}]}),sync),'incomplete')
 assert.deepEqual(calls,[event,other,event])
 assert.equal(await syncFutureWorkplaceCatalog(async()=>({...complete,data:[{id:other}]}),sync),'incomplete')
 assert.deepEqual(calls,[event,other,event,other])
})
test('a repeated event ID cannot certify completion for all future events',async()=>{
 const seen=[]
 const result=await syncFutureWorkplaceCatalog(async()=>({data:[{id:event},{id:event}],count:2,error:null}),async id=>{seen.push(id);return ok})
 assert.equal(result,'incomplete')
 assert.deepEqual(seen,[event])
})
test('legacy single-event setup cancels a lost response and never replays automatically',async t=>{
 const {tryEventWorkplaceSetup}=await import('../lib/events/workplace-setup.ts')
 t.mock.timers.enable({apis:['setTimeout']})
 const retries=[]
 let signal,writes=0,finish
 const pending=Object.assign(new Promise(resolve=>{finish=resolve}),{
  retry(enabled){retries.push(enabled);return this},
  abortSignal(active){signal=active;return this},
 })
 const result=tryEventWorkplaceSetup(()=>{writes++;return pending})
 await Promise.resolve()
 assert.deepEqual(retries,[false])
 assert.ok(signal instanceof AbortSignal)
 t.mock.timers.tick(5000)
 assert.equal(await result,false)
 assert.equal(signal.aborted,true)
 finish(ok)
 assert.equal(writes,1)
})
test('an unconfirmed event count or sync receipt cannot report fully synchronized',async()=>{
 const good={data:{workplaces:0,items:0},error:null}
 assert.equal(await syncFutureWorkplaceCatalog(async()=>({data:[],error:null}),async()=>good),'incomplete')
 for(const data of [null,{},[],{workplaces:0},{workplaces:0,items:-1},{workplaces:'0',items:0}]){
  const calls=[]
  const result=await syncFutureWorkplaceCatalog(async()=>complete,async id=>{
   calls.push(id)
   return id===event?{error:null,data}:good
  })
  assert.equal(result,'incomplete')
  assert.deepEqual(calls,[event,other])
 }
 assert.equal(await syncFutureWorkplaceCatalog(async()=>complete,async()=>good),'complete')
})
test('follow-up stays bounded when a scoped event stalls; independent confirmed events are not replayed',async()=>{
 const calls=[],signals=[]
 const result=await syncFutureWorkplaceCatalog(async()=>complete,(id,signal)=>{
  calls.push(id);signals.push(signal)
  return id===event?new Promise(()=>{}):Promise.resolve(ok)
 },50)
 assert.equal(result,'incomplete')
 assert.deepEqual(calls,[event,other])
 assert.equal(signals[0].aborted,true)
})
test('closing a future-workplace sync stops active requests without starting the remaining events',async()=>{
 const parent=new AbortController(),started=[]
 const upcoming={data:[1,2,3,4,5].map(n=>({id:id(n)})),error:null,count:5}
 const result=syncFutureWorkplaceCatalog(async()=>upcoming,(key,signal)=>{
  started.push([key,signal]);return new Promise(()=>{})
 },undefined,parent.signal)
 await new Promise(setImmediate)
 assert.equal(started.length,3)
 parent.abort()
 assert.equal(await result,'incomplete')
 assert.ok(started.every(([,signal])=>signal.aborted))
 assert.deepEqual(started.map(([key])=>key),[id(1),id(2),id(3)])
})
function fixture(t,state){
 const calls=[],paths=[],notices=[]
 const response=value=>({retry(enabled){assert.equal(enabled,false);return this},abortSignal:async(signal)=>{assert.ok(signal instanceof AbortSignal);return value}})
 globalThis.__fakeWorkplaceSync={paths,notices,db:{
  auth:{getUser:async()=>({data:{user:{id:id(3)}}})},
  rpc:(name,args)=>{
   calls.push([name,args])
   if(name==='upt_is_approved')return Promise.resolve({data:true,error:null})
   if(name==='upt_is_admin')return Promise.resolve({data:state.admin!==false,error:null})
   if(name==='upt_sync_workplace_catalog_to_event')return response(state.eventError&&args.p_event===event?{error:{message:'fixture unavailable'}}:state.eventReceiptMissing&&args.p_event===event?{data:null,error:null}:ok)
   const data=Object.hasOwn(state,'receipt')?state.receipt:id(4)
   return response(state.primaryError?{data:null,error:{code:'P0001',message:'fixture refused'}}:{data,error:null})
  },
  from:()=>({select:(cols,options)=>{
   assert.equal(cols,'id');assert.deepEqual(options,{count:'exact'})
   return {neq:(name,value)=>{
    assert.deepEqual([name,value],['status','archived'])
    return {gte:(name,cutoff)=>{
     assert.equal(name,'end_at');assert.ok(Number.isFinite(Date.parse(cutoff)))
     return response(state.listError?{data:null,error:{message:'fixture unavailable'}}:complete)
    }}
   }}
  }})
 }}
 t.after(()=>delete globalThis.__fakeWorkplaceSync)
 return {calls,paths,notices}
}
for(const state of [{listError:true},{eventError:true},{eventReceiptMissing:true}]){
 test('original catalog save reports incomplete sync without replaying the durable write: '+Object.keys(state)[0],async t=>{
  const f=fixture(t,state)
  await actions.createCatalogWorkplace(catalog())
  assert.deepEqual(f.notices,['catalog_sync_incomplete'])
  assert.ok(f.paths.includes('/events'))
  assert.equal(f.calls.filter(([name])=>name==='upt_create_workplace_catalog').length,1)
  assert.equal(f.calls.filter(([name])=>name==='upt_sync_workplace_catalog_to_event').length,state.listError?0:2)
  state.listError=false;state.eventError=false;state.eventReceiptMissing=false
  f.calls.length=0;f.notices.length=0
  await actions.syncCatalogToEvent(retry())
  assert.deepEqual(f.notices,['catalog_synced'])
  assert.deepEqual(f.calls.filter(([name])=>name.startsWith('upt_sync')),[
   ['upt_sync_workplace_catalog_to_event',{p_event:event}],['upt_sync_workplace_catalog_to_event',{p_event:other}]
  ])
  assert.equal(f.calls.some(([name])=>name==='upt_create_workplace_catalog'),false)
 })
}
test('a refused catalog write or unauthorized retry does not execute event sync',async t=>{
 const state={primaryError:true}
 const f=fixture(t,state)
 await assert.rejects(actions.createCatalogWorkplace(catalog()),/Opslaan mislukt/)
 state.admin=false
 await assert.rejects(actions.syncCatalogToEvent(retry()),/Geen toegang/)
 assert.equal(f.calls.some(([name])=>name==='upt_sync_workplace_catalog_to_event'),false)
 assert.deepEqual(f.notices,[])
})

for(const [method,rpc] of [
 ['createCatalogWorkplace','upt_create_workplace_catalog'],
 ['createCatalogItem','upt_create_workplace_catalog_item'],
]){
 test(method+' does not list or sync events and does not refresh after an unconfirmed write',async t=>{
  const f=fixture(t,{receipt:null})
  const form=catalog();form.set('workplace_id',id(5));form.set('quantity','3')
  await assert.rejects(actions[method](form),/Controleer de standaardinventaris/)
  assert.deepEqual(f.calls.map(([name])=>name),['upt_is_approved','upt_is_admin',rpc])
  assert.deepEqual(f.notices,[])
  assert.deepEqual(f.paths,[])
 })
}
test('catalog create with lost response is bounded and never retries',async()=>{
 const {confirmWorkplaceCatalogCreation}=await import('../lib/events/workplace-catalog-creation-receipt.ts')
 let captured,calls=0
 await assert.rejects(confirmWorkplaceCatalogCreation(signal=>{
  calls++;captured=signal;return new Promise(()=>{})
 },{budget:10}),/standaardinventaris/)
 assert.equal(calls,1)
 assert.equal(captured.aborted,true)
})

test('original catalog item sync only follows a confirmed saved item, never a definitive refusal',async t=>{
 const form=catalog()
 form.set('workplace_id',id(5))
 form.set('quantity','3')
 form.set('category','Fixture stock')
 const rejected=fixture(t,{primaryError:true})
 await assert.rejects(actions.createCatalogItem(form),/Opslaan mislukt/)
 assert.deepEqual(rejected.calls.map(([name])=>name),['upt_is_approved','upt_is_admin','upt_create_workplace_catalog_item'])
 assert.deepEqual(rejected.notices,[])
 assert.deepEqual(rejected.paths,[])
 const confirmed=fixture(t,{receipt:id(6)})
 await actions.createCatalogItem(form)
 assert.deepEqual(confirmed.calls.map(([name])=>name),[
  'upt_is_approved','upt_is_admin','upt_create_workplace_catalog_item',
  'upt_sync_workplace_catalog_to_event','upt_sync_workplace_catalog_to_event',
 ])
 const [,payload]=confirmed.calls[2]
 assert.equal(payload.p_quantity,3)
 assert.equal(payload.p_workplace,id(5))
 assert.equal(payload.p_category,'Fixture stock')
 assert.deepEqual(confirmed.notices,[])
 assert.ok(confirmed.paths.includes('/portals/administration/modules/inventory'))
})

test('future catalog synchronization never processes the same canonical event twice in one partial listing',async()=>{
 const mixed='abcd0000-0000-4000-8000-000000000022'
 for(const [data,count,status] of [
  [[{id:mixed.toUpperCase()},{id:mixed},{id:other}],3,'incomplete'],
  [[{id:mixed},{id:mixed.toUpperCase()},{id:other}],3,'incomplete'],
  [[{id:mixed.toUpperCase()},{id:other}],2,'complete'],
 ]){
  const seen=[]
  const result=await syncFutureWorkplaceCatalog(async()=>({data,count,error:null}),async id=>{seen.push(id);return ok})
  assert.equal(result,status)
  assert.deepEqual(seen,[mixed,other])
 }
})

test('Original catalog retry does not execute competing future and selected-event controls',async t=>{
 const f=fixture(t,{})
 const conflict=retry();conflict.append('catalog_sync_scope','event');conflict.set('event_id',event)
 const duplicate=blank();duplicate.append('event_id',event);duplicate.append('event_id',other)
 const portal=blank();portal.set('event_id',event);portal.set('workplace_setup','retry')
 portal.append('event_workspace','administration');portal.append('event_workspace','crew')
 for(const draft of [conflict,duplicate,portal]){
  await assert.rejects(actions.syncCatalogToEvent(draft),/Controleer je invoer/)
  assert.equal(f.calls.some(([name])=>name.startsWith('upt_sync')),false)
  assert.deepEqual(f.paths,[])
  assert.deepEqual(f.notices,[])
 }
 const corrected=blank()
 corrected.set('event_id',event);corrected.set('workplace_setup','retry');corrected.set('event_workspace','administration')
 await assert.rejects(actions.syncCatalogToEvent(corrected),/\/portals\/administration\/modules\/events\?view=management&event=/)
 assert.deepEqual(f.calls.filter(([name])=>name.startsWith('upt_sync')),[
  ['upt_sync_workplace_catalog_to_event',{p_event:event}],
 ])
 assert.ok(f.paths.includes('/events'))
})

test('Original catalog preserves a stale editor draft instead of saving the first of repeated stock and capacity inputs',async t=>{
 const testInput=values=>{
  const form=blank()
  for(const [key,value] of Object.entries(values))form.set(key,value)
  return form
 }
 for(const [method,rpc,inputs,stale,expected,receipt] of [
  ['createCatalogWorkplace','upt_create_workplace_catalog',
   {name:'  Stage right  ',minimum_staff:'1',target_staff:'2',maximum_staff:'3',sort_order:'5'},
   {name:'Old platform',target_staff:'1',maximum_staff:'2'},
   {p_name:'Stage right',p_description:undefined,p_sort_order:5,p_minimum_staff:1,p_target_staff:2,p_maximum_staff:3},id(91)],
  ['updateCatalogWorkplace','upt_update_workplace_catalog',
   {workplace_id:id(90),name:'Stockroom',minimum_staff:'1',target_staff:'1',maximum_staff:'',is_active:'on'},
   {workplace_id:id(91),is_active:'off',name:'Old room'},
   {p_workplace:id(90),p_name:'Stockroom',p_description:undefined,p_sort_order:0,p_minimum_staff:1,p_target_staff:1,p_maximum_staff:undefined,p_is_active:true},null],
  ['createCatalogItem','upt_create_workplace_catalog_item',
   {workplace_id:id(90),name:' Spare radio ',category:' Equipment ',quantity:'4'},
   {workplace_id:id(91),quantity:'0',category:'Previous group'},
   {p_workplace:id(90),p_name:'Spare radio',p_category:'Equipment',p_quantity:4},id(91)],
  ['updateCatalogItem','upt_update_workplace_catalog_item',
   {item_id:id(91),name:'Cable',category:'',quantity:'0',is_active:'on'},
   {item_id:id(90),quantity:'25',is_active:'off'},
   {p_item:id(91),p_name:'Cable',p_category:undefined,p_quantity:0,p_is_active:true},null],
 ]){
  for(const [key,value] of Object.entries(stale)){
   const desk=fixture(t,{receipt})
   const draft=testInput(inputs)
   draft.append(key,value)
   const original=[...draft]
   await assert.rejects(actions[method](draft),/Controleer je invoer/)
   assert.deepEqual([...draft],original)
   assert.ok(desk.calls.every(([name])=>name==='upt_is_approved'||name==='upt_is_admin'),method+' '+key)
   assert.deepEqual(desk.paths,[])
   assert.deepEqual(desk.notices,[])
  }
  const corrected=fixture(t,{receipt})
  await actions[method](testInput(inputs))
  assert.deepEqual(corrected.calls.slice(2),[
   [rpc,expected],['upt_sync_workplace_catalog_to_event',{p_event:event}],['upt_sync_workplace_catalog_to_event',{p_event:other}],
  ])
  assert.equal(corrected.paths.length,4)
  assert.deepEqual(corrected.notices,[])
 }
})

test('Original catalog cannot silently deactivate a workplace or stock item on a stale active checkbox value',async t=>{
 for(const [operation,identity,rpc] of [
  ['updateCatalogWorkplace','workplace_id','upt_update_workplace_catalog'],
  ['updateCatalogItem','item_id','upt_update_workplace_catalog_item'],
 ]){
  const desk=fixture(t,{receipt:null})
  const draft=catalog();draft.set(identity,id(99))
  for(const unknown of ['off','false','true','0','1','',new File(['label'],'active.txt',{type:'text/plain'})]){
   draft.set('is_active',unknown)
   await assert.rejects(actions[operation](draft),/Controleer je invoer/)
   assert.deepEqual(draft.get('is_active'),unknown)
  }
  assert.ok(desk.calls.every(([name])=>name==='upt_is_approved'||name==='upt_is_admin'))
  assert.deepEqual(desk.paths,[])
  assert.deepEqual(desk.notices,[])
  draft.delete('is_active')
  await actions[operation](draft)
  assert.equal(desk.calls.filter(([name])=>name===rpc).length,1)
  assert.equal(desk.calls.find(([name])=>name===rpc)[1].p_is_active,false)
 }
})
