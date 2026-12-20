import {test} from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {inventoryBatchRowRequest} from '../lib/administration/inventory-batch-outcome.ts'

const id=n=>`11111111-1111-4111-8111-${String(n).padStart(12,'0')}`
const actionUrl=new URL('../lib/actions/admin-inventory-batch.ts',import.meta.url)
const lib=new URL('../lib/',import.meta.url)
const bridge=source=>({url:'data:text/javascript,'+encodeURIComponent(source),shortCircuit:true})
const hooks=registerHooks({resolve(id,context,next){
 if(context.parentURL!==actionUrl.href)return next(id,context)
 if(id==='next/cache')return bridge('export const revalidatePath=path=>globalThis.__stock.refreshPath(path)')
 if(id==='@/lib/administration/access')return bridge('export const administrationAccess=async()=>globalThis.__stock.access')
 if(id.startsWith('@/lib/'))return next(new URL(id.slice(6)+'.ts',lib).href,context)
 return next(id,context)
}})
const {receiveAdminInventoryBatch:action}=await import(actionUrl.href).finally(()=>hooks.deregister())

test('Next inventory action inspects the exact prior batch instead of booking again',async t=>{
 const [request,document,actor,line,item]=[1,2,3,4,5].map(id)
 const row={line,item,quantity:7}
 const fields=(check=false)=>{
  const fd=new FormData()
  for(const [key,value]of Object.entries({request,document,rows:JSON.stringify([row]),...check?{intent:'check'}:{confirm:'yes'}}))fd.set(key,value)
  return fd
 }
 const actorState={id:actor,realIsAdmin:true,isOwner:false}
 let dbWrites=0,receipts=[],transportLost=true
 const db={
  async rpc(name,args){
   assert.equal(name,'upt_admin_receive_inventory_batch')
   assert.deepEqual(args,{p_request:request,p_document:document,p_rows:[row]})
   dbWrites++
   receipts=[{request_id:inventoryBatchRowRequest(request,line,item),line_id:line,item_id:item,quantity:7,received_by:actor}]
   if(transportLost){transportLost=false;throw Error('response lost')}
   return {data:1,error:null}
  },
  from(table){
   const lines=table==='admin_financial_lines'
   assert.equal(table,lines?'admin_financial_lines':'admin_inventory_receipts')
   const query={select(){return query},eq(key,value){assert.deepEqual([key,value],lines?['document_id',document]:['received_by',actor]);return query},
    in(key,value){assert.deepEqual([key,value],lines?['id',[line]]:['request_id',receipts.map(r=>r.request_id)]);return query},
    then(done){return done({data:lines?[{id:line,document_id:document}]:receipts,error:null})}}
   return query
  }
 }
 globalThis.__stock={access:{ok:true,user:actorState,db},refresh:0,failRefresh:false,
  refreshPath(path){
   assert.equal(path,'/portals/administration/modules/inventory')
   this.refresh++
   if(this.failRefresh)throw Error('cache refresh unavailable in fixture')
  },
 }
 try{
  const lost=await action({},fields())
  assert.deepEqual(lost,{ok:false,count:0,code:'unknown'})
  assert.deepEqual(await action(lost,fields(true)),{ok:true,count:1,code:null})
  assert.equal(dbWrites,1)
  assert.equal(globalThis.__stock.refresh,0)
  actorState.realIsAdmin=false
  assert.deepEqual(await action(lost,fields(true)),{ok:false,count:0,code:'denied'})
  assert.equal(dbWrites,1)
  actorState.realIsAdmin=true
  globalThis.__stock.failRefresh=true
  assert.deepEqual(await action({},fields()),{ok:true,count:1,code:null})
  assert.equal(dbWrites,2)
  assert.equal(globalThis.__stock.refresh,1)
  globalThis.__stock.failRefresh=false
  assert.deepEqual(await action({},fields()),{ok:true,count:1,code:null})
  assert.equal(dbWrites,3)
  assert.equal(globalThis.__stock.refresh,2)
  const [untrusted,unconfirmed]=[fields(),fields()]
  untrusted.set('rows','{')
  unconfirmed.delete('confirm')
  for(const form of [untrusted,unconfirmed])assert.deepEqual(await action({},form),{ok:false,count:0,code:'invalid'})
  for(const name of ['request','document','rows','confirm','intent']){
   const ambiguous=fields()
   ambiguous.append(name,ambiguous.get(name)??'check')
   if(name==='intent')ambiguous.append(name,'unexpected')
   assert.deepEqual(await action({},ambiguous),{ok:false,count:0,code:'invalid'},name)
  }
  const caseVariant=fields()
  const alias='abcdef12-0000-4000-8000-000000000001'
  caseVariant.set('rows',JSON.stringify([{...row,line:alias},{...row,line:alias.toUpperCase()}]))
  assert.deepEqual(await action({},caseVariant),{ok:false,count:0,code:'invalid'})
  assert.equal(dbWrites,3)

  t.mock.timers.enable({apis:['setTimeout']})
  let signal,release,attempts=0
  db.rpc=(name,args)=>{
   assert.equal(name,'upt_admin_receive_inventory_batch')
   assert.equal(args.p_request,request)
   attempts++
   const q={retry(enabled){assert.equal(enabled,false);return q},abortSignal(next){signal=next;return q},
    then(resolve,reject){return new Promise(done=>{release=done}).then(resolve,reject)}}
   return q
  }
  const outstanding=action({},fields())
  await new Promise(setImmediate)
  assert.ok(signal instanceof AbortSignal)
  t.mock.timers.tick(6000)
  assert.deepEqual(await outstanding,{ok:false,count:0,code:'unknown'})
  assert.equal(signal.aborted,true)
  release({data:1,error:null})
  await new Promise(setImmediate)
  assert.equal(attempts,1)
  assert.equal(globalThis.__stock.refresh,2)
 }finally{delete globalThis.__stock}
})

test('Original Administration stock batches validate each selected invoice line and never conflate checking with booking',async()=>{
 const [request,document,actor,line,item,otherLine,otherItem]=[61,62,63,64,65,66,67].map(id)
 const rows=[{line,item,quantity:1},{line:otherLine,item:otherItem,quantity:100000}]
 const expected=[...rows].reverse().map(({line,item,quantity})=>({
  request_id:inventoryBatchRowRequest(request,line,item),line_id:line,item_id:item,quantity,received_by:actor,
 }))
 const invoiceLines=rows.map(({line})=>({id:line,document_id:document}))
 const ok=data=>({data,error:null})
 const retained=[]
 let proof,selected,write,refresh=0
 const db={
  async rpc(name,args){
   assert.equal(name,'upt_admin_receive_inventory_batch')
   assert.deepEqual(args,{p_request:request,p_document:document,p_rows:rows})
   retained.push(['write'])
   return write
  },
  from(table){
   assert.ok(['admin_financial_lines','admin_inventory_receipts'].includes(table))
   const invoice=table==='admin_financial_lines'
   const q={
    select(){return q},
    eq(field,value){assert.deepEqual([field,value],invoice?['document_id',document]:['received_by',actor]);return q},
    in(field,value){
     assert.deepEqual([field,value],invoice?['id',rows.map(row=>row.line)]:['request_id',expected.map(row=>row.request_id).reverse()])
     return q
    },
    retry(flag){assert.equal(flag,false);return q},
    abortSignal(signal){assert.equal(signal.aborted,false);return q},
    then(resolve,reject){
     retained.push([table])
     return Promise.resolve(invoice?selected:proof).then(resolve,reject)
    },
   }
   return q
  },
 }
 const form=(change={})=>{
  const result=new FormData()
  for(const [key,value] of Object.entries({request,document,rows:JSON.stringify(rows),confirm:'yes',...change}))if(value!==undefined)result.set(key,value)
  return result
 }
 const result=(code,count=0)=>({ok:code===null,count,code})
 globalThis.__stock={access:{ok:true,user:{id:actor,realIsAdmin:true,isOwner:false},db},refreshPath(path){
  assert.equal(path,'/portals/administration/modules/inventory');refresh++
 }}
 try{
  for(const patch of [
   {intent:'post'},{confirm:'0'},{document:'not selected'},{request:''},{rows:'[]'},{rows:'{}'},
   {rows:JSON.stringify(Array.from({length:51},(_,index)=>({...rows[0],line:id(200+index)})))},
   ...[null,[],{...rows[0],line:null},{...rows[0],item:'missing item'},
    {...rows[0],quantity:'2'},{...rows[0],quantity:0},{...rows[0],quantity:1.75},{...rows[0],quantity:100001},
   ].map(row=>({rows:JSON.stringify([row])})),
   {rows:JSON.stringify([rows[0],{...rows[1],line:rows[0].line}])},
  ]){
   assert.deepEqual(await action({},form(patch)),result('invalid'))
   assert.deepEqual(retained,[])
  }

  for(const [reply,want] of [
   [ok(2),result(null,2)],[ok(1),result('unknown')],[ok('2'),result('unknown')],
   [{data:null,error:{code:'23514'}},result('rejected')],[{data:null,error:{code:'PGRST000'}},result('unknown')],
  ]){
   write=reply
   retained.length=0
   assert.deepEqual(await action({},form()),want)
   assert.deepEqual(retained,[['write']])
  }
  assert.equal(refresh,1)

  for(const [invoice,receipts,want] of [
   [ok(invoiceLines),ok(expected),result(null,2)],
   [ok(invoiceLines),ok([]),result('not_found')],
   [ok(invoiceLines),ok(expected.slice(0,1)),result('unknown')],
   [ok(invoiceLines),ok([...expected,{...expected[0]}]),result('unknown')],
   [ok(invoiceLines),ok([{...expected[0],item_id:item},expected[1]]),result('unknown')],
   [ok([invoiceLines[0],{...invoiceLines[1],document_id:otherLine}]),ok(expected),result('unknown')],
   [ok([invoiceLines[0],invoiceLines[0]]),ok(expected),result('unknown')],
   [ok(null),ok(expected),result('unknown')],
   [ok(invoiceLines),ok('pending'),result('unknown')],
   [{data:null,error:{code:'PGRST000'}},ok(expected),result('unknown')],
  ]){
   selected=invoice
   proof=receipts
   retained.length=0
   assert.deepEqual(await action({},form({intent:'check',confirm:undefined})),want)
   assert.deepEqual(retained,[['admin_financial_lines'],['admin_inventory_receipts']])
  }
  assert.equal(refresh,1)
 }finally{delete globalThis.__stock}
})

test('Original stock batch treats incomplete success envelopes as unknown, including an apparently empty check',async()=>{
 const [request,document,actor,line,item]=[71,72,73,74,75].map(id)
 const rows=[{line,item,quantity:4}]
 const invoiceLines=[{id:line,document_id:document}]
 const receiptRows=[{request_id:inventoryBatchRowRequest(request,line,item),line_id:line,item_id:item,quantity:4,received_by:actor}]
 const form=(intent)=>{
  const fd=new FormData()
  for(const [key,value] of Object.entries({request,document,rows:JSON.stringify(rows),...intent==='check'?{intent}:{confirm:'yes'}}))
   fd.set(key,value)
  return fd
 }
 for(const row of [
  {name:'post count without error acknowledgement',intent:'post',write:{data:1},code:'unknown'},
  {name:'post count with explicit error null',intent:'post',write:{data:1,error:null},code:null},
  {name:'post contradictory empty error',intent:'post',write:{data:1,error:false},code:'unknown'},
  {name:'post known inventory conflict',intent:'post',write:{data:1,error:{code:'23505'}},code:'rejected'},
  {name:'unknown positive proof',intent:'check',proof:{data:receiptRows},code:'unknown'},
  {name:'unknown empty proof cannot justify a repeat',intent:'check',proof:{data:[]},code:'unknown'},
  {name:'unknown invoice proof',intent:'check',invoice:{data:invoiceLines},code:'unknown'},
  {name:'unknown null acknowledgement',intent:'check',proof:{data:[],error:undefined},code:'unknown'},
  {name:'authoritative empty proof',intent:'check',proof:{data:[],error:null},code:'not_found'},
  {name:'authoritative exact proof',intent:'check',code:null},
  {name:'failure reading invoice lines',intent:'check',invoice:{data:invoiceLines,error:{code:'unavailable'}},code:'unknown'},
  {name:'failure reading movement proof',intent:'check',proof:{data:receiptRows,error:{code:'unavailable'}},code:'unknown'},
 ]){
  const calls=[]
  let refresh=0
  globalThis.__stock={
   refreshPath:()=>refresh++,
   access:{ok:true,user:{id:actor,realIsAdmin:true},db:{
    rpc(name){calls.push(name);assert.equal(name,'upt_admin_receive_inventory_batch');return Promise.resolve(row.write)},
    from(table){
     calls.push(table)
     const q={
      select(){return q},
      eq(){return q},
      in(){return q},
      retry(enabled){assert.equal(enabled,false);return q},
      abortSignal(signal){assert.ok(signal instanceof AbortSignal);return q},
      then(resolve,reject){
       const answer=table==='admin_financial_lines'?row.invoice??{data:invoiceLines,error:null}:row.proof??{data:receiptRows,error:null}
       return Promise.resolve(answer).then(resolve,reject)
      },
     }
     return q
    },
   }},
  }
  try{
   assert.deepEqual(await action({},form(row.intent)),{ok:row.code===null,count:row.code===null?1:0,code:row.code},row.name)
   assert.deepEqual(calls,row.intent==='check'?['admin_financial_lines','admin_inventory_receipts']:['upt_admin_receive_inventory_batch'],row.name)
   assert.equal(refresh,row.intent==='post'&&row.code===null?1:0,row.name)
  }finally{delete globalThis.__stock}
 }
})
