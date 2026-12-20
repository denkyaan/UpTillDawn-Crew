import {test} from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {inventoryBatchRowRequest} from '../lib/administration/inventory-batch-outcome.ts'

const id=n=>`11111111-1111-4111-8111-${String(n).padStart(12,'0')}`
test('Next inventory action inspects the exact prior batch instead of booking again',async t=>{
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
