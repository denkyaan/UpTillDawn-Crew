import test from 'node:test'
import assert from 'node:assert/strict'
import {parseWorkplaceUpdate} from '../src/shared/workplace-update-form.ts'
import {insertWorkplace,saveWorkplace,workplaceMaintenanceCopy} from '../../lib/crew/workplace-maintenance.ts'

const id='71000000-0000-4000-8000-000000000001',event='71000000-0000-4000-8000-000000000002'
const start='2026-12-19T20:00:00+01:00',end='2026-12-20T05:30:00+01:00'
const form=fields=>{
 const fd=new FormData()
 for(const [key,value] of Object.entries({workplace_id:id,name:' Zaal ',default_shift_start:start,default_shift_end:end,...fields}))fd.set(key,value)
 return fd
}
test('workplace form distinguishes no maximum from literal zero and allows explicit activation',()=>{
 assert.deepEqual(parseWorkplaceUpdate(form({description:' ',is_active:'on'})),{id,values:{name:'Zaal',description:null,
  sort_order:0,default_shift_start:start,default_shift_end:end,minimum_staff:0,target_staff:0,maximum_staff:null,is_active:true}})
 const inactive=parseWorkplaceUpdate(form({maximum_staff:'0',sort_order:'8',description:' Instructions '}))
 assert.equal(inactive.values.is_active,false)
 assert.equal(inactive.values.maximum_staff,0)
 assert.equal(inactive.values.description,'Instructions')
})
for(const [fields,code] of [
 [{name:' '},'invalid'],[{workplace_id:'unknown'},'invalid'],[{target_staff:'1.2'},'invalid'],[{maximum_staff:'10001'},'invalid'],
 [{default_shift_start:'tomorrow'},'invalid'],[{default_shift_end:start},'dates'],[{minimum_staff:'3',target_staff:'2'},'capacity'],
 [{target_staff:'3',maximum_staff:'2'},'capacity'],
]){
 test('workplace validation: '+JSON.stringify(fields),()=>assert.deepEqual(parseWorkplaceUpdate(form(fields)),{code:'workplace_edit_'+code}))
}
test('no write on corrupt, missing, rejected or interrupted workplace lookup',async()=>{
 for(const lookup of [null,{data:null,error:null},{data:{event_id:12},error:null},
  {data:{event_id:'wrong'},error:null},{data:{event_id:event},error:{code:'PGRST000'}},new Error('lost')]){
  assert.deepEqual(await saveWorkplace(id,signal=>{
   assert.ok(signal instanceof AbortSignal)
   if(lookup instanceof Error)throw lookup
   return Promise.resolve(lookup)
  },()=>assert.fail('write started after uncertain lookup')),{code:'workplace_edit_rejected'})
 }
 const cancelled=AbortSignal.abort()
 assert.deepEqual(await saveWorkplace(id,()=>assert.fail('read after cancellation'),()=>assert.fail('write after cancellation'),cancelled),
  {code:'workplace_edit_rejected'})
})
test('only authoritative rejection can open retry after a workplace write',async()=>{
 const lookup=async()=>({data:{event_id:event},error:null})
 for(const [receipt,expect] of [
  [{data:{id},error:null},{saved:true}],
  [{data:null,error:{code:'23514',message:'do not disclose'}},{code:'workplace_edit_rejected'}],
  [{data:null,error:{code:'PGRST000'}},null],[{data:[],error:null},null],[{data:{id:event},error:null},null],[null,null],
 ]){
  let writes=0
  const operation=saveWorkplace(id,lookup,async(row,scope,signal)=>{
   writes++
   assert.equal(row,id);assert.equal(scope,event);assert.ok(signal instanceof AbortSignal)
   return receipt
  },new AbortController().signal)
  if(expect)assert.deepEqual(await operation,expect)
  else await assert.rejects(operation,{cause:'platform_operation_unknown'})
  assert.equal(writes,1)
 }
})
test('workplace maintenance exposes distinct actions and errors in four languages',()=>{
 const copies=['nl','fr','en','de'].map(workplaceMaintenanceCopy)
 for(const key of ['title','help','failed','saved','unknown','refresh'])assert.equal(new Set(copies.map(c=>c[key])).size,4,key)
 for(const key of ['workplace_edit_invalid','workplace_edit_dates','workplace_edit_capacity','workplace_edit_rejected'])
  assert.equal(new Set(copies.map(c=>c.errors[key])).size,4,key)
})

test('new workplace order requires a valid read; explicit zero skips lookup',async()=>{
 for(const [order,data,expected] of [[null,null,0],[null,{sort_order:9998},10000],[null,{sort_order:7},17],[0,undefined,0]]){
  let reads=0,writes=0
  const result=await insertWorkplace(order,async()=>{reads++;return {data,error:null}},
   async(id,order,signal)=>{writes++;assert.match(id,/^[a-f0-9-]{36}$/);assert.equal(order,expected);
    assert.ok(signal instanceof AbortSignal);return {data:{id},error:null}})
  assert.deepEqual(result,{saved:true})
  assert.equal(reads,order===null?1:0)
  assert.equal(writes,1)
 }
 for(const data of [undefined,{},[],{sort_order:null},{sort_order:'7'},{sort_order:-20}]){
  assert.deepEqual(await insertWorkplace(null,async()=>({data,error:null}),()=>assert.fail('write with unconfirmed order')),
   {code:'workplace_edit_rejected'})
 }
})
