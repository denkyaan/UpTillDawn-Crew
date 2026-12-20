import test from 'node:test'
import assert from 'node:assert/strict'
import {encode} from '../lib/migration/wire.ts'
import {finalAdminDetailsResponse} from '../modern/src/api/native-final-admin-details.ts'

const key=n=>'d6700000-0000-4000-8000-'+String(n).padStart(12,'0')
const [actor,requestId,line,item]=[1,2,3,4].map(key)
const origin='https://office.fixture.invalid'
const action='components/administration/inventory-receipts.tsx#receive'
const ok=data=>({data,error:null})
const failed=code=>({data:null,error:{code}})
const fields={request:requestId,line,item,quantity:' 12 '}
const expected={p_request:requestId,p_line:line,p_item:item,p_quantity:12}

function fixture(reply){
 const calls=[]
 const person={id:actor,approved:true,account_blocked:false,is_owner:false,role:'admin',effective_role:'admin'}
 return {calls,db:{
  auth:{getUser:async()=>ok({user:{id:actor}})},
  rpc(name,args){
   calls.push([name,args])
   if(name==='upt_current_session_context')return Promise.resolve(ok([person]))
   if(name==='upt_is_admin')return Promise.resolve(ok(true))
   assert.equal(name,'upt_receive_invoice_inventory')
   return {retry(flag){
    assert.equal(flag,false)
    return {abortSignal:async signal=>{
     assert.equal(signal.aborted,false)
     return typeof reply==='function'?reply(signal):reply
    }}
   }}
  },
 }}
}

async function submit(desk,values=fields,{language='en',signal}={}){
 const form=new FormData(),body=new FormData()
 for(const [name,value] of Object.entries(values))for(const item of Array.isArray(value)?value:[value])form.append(name,item)
 body.set('_id',action)
 body.set('_args',JSON.stringify(encode([form],body)))
 const result=await finalAdminDetailsResponse(new Request(origin+'/api/migration/actions',{
  method:'POST',headers:{Origin:origin,'Sec-Fetch-Site':'same-origin','Accept-Language':language},body,signal,
 }),desk.db,action)
 assert.equal(result.headers.get('cache-control'),'private, no-store')
 return [result.status,await result.json()]
}
const writes=desk=>desk.calls.filter(([name])=>name==='upt_receive_invoice_inventory')

test('Original native Administration confirms invoice receipt only for a newly received or exactly existing inventory movement',async()=>{
 for(const [quantity,reply] of [[' 12 ',ok(true)],[' 12 ',ok(false)],['1',ok(true)],['100000',ok(true)]]){
  const desk=fixture(reply)
  const [status,data]=await submit(desk,{...fields,quantity})
  assert.equal(status,200)
  assert.equal(data.refresh,true)
  assert.deepEqual(writes(desk),[['upt_receive_invoice_inventory',{...expected,p_quantity:Number(quantity)}]])
 }
})

test('Original native invoice receipt rejects incomplete stock quantities without contacting the ledger',async()=>{
 for(const changed of [
  {item:''},{line:'unknown line'},{request:''},{request:[requestId,requestId]},
  {quantity:'0'},{quantity:'100001'},{quantity:'1,5'},{quantity:'1.0'},
  {quantity:['12','13']},{quantity:' '},{quantity:'-2'},{quantity:'1e2'},
 ]){
  const desk=fixture(ok(true))
  const [status,packet]=await submit(desk,{...fields,...changed})
  assert.deepEqual([status,packet.code,packet.refresh],[422,'action_failed',undefined])
  assert.deepEqual(writes(desk),[])
 }
})

test('Original invoice receipts remain visible on a closed or ambiguous stock write without repeating it',async()=>{
 for(const [reply,want] of [
  [failed('23514'),422],[failed('22023'),422],[failed('PGRST000'),409],
  [ok(null),409],[ok({received:true}),409],[undefined,409],
  [()=>{throw new Error('Temporary fixture disconnect')},409],
 ]){
  const desk=fixture(reply)
  const [status,packet]=await submit(desk,fields,{language:'nl'})
  assert.equal(status,want)
  assert.notEqual(packet.refresh,true)
  assert.equal(packet.code,want===409?'platform_operation_unknown':'platform_operation_rejected')
  assert.deepEqual(writes(desk),[['upt_receive_invoice_inventory',expected]])
 }
})
