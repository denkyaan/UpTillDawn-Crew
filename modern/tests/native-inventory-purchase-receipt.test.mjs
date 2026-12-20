import test from 'node:test'
import assert from 'node:assert/strict'
import {encode} from '../../lib/migration/wire.ts'
import {confirmInventoryPurchase} from '../../lib/administration/inventory-purchase-receipt.ts'
import {finalAdminDetailsResponse} from '../src/api/native-final-admin-details.ts'
import {platformOperationCopy} from '../../lib/administration/platform-operation-receipts.ts'

const key=n=>'71000000-0000-4000-8000-'+String(n).padStart(12,'0')
const [actor,request,line,item]=[1,2,3,4].map(key)
const action='components/administration/inventory-receipts.tsx#receive'
const origin='https://fixture.invalid'
const args={p_request:request,p_line:line,p_item:item,p_quantity:2}
function form(locale='nl',input={}){
 const fields=new FormData()
 for(const [name,value] of Object.entries({request,line,item,quantity:'2',...input})){
  if(Array.isArray(value))for(const item of value)fields.append(name,item)
  else fields.set(name,value)
 }
 const body=new FormData()
 body.set('_id',action)
 body.set('_args',JSON.stringify(encode([fields],body)))
 return new Request(origin+'/api/migration/actions',{method:'POST',
  headers:{origin,'Sec-Fetch-Site':'same-origin','Accept-Language':locale},body})
}
function database(outcome,admin=true){
 const calls=[]
 const db={
  auth:{getUser:async()=>({data:{user:{id:actor}},error:null})},
  rpc(name,input){
   if(name==='upt_current_session_context')return Promise.resolve({data:[{
    id:actor,approved:true,account_blocked:false,is_owner:false,role:admin?'admin':'staff',
    effective_role:admin?'admin':'staff'
   }],error:null})
   if(name==='upt_is_admin')return Promise.resolve({data:admin,error:null})
   assert.equal(name,'upt_receive_invoice_inventory')
   calls.push(['receive',input])
   return {retry(enabled){calls.push(['retry',enabled]);return {abortSignal:async signal=>{
    assert.equal(signal.aborted,false)
    calls.push(['sent'])
    if(outcome instanceof Error)throw outcome
    return outcome
   }}}}
  }
 }
 return {db,calls}
}
const once=[['receive',args],['retry',false],['sent']]
test('valid inventory intake confirms the write or the identical earlier receipt, exactly once',async()=>{
 for(const data of [true,false]){
  const f=database({data,error:null})
  const result=await finalAdminDetailsResponse(form(),f.db,action)
  assert.equal(result.status,200)
  assert.deepEqual(await result.json(),{value:['undefined'],refresh:true})
  assert.deepEqual(f.calls,once)
 }
})

test('inventory intake never reports an incomplete or lost response as a confirmed receipt',async()=>{
 for(const locale of ['nl','fr','en','de']){
  for(const outcome of [{data:null,error:null},{data:'true',error:null},{data:[false],error:null},
   {data:true,error:{code:'PGRST000'}},{data:true},new Error('Synthetic interrupted connection')]){
   const f=database(outcome)
   const result=await finalAdminDetailsResponse(form(locale),f.db,action)
   assert.equal(result.status,409)
   assert.deepEqual(await result.json(),{code:'platform_operation_unknown',error:platformOperationCopy(locale).unknown})
   assert.deepEqual(f.calls,once)
  }
 }
})

test('denied or invalid inventory receipts do not reach the stock operation; confirmed refusal is not refreshed',async()=>{
 for(const [admin,input] of [[false,{}],[true,{quantity:'2.5'}],[true,{quantity:'2.0'}],[true,{quantity:'1e2'}],
  [true,{quantity:'0x10'}],[true,{quantity:'0'}],[true,{quantity:'100001'}],[true,{quantity:['2','99']}],
  [true,{quantity:new File(['2'],'quantity.txt')}],[true,{item:[item,line]}],[true,{request:'missing'}]]){
  const f=database({data:true,error:null},admin)
  const result=await finalAdminDetailsResponse(form('en',input),f.db,action)
  assert.equal(result.status,422)
  assert.deepEqual(f.calls,[])
 }
 for(const code of ['23505','P0001','42501']){
  const f=database({data:null,error:{code}})
  const result=await finalAdminDetailsResponse(form(),f.db,action)
  assert.equal(result.status,422)
  assert.deepEqual(f.calls,once)
 }
})

test('an inventory intake that does not respond gets aborted without replay',async()=>{
 let requests=0,signal
 await assert.rejects(confirmInventoryPurchase(()=>({retry(retry){
  assert.equal(retry,false)
  return {abortSignal(attempt){
   requests++
   signal=attempt
   return new Promise(resolve=>setTimeout(()=>resolve({data:true,error:null}),25))
  }}
 }}),5),{cause:'platform_operation_unknown'})
 assert.equal(requests,1)
 assert.equal(signal.aborted,true)
})
