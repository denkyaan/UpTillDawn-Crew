import test from 'node:test'
import assert from 'node:assert/strict'
import {createClient} from '@supabase/supabase-js'
import {exportSellerNames} from '../lib/sales/export-seller-names.ts'
const liveSignal=new AbortController().signal
const id=n=>`11111111-1111-4111-8111-${n.toString(16).padStart(12,'0')}`

test('only signed read batches for verified sellers, projected on the transport',async()=>{
 const batches=[]
 const db=createClient('http://127.0.0.1:54321','synthetic-test-key',{auth:{persistSession:false},global:{fetch:async(url,init)=>{
  const u=new URL(url)
  assert.equal(u.pathname,'/rest/v1/rpc/upt_admin_personnel_details_v2')
  assert.equal(init.method,'POST')
  assert.equal(u.searchParams.get('select'),'id,full_name')
  const ids=u.searchParams.get('id').match(/^in\.\(([^()]*)\)$/)[1].split(',')
  assert.ok(ids.length<=80)
  batches.push(ids)
  return Response.json(ids.filter(x=>x!==id(1)).map(x=>({id:x,full_name:x===id(2)?null:' Example '})))
 }}})
 const rows=Array.from({length:390},(_,n)=>({seller_id:id(n)}))
 const names=await exportSellerNames([...rows,rows[0],{seller_id:null}],ids=>db.rpc('upt_admin_personnel_details_v2').select('id,full_name').in('id',ids),liveSignal)
 assert.deepEqual(batches.flat(),rows.map(row=>row.seller_id))
 assert.equal(names.size,388)
 assert.equal(names.get(id(3)),'Example')
})

test('anonymous sales need no directory and unverifiable seller labels cannot join the report',async()=>{
 assert.equal((await exportSellerNames([{seller_id:null},{}],()=>assert.fail('directory requested'),liveSignal)).size,0)
 for(const result of [
  {data:null,error:{code:'timeout'}},
  {data:[{id:id(2),full_name:'Different seller'}],error:null},
  {data:[{id:id(1),full_name:'Name',email:'unexpected'}],error:null},
  {data:[{id:id(1),full_name:'Name'},{id:id(1),full_name:'Different'}],error:null},
 ])await assert.rejects(exportSellerNames([{seller_id:id(1)}],async()=>result,liveSignal),/sales_sellers_unavailable/)
 await assert.rejects(exportSellerNames([{seller_id:'not a UUID'}],()=>assert.fail('directory requested'),liveSignal),/sales_sellers_unavailable/)
})

test('late seller labels never start another batch on a cancelled export',async()=>{
 const source=Array.from({length:321},(_,index)=>({seller_id:id(index)}))
 const access=new AbortController()
 const waiting=Promise.withResolvers()
 const collected=[]
 const receipt=exportSellerNames(source,async ids=>{
  collected.push(ids)
  await waiting.promise
  return {data:ids.map(id=>({id,full_name:'Fixture label'})),error:null}
 },access.signal)
 const rejected=assert.rejects(receipt,{name:'AbortError'})
 assert.equal(collected.length,4)
 access.abort()
 waiting.resolve()
 await rejected
 assert.equal(collected.length,4,'a cancelled export must not start the second wave')
})
