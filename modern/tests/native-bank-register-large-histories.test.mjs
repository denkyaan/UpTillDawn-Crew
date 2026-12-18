import test from 'node:test'
import assert from 'node:assert/strict'
import {nativeBankStatementRegister,nativeProviderSettlementRegister} from '../src/api/native-bank-settlement-registers.ts'

const key=n=>'00000000-0000-4000-8000-'+n.toString(16).padStart(12,'0')

function fixture(totalProvider=2001,{partial=false,duplicate=false,changedCount=false,missingBalance=false,called=[],permission={data:true,error:null}}={}){
 const docs=Array.from({length:501},(_,n)=>({id:key(n+1),document_number:'F-'+n,kind:'sales_invoice',status:n===500?'issued':'paid',currency:'EUR'}))
 const transactions=Array.from({length:totalProvider},(_,n)=>({id:key(n+1000),event_id:key(600),provider:'eventix',status:'paid',amount_cents:500,currency:'EUR',transaction_id:'T-'+n}))
 const data={
  admin_bank_statement_transactions:[{id:key(700),booked_on:'2026-12-01',transaction_id:'B-1',currency:'EUR',amount_cents:500,direction:'credit'}],
  admin_financial_documents:docs,
  admin_financial_payments:[{id:key(701),document_id:docs[0].id,paid_on:'2026-12-01',bank_reference:'OLD',amount:'5.00'}],
  admin_provider_transactions:transactions,
  admin_provider_bank_settlements:[],
  admin_provider_bank_settlement_items:[{provider_transaction_id:key(1000)}],
  admin_financial_payment_balances:docs.filter((_,n)=>!missingBalance||n!==500).map((d,n)=>({document_id:d.id,outstanding_amount:n===500?'5.00':'0.00'})),
 }
 return {from(name){
  let start=0,end=1000,keys=null,order=[]
  const q={retry(value){assert.equal(value,false);return q},abortSignal(signal){assert.ok(signal instanceof AbortSignal);return q},select:()=>q,order(field){order.push(field);return q},eq:()=>q,is:()=>q,
   in(field,values){if(field==='document_id')keys=values;return q},
   limit(n){end=n;return q},range(from,to){start=from;end=to+1;return q},
   then(resolve,reject){
    const rows=data[name].filter(row=>!keys||keys.includes(row.document_id))
    let selected=rows.slice(start,Math.min(end,start+1000))
    called.push({name,start,end,keys,order})
    if(name==='admin_provider_transactions'&&start===500){
     if(partial)selected=selected.slice(1)
     if(duplicate)selected[0]=rows[0]
    }
    return Promise.resolve({data:selected,count:rows.length+(changedCount&&name==='admin_provider_transactions'&&start===500?1:0),error:null}).then(resolve,reject)
   },
  };return q
 },rpc(name){assert.equal(name,'upt_is_admin');return {retry(value){assert.equal(value,false);return this},abortSignal(signal){assert.ok(signal instanceof AbortSignal);return Promise.resolve(permission)}}}}
}
test('bank candidates include invoice 501 without losing matches to older paid invoices',async()=>{
 const called=[]
 const response=await nativeBankStatementRegister(fixture(0,{called}))
 assert.equal(response.status,200)
 const body=await response.json()
 assert.deepEqual(body.invoices.map(x=>x.id),[key(501)])
 assert.deepEqual(body.existingPayments.map(x=>x.documentId),[key(1)])
 assert.deepEqual(called.filter(x=>x.name==='admin_financial_documents').map(x=>[x.start,x.end,x.order.at(-1)]),[[0,500,'id'],[500,1000,'id']])
 assert.ok(called.filter(x=>x.name==='admin_financial_payment_balances').every(x=>x.keys.length<=100))
})
test('provider register returns later rows despite a 1000-row API cap, with existing matches excluded',async()=>{
 for(const size of [1001,2001]){
  const called=[]
  const response=await nativeProviderSettlementRegister(fixture(size,{called}))
  assert.equal(response.status,200)
  const body=await response.json()
  assert.equal(body.transactions.length,size-1)
  assert.equal(body.transactions.at(-1).id,key(size+999))
  assert.ok(called.filter(x=>x.name==='admin_provider_transactions').every(x=>x.end-x.start<=500&&x.order.at(-1)==='id'))
 }
})
test('short, overlapping or incomplete financial reads never produce a candidate list',async()=>{
 for(const options of [{partial:true},{duplicate:true},{changedCount:true}]){
  const response=await nativeProviderSettlementRegister(fixture(1001,options))
  assert.equal(response.status,503)
  assert.deepEqual(await response.json(),{error:'settlement_register_incomplete'})
 }
 const bank=await nativeBankStatementRegister(fixture(0,{missingBalance:true}))
 assert.equal(bank.status,503)
 assert.deepEqual(await bank.json(),{error:'invoice_balance_data_unavailable'})
})

test('financial registers distinguish read-only access from unknown approval permission',async()=>{
 for(const [register,resource] of [
  [nativeBankStatementRegister,'statement_or_invoice_data_unavailable'],
  [nativeProviderSettlementRegister,'settlement_register_incomplete'],
 ]){
  const readOnly=await register(fixture(0,{permission:{data:false,error:null}}))
  assert.equal(readOnly.status,200)
  assert.equal((await readOnly.json()).canApprove,false)
  for(const permission of [{data:null,error:{code:'FETCH_ERROR'}},{data:null,error:null},{data:'true',error:null}]){
   const called=[]
   const response=await register(fixture(0,{called,permission}))
   assert.equal(response.status,503)
   assert.deepEqual(await response.json(),{error:resource})
   assert.equal(called.some(query=>query.name==='admin_financial_payment_balances'),false)
  }
 }
})
