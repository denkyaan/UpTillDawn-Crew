import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const context='globalThis.catalogLifecycleFixture'
const source=new URL('../lib/actions/workplace-catalog.ts',import.meta.url).href
const stubs={
 '@/lib/supabase/crew-server':'export const createClient=async()=>'+context+'.db',
 '@/lib/save-success':'export const revalidatePath=async path=>'+context+'.effects.push(path);export const markSaveSuccess=async key=>'+context+'.effects.push(key)',
 'next/navigation':'export const redirect=path=>{throw Error("REDIRECT:"+path)}',
}
const hook=registerHooks({resolve(id,s,next){
 if(s.parentURL===source&&Object.hasOwn(stubs,id))return {url:'data:text/javascript,'+encodeURIComponent(stubs[id]),shortCircuit:true}
 if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,s)
 return next(id,s)
}})
const actions=await import(source).finally(()=>hook.deregister())

const id=n=>'d7900000-0000-4000-8000-'+String(n).padStart(12,'0')
const [actor,workplace,item,current,next,event]=[1,2,3,4,5,6].map(id)
const ok=data=>({data,error:null})
const failed=code=>({data:null,error:{code}})
const scope=(...ids)=>({data:ids.map(id=>({id})),count:ids.length,error:null})
const effects=['/inventory','/portals/administration/modules/inventory','/workplaces','/events']
function fixture({writes=ok(workplace),future=scope(current,next),sync=ok({workplaces:2,items:3})}={}){
 const changes=[],synced=[],queries=[],effects=[]
 const db={
  auth:{getUser:async()=>ok({user:{id:actor}})},
  rpc(name,args){
   if(name==='upt_is_approved'||name==='upt_is_admin')return Promise.resolve(ok(true))
   const isSync=name==='upt_sync_workplace_catalog_to_event'
   if(isSync)synced.push(args.p_event)
   else changes.push([name,args])
   const q={
    retry(enable){assert.equal(enable,false);return q},
    async abortSignal(signal){
     assert.equal(signal.aborted,false)
     const value=isSync?sync:writes
     return typeof value==='function'?value(args):value
    },
   }
   return q
  },
  from(name){
   assert.equal(name,'events')
   const record=[]
   queries.push(record)
   const q={
    select(...args){record.push(['select',...args]);return q},
    neq(...args){record.push(['neq',...args]);return q},
    gte(...args){record.push(['gte',...args]);return q},
    retry(flag){assert.equal(flag,false);return q},
    async abortSignal(signal){assert.equal(signal.aborted,false);return future},
   }
   return q
  },
 }
 return {db,changes,synced,queries,effects}
}
async function run(desk,name,values,error){
 const form=new FormData()
 for(const [key,value] of Object.entries(values))if(value!==undefined)form.set(key,value)
 const previous=[...form]
 globalThis.catalogLifecycleFixture=desk
 try{
  if(error)await assert.rejects(actions[name](form),error)
  else await actions[name](form)
  assert.deepEqual([...form],previous)
 }finally{delete globalThis.catalogLifecycleFixture}
}

test('Original catalog creates reusable workplace capacity and stock defaults without an event',async()=>{
 for(const [name,input,submitted] of [
  ['createCatalogWorkplace',{name:'  Stage left  '},{
   p_name:'Stage left',p_description:undefined,p_sort_order:0,p_minimum_staff:0,p_target_staff:0,p_maximum_staff:undefined,
  }],
  ['createCatalogWorkplace',{name:' Bar ',minimum_staff:'2',target_staff:'3',maximum_staff:' 6 ',description:' Stock check ',sort_order:'7'},{
   p_name:'Bar',p_description:'Stock check',p_sort_order:7,p_minimum_staff:2,p_target_staff:3,p_maximum_staff:6,
  }],
  ['createCatalogWorkplace',{name:' Closed desk ',minimum_staff:'0',target_staff:'0',maximum_staff:'0'},{
   p_name:'Closed desk',p_description:undefined,p_sort_order:0,p_minimum_staff:0,p_target_staff:0,p_maximum_staff:0,
  }],
  ['createCatalogItem',{name:' Water ',workplace_id:workplace},{
   p_workplace:workplace,p_name:'Water',p_category:undefined,p_quantity:0,
  }],
  ['createCatalogItem',{name:' Cups ',workplace_id:workplace,category:' Reusable ',quantity:'100000'},{
   p_workplace:workplace,p_name:'Cups',p_category:'Reusable',p_quantity:100000,
  }],
 ]){
  const desk=fixture({writes:ok(item),future:scope()})
  await run(desk,name,input)
  assert.deepEqual(desk.changes,[[name==='createCatalogWorkplace'?'upt_create_workplace_catalog':'upt_create_workplace_catalog_item',submitted]])
  assert.deepEqual(desk.synced,[])
  assert.deepEqual(desk.effects,effects)
  assert.deepEqual(desk.queries[0].slice(0,2),[['select','id',{count:'exact'}],['neq','status','archived']])
  assert.equal(desk.queries[0][2][1],'end_at')
 }
})

test('Original workplace item and capacity limits reject partial configuration before mutating the catalog',async()=>{
 for(const [name,values] of [
  ...[
   {minimum_staff:'3',target_staff:'2'},{target_staff:'4',maximum_staff:'3'},{target_staff:'1',maximum_staff:'0'},
   {maximum_staff:'10001'},{maximum_staff:'1.5'},{minimum_staff:'-1'},{target_staff:'10001'},
  ].map(fields=>['createCatalogWorkplace',{name:'Fixture',...fields}]),
  ...['-1','1.5','100001','not counted'].map(quantity=>['createCatalogItem',{workplace_id:workplace,name:'Fixture',quantity}]),
 ]){
  const desk=fixture()
  await run(desk,name,values,Error)
  assert.deepEqual([desk.changes,desk.queries,desk.synced,desk.effects],[[],[],[],[]])
 }
})

test('Original catalog no-op or unknown receipts never synchronize, and an explicit retry only repeats synchronization',async()=>{
 for(const [name,fields] of [
  ['createCatalogWorkplace',{name:'Stage'}],['updateCatalogWorkplace',{workplace_id:workplace,name:'Stage'}],
  ['updateCatalogItem',{item_id:item,name:'Cups'}],
 ]){
  for(const [write,message] of [[failed('23514'),/Opslaan mislukt/],[failed('PGRST000'),/Controleer de standaardinventaris/]]){
   const f=fixture({writes:write})
   await run(f,name,fields,message)
   assert.equal(f.changes.length,1)
   assert.deepEqual([f.synced,f.queries,f.effects],[[],[],[]])
  }
 }
 for(const [future,sync,want] of [
  [scope(current,next),args=>args.p_event===next?ok({workplaces:2,items:-1}):ok({workplaces:1,items:4}),'catalog_sync_incomplete'],
  [scope(current,current,next),ok({workplaces:2,items:4}),'catalog_sync_incomplete'],
  [scope(current,next),ok({workplaces:2,items:4}),'catalog_synced'],
 ]){
  const desk=fixture({future,sync})
  await run(desk,'syncCatalogToEvent',{catalog_sync_scope:'future'})
  assert.deepEqual(desk.changes,[])
  assert.deepEqual(desk.synced,[current,next])
  assert.deepEqual(desk.effects,[...effects,want])
 }
})

test('Original catalog single-event setup ignores unconfirmed counts and does not roll back the saved workplace',async()=>{
 for(const [write,error] of [
  [ok({workplaces:3,items:0}),undefined],
  [ok({workplaces:3}),/Synchronisatie niet bevestigd/],
  [ok({workplaces:0,items:-1}),/Synchronisatie niet bevestigd/],
  [failed('PGRST000'),/Synchronisatie niet bevestigd/],
  [()=>{throw new Error('Temporary setup lookup outage')},/Synchronisatie niet bevestigd/],
 ]){
  const f=fixture({sync:write})
  await run(f,'syncCatalogToEvent',{event_id:event},error)
  assert.deepEqual(f.synced,[event])
  assert.deepEqual(f.changes,[])
  assert.deepEqual(f.effects,error?[]:effects)
 }
})
