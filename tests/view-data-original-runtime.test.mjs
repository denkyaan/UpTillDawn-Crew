import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const source=new URL('../app/api/migration/view-data/route.ts',import.meta.url).href
const slot=Symbol.for('upt.view.data.fixture')
const fixtureAccess='globalThis[Symbol.for("upt.view.data.fixture")]'
const aliases={
 'next/headers':'export const cookies=async()=>({get:key=>'+fixtureAccess+'.cookie(key)})',
 '@/lib/actions/auth':'export const getCurrentUser=async()=>'+fixtureAccess+'.user',
 '@/lib/supabase/crew-server':'export const createClient=()=>{throw Error("No database transport expected")}',
 '@/lib/administration/page-access':'export const administrationPageAccess=()=>'+fixtureAccess+'.scope()',
 '@/lib/administration/external-services-view-data':'export const loadExternalServicesView=(items,signal)=>'+fixtureAccess+'.load(items,signal)',
 '@/lib/administration/documenso':'export const checkSigningConnection=()=>{throw Error("No provider transport expected")}',
 '@/lib/administration/contract-signing-operator-preflight':'export const getArtistSigningDispatchPreflight=()=>{throw Error("No signing action expected")}',
}
const hooks=registerHooks({resolve(id,context,next){
 if(id==='server-only')return {url:'data:text/javascript,export {}',shortCircuit:true}
 if(context.parentURL===source){
  if(Object.hasOwn(aliases,id))return {url:'data:text/javascript,'+encodeURIComponent(aliases[id]),shortCircuit:true}
  if(id==='next/server')return next('next/server.js',context)
  if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,context)
 }
 return next(id,context)
}})
const {POST}=await import(source).finally(()=>hooks.deregister())

const origin='https://uptilldawn-main.uptilldawn.workers.dev'
const person='d4800000-0000-4000-8000-000000000001'
const payload=(id,args=[])=>({id,args})
async function submit(body,{access={ok:true},user={id:person,isOwner:false},last,loadFailure=false}={}){
 const observed=[]
 const previous={APP:process.env.NEXT_PUBLIC_APP_URL,DB:process.env.NEXT_PUBLIC_SUPABASE_URL}
 process.env.NEXT_PUBLIC_APP_URL=origin
 process.env.NEXT_PUBLIC_SUPABASE_URL='https://npbjrtiolqperdgljnhi.supabase.co'
 globalThis[slot]={
  user,
  cookie(key){assert.equal(key,'uptilldawn-last-portal');observed.push('lastPortal');return last===undefined?undefined:{value:last}},
  scope(){observed.push('workspace');return access},
  load(items,signal){
   assert.ok(signal instanceof AbortSignal)
   observed.push(['connection view',items.map(row=>row.id)])
   if(loadFailure)throw Error('Local readiness read interrupted')
   return items.map(({id,state})=>({id,state}))
  },
 }
 try{
  const request=new Request(origin+'/api/migration/view-data',{method:'POST',
   headers:{Origin:origin,'Sec-Fetch-Site':'same-origin','Content-Type':'application/json'},
   body:typeof body==='string'?body:JSON.stringify(body),
  })
  const response=await POST(request)
  assert.equal(response.headers.get('cache-control'),'private, no-store')
  return {status:response.status,body:await response.json(),observed}
 }finally{
  delete globalThis[slot]
  if(previous.APP===undefined)delete process.env.NEXT_PUBLIC_APP_URL
  else process.env.NEXT_PUBLIC_APP_URL=previous.APP
  if(previous.DB===undefined)delete process.env.NEXT_PUBLIC_SUPABASE_URL
  else process.env.NEXT_PUBLIC_SUPABASE_URL=previous.DB
 }
}

test('Original portal preferences preserve only the selected real workspace, without loading Administration',async()=>{
 for(const [last,expected] of [
  ['events','events'],['promotion','promotion'],['administration','administration'],['removed-workspace',null],['',null],[undefined,null],
 ]){
  assert.deepEqual(await submit(payload('portal-preference'),{last,access:{ok:false,status:503}}),{
   status:200,body:{value:{lastPortal:expected}},observed:['lastPortal'],
  })
 }
})

test('Original Administration and event sales settings display exactly the applicable external services',async()=>{
 for(const [workspace,access,ids] of [
  ['contracts',{ok:true},['documenso']],
  ['banking',{ok:true},['banking','sumup','eventpay']],
  ['ticketing',{ok:true},['weeztix','eventix']],
  ['unknown',{ok:true},[]],
  [undefined,{ok:true},[]],
  ['sales',{ok:false,status:403},['sumup','eventpay']],
 ]){
  const result=await submit(payload('external-services',workspace===undefined?[]:[workspace]),{access})
  assert.equal(result.status,200)
  assert.deepEqual(result.observed,['workspace'])
  assert.deepEqual(result.body.value.map(service=>service.id),ids)
  if(workspace==='sales')assert.equal(result.body.value.find(service=>service.id==='eventpay').state,'provider_required')
 }
 for(const [filters,expected] of [
  [[{id:'documenso'},{id:'documenso'},{id:'eventpay'},{id:'retired'},{label:'Empty'},null],['documenso','eventpay']],
  [undefined,[]],
 ]){
  const result=await submit(payload('external-services-view',filters===undefined?[]:[filters]))
  assert.equal(result.status,200)
  assert.deepEqual(result.body.value.map(service=>service.id),expected)
  assert.deepEqual(result.observed,['workspace',['connection view',expected]])
 }
})

test('Original view data distinguishes bad form selections from unknown or temporarily unavailable settings',async()=>{
 for(const [body,options,status,observed] of [
  ['{',{},400,[]],
  [null,{},400,[]],
  [{id:'portal-preference',args:{}},{},400,[]],
  [payload('portal-preference'),{user:null},401,[]],
  [payload('external-services',['sales']),{access:{ok:false,status:503}},503,['workspace']],
  [payload('external-services',['banking']),{access:{ok:false,status:403}},403,['workspace']],
  [payload('external-services-view',[[{id:'documenso'}]]),{access:{ok:false,status:403}},403,['workspace']],
  [payload('external-services-view',[[{id:'eventpay'}]]),{loadFailure:true},503,['workspace',['connection view',['eventpay']]]],
  [payload('artist-signing-preflight',[{bookingId:person}]),{},400,['workspace']],
  [payload('removed-view'),{},404,['workspace']],
 ]){
  assert.deepEqual(await submit(body,options),{status,body:{error:'view_data_unavailable'},observed})
 }
})
