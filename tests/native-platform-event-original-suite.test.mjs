import test from 'node:test'
import assert from 'node:assert/strict'
import {PostgrestClient} from '@supabase/postgrest-js'
import {encode,decode} from '../lib/migration/wire.ts'
import {MAIN_ORIGIN} from '../modern/src/api/runtime-scope.ts'
import {megaOperationsResponse} from '../modern/src/api/native-mega-operations-actions.ts'

const key=n=>'d9000000-0000-4000-8000-'+String(n).padStart(12,'0')
const [actor,event,workplace,item]=[1,2,3,4].map(key)
const qrCode='1234567890abcdef1234'
const ok=data=>({data,error:null})
function fixture(opts={}){
 const changes=[],reads=[]
 const rest=new PostgrestClient('http://127.0.0.1:18499/rest/v1',{retry:false,fetch:async(url,request)=>{
  const uri=new URL(url)
  assert.equal(uri.hostname,'127.0.0.1')
  const table=uri.pathname.split('/').at(-1)
  const filters=Object.fromEntries(uri.searchParams)
  if(request.method==='GET'){
   assert.equal(table,'workplaces')
   reads.push([table,filters])
   if(opts.readError)return Response.json({message:'Temporary workplace lookup outage'},{status:503})
   const row=Object.hasOwn(opts,'workplace')?opts.workplace:{id:workplace,event_id:event}
   return Response.json(row?[row]:[])
  }
  assert.ok(['events','knowledge_articles','staff_pay_rates'].includes(table))
  const values=JSON.parse(request.body)
  changes.push({table,verb:request.method,values,filters})
  if(opts.writeCode)return Response.json({code:opts.writeCode,message:'Fixture operation unavailable'},{status:409})
  if(opts.missingReceipt)return Response.json([])
  return Response.json([{id:table==='events'?event:values.id}])
 }})
 return {changes,reads,db:{
  auth:{getUser:async()=>ok({user:{id:actor}})},
  rpc(name,data){
   if(name==='upt_current_session_context')return Promise.resolve(ok([{id:actor,approved:true,account_blocked:false,is_owner:false,role:'admin',effective_role:'admin'}]))
   if(name==='upt_is_admin')return typeof opts.adminRead==='function'?opts.adminRead():Promise.resolve(opts.adminRead??ok(true))
   assert.ok(['upt_create_qr_resource','upt_update_inventory_asset_form'].includes(name))
   changes.push({rpc:name,values:data})
   const reply=Promise.resolve(Object.hasOwn(opts,'rpc')?opts.rpc:ok(name==='upt_create_qr_resource'?qrCode:null))
   return Object.assign(reply,{retry(enabled){assert.equal(enabled,false);return reply},abortSignal(signal){assert.ok(signal instanceof AbortSignal);return reply}})
  },
  from:rest.from.bind(rest),
 }}
}
async function submit(desk,name,fields){
 const id='lib/actions/'+(name==='updateEvent'?'uptilldawn':'platform')+'.ts#'+name
 const form=new FormData()
 for(const [key,value] of Object.entries(fields))if(value!==undefined)for(const item of Array.isArray(value)?value:[value])form.append(key,item)
 const wire=new FormData()
 wire.set('_id',id)
 wire.set('_args',JSON.stringify(encode([form],wire)))
 const response=await megaOperationsResponse(new Request(MAIN_ORIGIN+'/api/migration/actions',{method:'POST',
  headers:{origin:MAIN_ORIGIN,'sec-fetch-site':'same-origin','accept-language':'en'},body:wire}),desk.db,id)
 const json=await response.json()
 return {status:response.status,json,value:json.value?decode(json.value,new FormData()):undefined}
}
const scheduled={event_id:event,name:' Fixture night ',start_at:'2027-05-01T22:00:00+02:00',end_at:'2027-05-02T03:30:00+02:00',radius:'100'}
test('native platform event edit updates only the selected event and distinguishes correction from uncertainty',async()=>{
 for(const [patch,options,status,result,expectedWrites] of [
  [{},{},200,{saved:true},1],
  [{venue:' Hall ',address:' Fictieve weg ',latitude:'50.85',longitude:'4.35',registration_deadline:'2027-05-01T20:00:00+02:00',max_joiners:'6'},{},200,{saved:true},1],
  [{latitude:'50.85'},{},200,{code:'event_edit_invalid'},0],
  [{end_at:scheduled.start_at},{},200,{code:'event_edit_dates'},0],
  [{registration_deadline:scheduled.end_at},{},200,{code:'event_edit_deadline'},0],
  [{},{writeCode:'23514'},200,{code:'event_edit_rejected'},1],
  [{},{missingReceipt:true},409,undefined,1],
 ]){
  const desk=fixture(options)
  const {status:actual,value,json}=await submit(desk,'updateEvent',{...scheduled,...patch})
  assert.equal(actual,status)
  assert.deepEqual(value,result)
  assert.equal(json.refresh===true,Boolean(result?.saved))
  assert.equal(desk.changes.length,expectedWrites)
  if(expectedWrites){
   const [change]=desk.changes
   assert.deepEqual([change.table,change.verb,change.filters],['events','PATCH',{id:'eq.'+event,select:'id'}])
   assert.deepEqual(change.values,{
    name:'Fixture night',venue:patch.venue?'Hall':'',address:patch.address?'Fictieve weg':'',
    latitude:patch.latitude?50.85:null,longitude:patch.longitude?4.35:null,
    start_at:scheduled.start_at,end_at:scheduled.end_at,start_date:scheduled.start_at,end_date:scheduled.end_at,
    registration_deadline:patch.registration_deadline??scheduled.start_at,max_joiners:patch.max_joiners?6:null,checkin_radius_m:100,
   })
  }
  if(status===409)assert.equal(json.code,'event_configuration_unconfirmed')
 }
})

test('native knowledge article preserves optional event scope and publishes only a confirmed workplace association',async()=>{
 const article={title:' Stage instructions ',body:' Contact the shift lead ',category:' Opening ',offline_critical:'on'}
 for(const [scope,opts,status,expectedEvent] of [
  [{},{},200,null],
  [{workplace_id:workplace},{},200,event],
  [{event_id:event,workplace_id:workplace},{},200,event],
  [{event_id:event,workplace_id:workplace},{workplace:{id:workplace,event_id:item}},422,null],
  [{workplace_id:workplace},{readError:true},422,null],
  [{},{missingReceipt:true},409,null],
 ]){
  const desk=fixture(opts)
  const result=await submit(desk,'createKnowledgeArticle',{...article,...scope})
  assert.equal(result.status,status)
  assert.equal(desk.reads.length,+Boolean(scope.workplace_id))
  assert.equal(desk.changes.length,status===422?0:1)
  if(desk.changes.length){
   const [change]=desk.changes
   assert.deepEqual([change.table,change.verb],['knowledge_articles','POST'])
   assert.deepEqual(change.values,{id:change.values.id,event_id:expectedEvent,workplace_id:scope.workplace_id??null,
    category:'Opening',title:'Stage instructions',body:'Contact the shift lead',offline_critical:true,is_published:true,created_by:actor})
  }
  assert.equal(result.json.refresh===true,status===200)
 }
})

test('native event QR creates one scoped internal reference only after its workplace and receipt are confirmed',async()=>{
 for(const [opts,status,code,write] of [
  [{},200,undefined,true],[{workplace:null},422,'qr_registration_rejected',false],
  [{readError:true},422,'qr_registration_read',false],[{rpc:ok(null)},409,'qr_registration_unknown',true],
 ]){
  const desk=fixture(opts)
  const result=await submit(desk,'createQrResource',{workplace_id:workplace,resource_type:'inventory',title:' Bar stock ',route:'/inventory'})
  assert.deepEqual([result.status,result.json.code],[status,code])
  assert.deepEqual(desk.reads,[['workplaces',{select:'id,event_id',id:'eq.'+workplace}]])
  assert.deepEqual(desk.changes,write?[{rpc:'upt_create_qr_resource',values:{
   p_event:event,p_workplace:workplace,p_resource_type:'inventory',p_resource_id:null,p_title:'Bar stock',p_route:'/inventory',
  }}]:[])
  assert.equal(result.json.refresh===true,status===200)
 }
})

test('native asset maintenance keeps the explicit Brussels clock occurrence and does not infer a void save',async()=>{
 for(const [options,status] of [[{},200],[{rpc:ok(undefined)},409],[{rpc:{data:null,error:{code:'23514'}}},422]]){
  const desk=fixture(options)
  const result=await submit(desk,'updateAssetMetadata',{item_id:item,asset_code:' STG-01 ',maintenance_due_at:'2027-10-31T02:30',
   maintenance_occurrence:'later',reorder_threshold:'4',unit_cost:'12,30',asset_notes:'Fixture check'})
  assert.equal(result.status,status)
  assert.equal(result.json.refresh===true,status===200)
  assert.deepEqual(desk.changes,[{rpc:'upt_update_inventory_asset_form',values:{
   p_item:item,p_asset_code:'STG-01',p_barcode:undefined,p_serial_number:undefined,p_location_label:undefined,
   p_maintenance_due_at:'2027-10-31T01:30:00.000Z',p_reorder_threshold:4,p_unit_cost_cents:1230,p_notes:'Fixture check',
  }}])
 }
})

test('Original native payroll configuration saves exact cents, cost basis points and effective date without moving money',async()=>{
 const person=key(10)
 for(const [input,expected] of [
  [{hourly_rate:'20,56',employer_multiplier:'1,125',effective_from:'2028-02-29',notes:' Weekend rate '},[2056,11250,'2028-02-29','Weekend rate']],
  [{hourly_rate:' 25.75 ',effective_from:'2030-01-01'},[2575,10000,'2030-01-01',null]],
  [{hourly_rate:'0',employer_multiplier:'1',effective_from:'2030-01-01',notes:'  '},[0,10000,'2030-01-01',null]],
  [{hourly_rate:'100000',employer_multiplier:'5.0000',effective_from:'2030-01-01',notes:'n'.repeat(1002)},[10000000,50000,'2030-01-01','n'.repeat(1000)]],
  [{hourly_rate:',5',employer_multiplier:'1.0001',effective_from:'2030-01-01'},[50,10001,'2030-01-01',null]],
 ]){
  const desk=fixture()
  const result=await submit(desk,'savePayRate',{user_id:person,...input})
  assert.deepEqual([result.status,result.value,result.json.refresh],[200,{saved:true},true])
  assert.equal(desk.changes.length,1)
  const [{table,verb,values}]=desk.changes
  assert.deepEqual([table,verb],['staff_pay_rates','POST'])
  assert.match(values.id,/^[a-f0-9-]{36}$/)
  assert.deepEqual([values.user_id,values.hourly_rate_cents,values.employer_cost_multiplier_bps,values.effective_from,values.notes,values.currency,values.created_by],
   [person,...expected,'EUR',actor])
  assert.deepEqual(desk.reads,[])
 }
})

test('Original native payroll configuration validates ordinary amount, effective date and duplicate fields before insert',async()=>{
 const base={user_id:key(10),hourly_rate:'20,56',employer_multiplier:'1,25',effective_from:'2030-03-01'}
 for(const invalid of [
  {user_id:'person not selected'},{user_id:undefined},{user_id:[key(10),key(10)]},
  {hourly_rate:''},{hourly_rate:'12.001'},{hourly_rate:'1e2'},{hourly_rate:'100000.01'},
  {hourly_rate:['20','21']},{employer_multiplier:'0.9999'},{employer_multiplier:'5.0001'},
  {employer_multiplier:'1.11111'},{effective_from:'2030-02-29'},{effective_from:'1/3/2030'},
  {effective_from:'0000-03-01'},{effective_from:['2030-03-01','2030-03-02']},
 ]){
  const desk=fixture()
  const result=await submit(desk,'savePayRate',{...base,...invalid})
  assert.deepEqual([result.status,result.json.code,result.json.refresh],[422,'action_failed',undefined])
  assert.deepEqual(desk.changes,[])
 }
})

test('Original native payroll rate keeps explicit failure and uncertain storage distinct without resubmitting automatically',async()=>{
 const input={user_id:key(10),hourly_rate:'20,56',effective_from:'2030-03-01'}
 for(const [options,want,code,calls] of [
  [{writeCode:'23514'},422,'platform_operation_rejected',1],
  [{writeCode:'PGRST000'},409,'platform_operation_unknown',1],
  [{missingReceipt:true},409,'platform_operation_unknown',1],
  [{adminRead:ok(false)},422,'action_failed',0],
  [{adminRead:{data:null,error:{code:'PGRST000'}}},422,'action_failed',0],
  [{adminRead:()=>Promise.reject(Error('Fixture workplace directory disconnected'))},503,'action_unavailable',0],
 ]){
  const desk=fixture(options)
  const result=await submit(desk,'savePayRate',input)
  assert.deepEqual([result.status,result.json.code,result.json.refresh],[want,code,undefined])
  assert.equal(desk.changes.length,calls)
 }
})
