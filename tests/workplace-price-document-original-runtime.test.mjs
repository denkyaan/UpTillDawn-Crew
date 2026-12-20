import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {priceListDocumentTitle} from '../lib/crew/price-list-document-title.ts'

const env='globalThis.workspacePriceDocFixture'
const stubs={
 '@/lib/supabase/crew-server':'export const createClient=async()=>'+env+'.db',
 '@/lib/save-success':'export const revalidatePath=async p=>'+env+'.refresh.push(p);export const markSaveSuccess=async()=>{}',
 '@/lib/actions/auth':'export const getCurrentUser=async()=>{throw Error("unexpected auth read")}',
 '@/lib/geoapify':'export const geocodeGeoapify=async()=>{throw Error("fixture is local only")};export const drivingRouteGeoapify=geocodeGeoapify',
 'next/navigation':'export const redirect=()=>{throw Error("unexpected portal change")}',
 'server-only':'export {}',
}
const hook=registerHooks({resolve(id,context,next){
 if(stubs[id])return {url:'data:text/javascript,'+encodeURIComponent(stubs[id]),shortCircuit:true}
 if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,context)
 return next(id,context)
}})
const api=await import('../lib/actions/uptilldawn.ts').finally(()=>hook.deregister())
const owner='10000000-0000-4000-8000-000000000001'
const event='10000000-0000-4000-8000-000000000002'
const workplace='10000000-0000-4000-8000-000000000003'
const doc='10000000-0000-4000-8000-000000000004'
const word='Water 2 €'
const name='x'.repeat(187)+'🌙'+ 'x'.repeat(11)
const ok=data=>({data,error:null})
const form=(fields={})=>{
 const input=new FormData()
 for(const [key,value] of Object.entries({event_id:event,workplace_id:workplace,workplace_name:name,price_list_text:word,content:word,title:'Inventaris',document:new File([word],'fixture.txt',{type:'text/plain'}),...fields}))
  if(value!==null)input.set(key,value)
 return input
}
function setup(t,{mode='ok',post=event,role='admin',lookup}={}){
 const writes=[],uploads=[],reads=[],refresh=[]
 globalThis.workspacePriceDocFixture={refresh,db:{
  auth:{getUser:async()=>ok({user:{id:owner}})},
  rpc:(rpc,args)=>{
   if(rpc==='upt_is_approved'||rpc==='upt_is_admin')return ok(true)
   if(rpc==='upt_current_profile')return ok([{approved:true,account_blocked:false,role}])
   if(rpc==='upt_current_effective_role')return ok(role)
   assert.equal(rpc,'upt_create_event_document')
   writes.push(args)
   return {retry(enabled){assert.equal(enabled,false);return this},abortSignal(signal){assert.equal(signal.aborted,false);return Promise.resolve(ok(mode==='ok'?doc:null))}}
  },
  from(table){
   let active
   const q={
    select:()=>q,eq:(column,value)=>{reads.push([table,column,value]);return q},is:()=>q,
    retry:enabled=>{assert.equal(enabled,false);return q},abortSignal:signal=>{active=signal;return q},single:async()=>lookup?lookup(active):ok({event_id:post,is_active:true}),
    async maybeSingle(){
     assert.equal(table,'event_documents')
     const a=writes[0]
     return ok(mode==='read'?{id:doc,event_id:event,workplace_id:workplace,uploaded_by:owner,
      storage_path:a.p_storage_path,kind:a.p_kind,audience:a.p_audience,title:a.p_title,file_name:a.p_file_name,
      file_size_bytes:a.p_file_size_bytes,is_active:true,description:a.p_description||null,
      mime_type:a.p_mime_type,offline_critical:a.p_offline_critical===true}:null)
    },
   }
   return q
  },
  storage:{from(bucket){
   assert.equal(bucket,'work-media')
   return {async upload(path,body,opts){
    uploads.push([path,await body.text(),opts])
    return ok({path,fullPath:'work-media/'+path,id:doc})
   },remove(){assert.fail('uncertain writes cannot remove anything')}}
  }},
 }}
 t.after(()=>delete globalThis.workspacePriceDocFixture)
 return {writes,uploads,reads,refresh}
}
test('a maximum-length workplace can save a typed or uploaded price list without splitting Unicode',async t=>{
 assert.equal(name.length,200)
 for(const action of [api.createPriceListTextEntry,api.createPriceListDocument]){
  const f=setup(t,{mode:action===api.createPriceListTextEntry?'ok':'read'})
  await action(form())
  assert.equal(f.uploads.length,1)
  assert.equal(f.writes.length,1)
  assert.equal(f.uploads[0][1],word)
  const saved=f.writes[0]
  assert.equal(saved.p_title,priceListDocumentTitle(name))
  assert.equal(saved.p_description.length>0,true)
  assert.equal(saved.p_event,event)
  assert.equal(saved.p_workplace,workplace)
  assert.equal(saved.p_storage_path,f.uploads[0][0])
  assert.equal(saved.p_file_size_bytes,Buffer.byteLength(word))
  assert.equal(saved.p_offline_critical,true)
  assert.equal(saved.p_title.length<=200,true)
  assert.equal(saved.p_title.isWellFormed(),true)
  assert.ok(f.refresh.includes('/sales'))
 }
})
test('original inventory and price lists neither upload to another event nor replay uncertain storage',async t=>{
 for(const action of [api.createInventoryTextEntry,api.createPriceListTextEntry]){
  let f=setup(t,{post:doc})
  await assert.rejects(action(form()),/Werkplek niet gevonden/)
  assert.deepEqual(f.uploads,[])
  assert.deepEqual(f.writes,[])
  f=setup(t,{mode:'uncertain'})
  await assert.rejects(action(form()),{name:'EventDocumentUnconfirmed'})
  assert.equal(f.uploads.length,1)
  assert.equal(f.writes.length,1)
  assert.deepEqual(f.refresh,[])
  assert.ok(f.reads.some(r=>r[0]==='event_documents'&&r[1]==='storage_path'&&r[2]===f.uploads[0][0]))
 }
 const f=setup(t,{role:'responsible_lead'})
 await assert.rejects(api.createEventDocument(form({workplace_id:null})),/toegewezen werkplek/)
 assert.deepEqual(f.uploads,[])
})

test('a confirmed inventory note refreshes only the relevant screens and preserves exact euro text',async t=>{
 const f=setup(t)
 await api.createInventoryTextEntry(form())
 const [write]=f.writes
 assert.equal(f.writes.length,1)
 assert.equal(write.p_event,event)
 assert.equal(write.p_workplace,workplace)
 assert.equal(write.p_storage_path,f.uploads[0][0])
 assert.equal(f.uploads[0][1],word)
 assert.deepEqual(f.refresh,['/inventory','/workplaces'])
})

test('an unfinished Original workplace lookup never uploads or registers after the deadline',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 for(const action of [api.createInventoryTextEntry,api.createPriceListTextEntry]){
  let release,observed
  const started=new Promise(resolve=>{observed=resolve})
  const f=setup(t,{lookup:signal=>new Promise(resolve=>{release=resolve;observed(signal)})})
  const submission=assert.rejects(action(form()),/Werkplek niet gevonden/)
  const signal=await started
  t.mock.timers.tick(3499)
  assert.equal(signal.aborted,false)
  t.mock.timers.tick(1)
  await submission
  assert.equal(signal.aborted,true)
  release(ok({event_id:event,is_active:true}))
  await Promise.resolve()
  assert.deepEqual(f.uploads,[])
  assert.deepEqual(f.writes,[])
  assert.deepEqual(f.refresh,[])
 }
})

test('original workplace text documents preserve multilingual filenames and meaningful blank-name fallbacks',async t=>{
 for(const [action,field,label,filename] of [
  [api.createInventoryTextEntry,'title','Re\u0301serve boissons','Réserve-boissons.txt'],
  [api.createInventoryTextEntry,'title','🌙','inventaris.txt'],
  [api.createPriceListTextEntry,'workplace_name','Straße Süd','Straße-Süd-prijzen.txt'],
  [api.createPriceListTextEntry,'workplace_name','---','prijslijst-prijzen.txt'],
 ]){
  const f=setup(t)
  await action(form({[field]:label}))
  assert.equal(f.writes[0].p_file_name,filename)
  assert.equal(f.uploads[0][1],word)
  assert.equal(f.writes[0].p_storage_path,f.uploads[0][0])
 }
})

test('multilingual document previews respect the database character limit without cutting emoji',async t=>{
 const prefix='é'.repeat(1999)+'🚚'
 const text=prefix+' Café à 12 €'
 for(const operation of [api.createInventoryTextEntry,api.createPriceListTextEntry,api.createEventDocument]){
  const f=setup(t)
  await operation(form({content:text,price_list_text:text,description:text,kind:'technical',audience:'employee'}))
  assert.equal(f.writes[0].p_description,prefix)
  assert.equal(f.writes[0].p_description.isWellFormed(),true)
  if(operation!==api.createEventDocument){
   assert.equal(f.uploads[0][1],text)
   assert.equal(f.writes[0].p_file_size_bytes,Buffer.byteLength(text))
  }
 }
})
