import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {nativeProviderMappingCreate,nativeProviderMappingUpdate} from '../modern/src/api/native-provider-mutations.ts'

const sources=['/route.ts','/[id]/route.ts'].map(p=>new URL('../app/api/administration/provider-mappings'+p,import.meta.url).href)
const hooks=registerHooks({resolve(id,context,next){
 if(sources.includes(decodeURIComponent(context.parentURL??''))){
  if(id==='next/server')return next('next/server.js',context)
  if(id==='@/lib/administration/access')return {url:'data:text/javascript,'+
   encodeURIComponent('export const administrationAccess=async()=>globalThis.mappingFixture;export const sameOrigin=request=>request.headers.get("origin")===new URL(request.url).origin'),shortCircuit:true}
  if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,context)
 }
 return next(id,context)
}})
const [{GET,POST},{PATCH}]=await Promise.all(sources.map(source=>import(source))).finally(()=>hooks.deregister())

const actor='123e4567-e89b-42d3-a456-426614174001',event='123e4567-e89b-42d3-a456-426614174002'
const mapping='123e4567-e89b-42d3-a456-426614174003',another='123e4567-e89b-42d3-a456-426614174004'
const input={provider:'eventpay',externalEventId:'fixture-event',eventId:event}
const created={id:mapping,provider:input.provider,external_event_id:input.externalEventId,event_id:event,enabled:false}
const origin='https://fixture.invalid'
async function attempt(runtime,{method='POST',data=created,eventId=event,error=null,body}={}){
 const changes=[]
 const db={from(name){
  if(name==='events')return {select:()=>({eq:()=>({maybeSingle:async()=>({data:{id:eventId},error:null})})})}
  assert.equal(name,'admin_provider_event_mappings')
  return {
   insert(value){changes.push(value);return {select:()=>({single:async()=>({data,error})})}},
   update(value){changes.push(value);return {eq:()=>({select:()=>({maybeSingle:async()=>({data,error})})})}}
  }
 }}
 globalThis.mappingFixture={ok:true,db,user:{id:actor}}
 const request=new Request(origin+'/api/administration/provider-mappings'+(method==='PATCH'?'/'+mapping:''),{
  method,headers:{Origin:origin,'Content-Type':'application/json'},
  body:body??JSON.stringify(method==='POST'?input:{enabled:true})
 })
 try{
  const response=runtime==='Main'?(method==='POST'?await nativeProviderMappingCreate(db,actor,request):await nativeProviderMappingUpdate(db,mapping,request)):
   (method==='POST'?await POST(request):await PATCH(request,{params:Promise.resolve({id:mapping})}))
  assert.equal(response.headers.get('cache-control'),'private, no-store')
  return {status:response.status,data:await response.json(),changes}
 }finally{delete globalThis.mappingFixture}
}

for(const runtime of ['Next','Main']){
 test(runtime+' only confirms a saved mapping for the expected event, provider and inactive state',async()=>{
  for(const data of [null,{...created,mapping:'unexpected',id:'invalid'},{...created,enabled:true},{...created,event_id:another},
    {...created,provider:'sumup'},{...created,external_event_id:'different-fixture'}]){
   const r=await attempt(runtime,{data})
   assert.equal(r.status,503)
   assert.deepEqual(r.data,{error:'mapping_write_failed'})
   assert.equal(r.changes.length,1)
  }
  assert.deepEqual(await attempt(runtime),{status:201,data:{mapping:created},changes:[{
   created_by:actor,enabled:false,event_id:event,external_event_id:input.externalEventId,provider:input.provider
  }]})
  const wrong=await attempt(runtime,{eventId:another})
  assert.deepEqual(wrong,{status:503,data:{error:'event_lookup_failed'},changes:[]})
 })
 test(runtime+' confirms an activation only for the exact mapping and requested state',async()=>{
  for(const data of [{id:another,enabled:true},{id:mapping,enabled:false},{id:mapping,enabled:'true'},{}]){
   const r=await attempt(runtime,{method:'PATCH',data})
   assert.deepEqual(r,{status:503,data:{error:'mapping_update_failed'},changes:[{enabled:true}]})
  }
  assert.deepEqual(await attempt(runtime,{method:'PATCH',data:{id:mapping,enabled:true}}),{
   status:200,data:{mapping:{id:mapping,enabled:true}},changes:[{enabled:true}]
  })
  const notFound=await attempt(runtime,{method:'PATCH',data:null})
  assert.equal(notFound.status,404)
  assert.deepEqual(notFound.data,{error:'not_found'})
 })
}

test('both runtimes bound streamed mapping payload bytes before accessing data',async()=>{
 for(const runtime of ['Next','Main'])for(const [method,limit] of [['POST',8192],['PATCH',4096]]){
  const tooLarge=JSON.stringify({input:'é'.repeat(limit/2+1)})
  assert.deepEqual(await attempt(runtime,{method,body:tooLarge}),{
   status:413,data:{error:'payload_too_large'},changes:[]
  })
 }
})

test('Next reports unavailable instead of serving unreadable provider mappings',async()=>{
 const good={...created,created_at:'2026-11-22T11:00:00.123456+01:00'}
 for(const rows of [[],[good],[null],[{...good,enabled:'false'}],[{...good,provider:'unknown'}],[{...good,created_at:'2026-02-30T11:00:00Z'}]]){
  let reads=0
  const chain={order:()=>chain,range:async()=>{reads++;return {data:rows,count:rows.length,error:null}}}
  globalThis.mappingFixture={ok:true,db:{from(table){assert.equal(table,'admin_provider_event_mappings');return {select:()=>chain}}}}
  try{
   const response=await GET(new Request('https://crew.example/api/administration/provider-mappings'))
   assert.equal(response.headers.get('cache-control'),'private, no-store')
   assert.equal(reads,1)
   if(rows.length===0||rows[0]===good){
    assert.equal(response.status,200)
    assert.deepEqual(await response.json(),{mappings:rows,canActivate:true})
   }else{
    assert.equal(response.status,503)
    assert.deepEqual(await response.json(),{error:'mapping_read_failed'})
   }
  }finally{delete globalThis.mappingFixture}
 }
})
