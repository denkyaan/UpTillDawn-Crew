import test from 'node:test'
import assert from 'node:assert/strict'
import {nativeBankStatementRegister,nativeProviderSettlementRegister} from '../src/api/native-bank-settlement-registers.ts'

const key=n=>'00000000-0000-4000-8000-'+n.toString(16).padStart(12,'0')

function fixture(totalProvider=2001,{partial=false,duplicate=false,changedCount=false,missingBalance=false,invoiceTotal=501,called=[],permission={data:true,error:null}}={}){
 const docs=Array.from({length:invoiceTotal},(_,n)=>({id:key(n+1),document_number:'F-'+n,kind:'sales_invoice',status:n===invoiceTotal-1?'issued':'paid',currency:'EUR'}))
 const transactions=Array.from({length:totalProvider},(_,n)=>({id:key(n+1000),event_id:key(600),provider:'eventix',status:'paid',amount_cents:500,currency:'EUR',transaction_id:'T-'+n}))
 const data={
  admin_bank_statement_transactions:[{id:key(700),booked_on:'2026-12-01',transaction_id:'B-1',currency:'EUR',amount_cents:500,direction:'credit',posted_payment_id:null,ignored_at:null,payment_reference:''}],
  admin_financial_documents:docs,
  admin_financial_payments:[{id:key(701),document_id:docs[0].id,paid_on:'2026-12-01',bank_reference:'OLD',amount:'5.00'}],
  admin_provider_transactions:transactions,
  admin_provider_bank_settlements:[],
  admin_provider_bank_settlement_items:[{provider_transaction_id:key(1000)}],
  admin_financial_payment_balances:docs.filter((_,n)=>!missingBalance||n!==invoiceTotal-1).map((d,n)=>({document_id:d.id,outstanding_amount:n===invoiceTotal-1?'5.00':'0.00'})),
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

test('an incomplete finance register aborts sibling reads and cannot schedule another page after responding',async()=>{
 for(const [register,sibling] of [[nativeBankStatementRegister,'admin_financial_documents'],[nativeProviderSettlementRegister,'admin_provider_transactions']]){
  for(const firstFailure of ['page','permission']){
   const pending=Promise.withResolvers(),calls=[]
   const malfunction=firstFailure==='page'
   const db={from(name){
    let signal,from
    const q={select:()=>q,order:()=>q,eq:()=>q,is:()=>q,in:()=>q,range(start){from=start;return q},
     retry(value){assert.equal(value,false);return q},abortSignal(next){signal=next;return q},
     then(resolve,reject){
      calls.push({name,from,signal})
      if(name===sibling&&from===0)return pending.promise.then(resolve,reject)
      const error=malfunction&&name==='admin_bank_statement_transactions'
      return Promise.resolve({data:error?null:[],count:error?null:0,error:error?{code:'FETCH_ERROR'}:null}).then(resolve,reject)
     }}
    return q
   },rpc(name){assert.equal(name,'upt_is_admin');return {retry(){return this},abortSignal(){return Promise.resolve(malfunction?{data:true,error:null}:{data:null,error:{code:'FETCH_ERROR'}})}}}}
   let response
   const run=register(db).then(result=>{response=result})
   try{
    await new Promise(resolve=>setImmediate(resolve))
    assert.equal(response?.status,503,'incomplete register must not wait for a sibling')
    const waiting=calls.filter(call=>call.name===sibling)
    assert.equal(waiting.length,1)
    assert.equal(waiting[0].signal.aborted,true)
   }finally{
    pending.resolve({data:Array.from({length:500},(_,index)=>({id:key(index+5000)})),count:501,error:null})
    await run
   }
   await new Promise(resolve=>setImmediate(resolve))
   assert.deepEqual(calls.filter(call=>call.name===sibling).map(call=>call.from),[0])
  }
 }
})

const registerInvoice=key(9)
const reviewInvoice=key(10)
const paidInvoice=key(11)
const bankFixture={id:key(12),booked_on:'2028-02-29',transaction_id:'FIXTURE-DEPOSIT',currency:'EUR',
 amount_cents:'1240',direction:'credit',posted_payment_id:null,ignored_at:null,payment_reference:'FEB-24'}
const invoiceFixture={id:registerInvoice,kind:'sales_invoice',status:'issued',currency:'EUR',document_number:null}
const paymentFixture={id:key(13),document_id:registerInvoice,paid_on:'2028-02-28',bank_reference:'PREVIOUS-TRANSFER',amount:'7.25'}
const providerFixture={id:key(14),event_id:key(50),provider:'sumup',transaction_id:'FIXTURE-SETTLEMENT',status:'refunded',amount_cents:'360',currency:'EUR'}

function boundedReadFixture(overrides={},parentPermission={data:false,error:null}){
 const tables={
  admin_bank_statement_transactions:[bankFixture],
  admin_financial_documents:[invoiceFixture],
  admin_financial_payments:[paymentFixture],
  admin_financial_payment_balances:[{document_id:registerInvoice,outstanding_amount:'20.50'}],
  admin_provider_transactions:[providerFixture],
  admin_provider_bank_settlements:[],
  admin_provider_bank_settlement_items:[],
  ...overrides,
 }
 const reads=[]
 const db={
  rpc(name){
   assert.equal(name,'upt_is_admin')
   const q={retry(flag){assert.equal(flag,false);return q},abortSignal(signal){
    assert.ok(signal instanceof AbortSignal)
    return Promise.resolve(parentPermission)
   }}
   return q
  },
  from(name){
   let bounds=[],filters=[],signal
   const q={select:()=>q,order:()=>q,eq:(...pair)=>{filters.push(pair);return q},
    is:(...pair)=>{filters.push(pair);return q},in:(...pair)=>{filters.push(pair);return q},
    limit:n=>{bounds=[0,n-1];return q},range:(...pair)=>{bounds=pair;return q},
    retry(flag){assert.equal(flag,false);return q},
    abortSignal(active){signal=active;return q},
    then(resolve,reject){
     assert.ok(signal instanceof AbortSignal)
     const table=tables[name]
     const data=Array.isArray(table)?{data:table,error:null,count:table.length}:table
     reads.push({name,bounds,filters})
     return Promise.resolve(data).then(resolve,reject)
    }}
   return q
  }
 }
 return {db,reads}
}

test('read-only Bank register lists only open invoice balances and existing manually recorded transfers',async()=>{
 const paid={...invoiceFixture,id:paidInvoice,document_number:'F-PAID',status:'paid'}
 const review={...invoiceFixture,id:reviewInvoice,document_number:'F-ZERO',status:'approved',kind:'purchase_invoice'}
 const f=boundedReadFixture({
  admin_financial_documents:[invoiceFixture,paid,review],
  admin_financial_payment_balances:[
   {document_id:reviewInvoice,outstanding_amount:'0.00'},{document_id:registerInvoice,outstanding_amount:'20.50'},
   {document_id:paidInvoice,outstanding_amount:'0.00'},
  ],
  admin_financial_payments:[
   paymentFixture,{...paymentFixture,id:key(15),document_id:paidInvoice,bank_reference:'OLDER-MANUAL'},
   {...paymentFixture,id:key(16),bank_reference:'BANKSTMT:already-linked'},
   {...paymentFixture,id:key(17),bank_reference:null},
   {...paymentFixture,id:key(18),document_id:key(19)},
   {...paymentFixture,id:key(20),bank_reference:'  \t  '},
  ],
  admin_provider_bank_settlements:[{bank_statement_id:bankFixture.id}],
 })
 const response=await nativeBankStatementRegister(f.db)
 assert.equal(response.status,200)
 assert.equal(response.headers.get('cache-control'),'private, no-store')
 const report=await response.json()
 assert.deepEqual(report.invoices,[{id:registerInvoice,number:registerInvoice,kind:'sales_invoice',outstandingCents:2050}])
 assert.deepEqual(report.existingPayments,[
  {id:paymentFixture.id,documentId:registerInvoice,documentNumber:registerInvoice,amountCents:725,paidOn:'2028-02-28',
   bankReference:'PREVIOUS-TRANSFER',kind:'sales_invoice'},
  {id:key(15),documentId:paidInvoice,documentNumber:'F-PAID',amountCents:725,paidOn:'2028-02-28',
   bankReference:'OLDER-MANUAL',kind:'sales_invoice'},
 ])
 assert.deepEqual(report.statements,[{...bankFixture,amount_cents:1240,provider_settled:true}])
 assert.equal(report.canApprove,false)
 assert.deepEqual(f.reads.find(x=>x.name==='admin_financial_payment_balances').filters,
  [['document_id',[registerInvoice,paidInvoice,reviewInvoice]]])
})

test('incomplete read-only invoice balance data produces no misleading bank register',async()=>{
 for(const [tables,error] of [
  [{admin_financial_documents:[{...invoiceFixture,id:'pending'}]},'invalid_bank_reconciliation_data'],
  [{admin_financial_documents:[{...invoiceFixture,currency:'USD'}]},'invalid_bank_reconciliation_data'],
  [{admin_financial_documents:[{...invoiceFixture,status:'draft'}]},'invalid_bank_reconciliation_data'],
  [{admin_financial_documents:[{...invoiceFixture,kind:'quote'}]},'invalid_bank_reconciliation_data'],
  [{admin_financial_payment_balances:{data:null,count:null,error:{message:'Offline'}}},'invoice_balance_data_unavailable'],
  [{admin_financial_payment_balances:[{document_id:paidInvoice,outstanding_amount:'20.50'}]},'invoice_balance_data_unavailable'],
  [{admin_financial_payment_balances:[{document_id:registerInvoice,outstanding_amount:'not known'}]},'invalid_bank_reconciliation_data'],
  [{admin_bank_statement_transactions:[{...bankFixture,amount_cents:'12.40'}]},'invalid_bank_reconciliation_data'],
  [{admin_financial_payments:[{...paymentFixture,id:'pending'}]},'invalid_bank_reconciliation_data'],
 ]){
  const f=boundedReadFixture(tables)
  const response=await nativeBankStatementRegister(f.db)
  assert.equal(response.status,503)
  assert.deepEqual(await response.json(),{error})
 }
})

test('read-only settlement register retains exact remaining transactions and never lists a settled invoice candidate twice',async()=>{
 const settledBank={...bankFixture,id:key(21),transaction_id:'EARLIER-BANK'}
 const settledProvider={...providerFixture,id:key(22),transaction_id:'EARLIER-PROVIDER'}
 const settlement={id:key(23),bank_statement_id:settledBank.id,provider:'eventix',event_id:key(50),
  gross_cents:500,fee_cents:20,payout_cents:480,note:'Earlier settlement',approved_at:'2028-02-29T18:00:00Z'}
 const f=boundedReadFixture({
  admin_bank_statement_transactions:[settledBank,bankFixture],
  admin_provider_transactions:[settledProvider,providerFixture],
  admin_provider_bank_settlements:[settlement],
  admin_provider_bank_settlement_items:[{provider_transaction_id:settledProvider.id}],
 })
 const response=await nativeProviderSettlementRegister(f.db)
 assert.equal(response.status,200)
 const dto=await response.json()
 assert.deepEqual(dto,{bankStatements:[{id:bankFixture.id,booked_on:bankFixture.booked_on,
  transaction_id:bankFixture.transaction_id,amount_cents:1240,payment_reference:bankFixture.payment_reference}],
  transactions:[{id:providerFixture.id,event_id:providerFixture.event_id,provider:'sumup',
   transaction_id:providerFixture.transaction_id,status:'refunded',amount_cents:360}],
  settlements:[settlement],canApprove:false})
 for(const changes of [{amount_cents:0},{amount_cents:'1.2'},{event_id:'pending'},{status:'pending'},{currency:'USD'},{provider:'unknown'}]){
  const faulty=await nativeProviderSettlementRegister(boundedReadFixture({
   admin_provider_transactions:[{...providerFixture,...changes}],
  }).db)
  assert.equal(faulty.status,503)
  assert.deepEqual(await faulty.json(),{error:'invalid_settlement_register'})
 }
})

for(const [kind,register,field,failure] of [
 ['bank reconciliation',nativeBankStatementRegister,'statements','invalid_bank_reconciliation_data'],
 ['settlement reconciliation',nativeProviderSettlementRegister,'bankStatements','invalid_settlement_register'],
]){
 test(kind+' distinguishes unknown deposit amounts from exact cent boundary values',async()=>{
  for(const [amount,exact] of [
   [1,1],['0001',null],['0',null],[-1,null],[' 1240 ',null],
   ['99999999999',99_999_999_999],[99_999_999_999,99_999_999_999],
   ['100000000000',null],[0.01,null],[null,null],[true,null],
  ]){
   const f=boundedReadFixture({admin_bank_statement_transactions:[{...bankFixture,amount_cents:amount}]})
   const response=await register(f.db)
   assert.equal(response.status,exact===null?503:200,JSON.stringify(amount))
   assert.equal(response.headers.get('cache-control'),'private, no-store')
   const body=await response.json()
   if(exact===null)assert.deepEqual(body,{error:failure})
   else assert.equal(body[field][0].amount_cents,exact)
   assert.equal(f.reads.filter(x=>x.name==='admin_bank_statement_transactions').length,1)
  }
 })
}

test('reconciliation with two invoices does not use a duplicate balance as evidence for the missing invoice',async()=>{
 const both=[invoiceFixture,{...invoiceFixture,id:reviewInvoice,document_number:'F-PURCHASE',kind:'purchase_invoice',status:'approved'}]
 for(const [rows,status] of [
  [[{document_id:registerInvoice,outstanding_amount:'20.50'},{document_id:registerInvoice,outstanding_amount:'22.00'}],503],
  [[{document_id:registerInvoice,outstanding_amount:'20.50'},{document_id:reviewInvoice,outstanding_amount:'22.00'}],200],
 ]){
  const f=boundedReadFixture({admin_financial_documents:both,admin_financial_payment_balances:rows})
  const response=await nativeBankStatementRegister(f.db)
  assert.equal(response.status,status)
  const body=await response.json()
  if(status===503)assert.deepEqual(body,{error:'invalid_bank_reconciliation_data'})
  else assert.deepEqual(body.invoices,[
   {id:registerInvoice,number:registerInvoice,kind:'sales_invoice',outstandingCents:2050},
   {id:reviewInvoice,number:'F-PURCHASE',kind:'purchase_invoice',outstandingCents:2200},
  ])
  assert.equal(f.reads.filter(x=>x.name==='admin_financial_payment_balances').length,1)
 }
})

test('payout preview refuses debit, cleared, ignored or unidentified bank candidates instead of offering a dead-end approval',async()=>{
 for(const patch of [
  {direction:'debit'},{direction:undefined},{posted_payment_id:key(70)},{posted_payment_id:undefined},
  {ignored_at:'2028-02-28T15:00:00Z'},{ignored_at:undefined},{transaction_id:null},{payment_reference:null},
 ]){
  const f=boundedReadFixture({admin_bank_statement_transactions:[{...bankFixture,...patch}]})
  const response=await nativeProviderSettlementRegister(f.db)
  assert.equal(response.status,503,JSON.stringify(patch))
  assert.deepEqual(await response.json(),{error:'invalid_settlement_register'})
  assert.deepEqual(f.reads.find(x=>x.name==='admin_bank_statement_transactions').filters,[
   ['direction','credit'],['posted_payment_id',null],['ignored_at',null],
  ])
 }
})

test('payout preview does not say a bank credit is already settled based on contradictory history',async()=>{
 const settled={id:key(75),bank_statement_id:bankFixture.id,provider:'eventix',event_id:key(50),
  gross_cents:1300,fee_cents:60,payout_cents:1240,note:'Previously reviewed payment',approved_at:'2028-02-29T21:00:00Z'}
 for(const history of [
  [{...settled,payout_cents:1239}],[{...settled,fee_cents:-1}],[{...settled,gross_cents:0}],
  [{...settled,approved_at:'2028-02-30T21:00:00Z'}],[{...settled,bank_statement_id:'unknown'}],
  [{...settled,event_id:'unknown'}],[{...settled,provider:'unknown'}],
  [settled,{...settled,id:key(76)}],
 ]){
  const response=await nativeProviderSettlementRegister(boundedReadFixture({admin_provider_bank_settlements:history}).db)
  assert.equal(response.status,503,JSON.stringify(history))
  assert.deepEqual(await response.json(),{error:'invalid_settlement_register'})
 }
 const response=await nativeProviderSettlementRegister(boundedReadFixture({admin_provider_bank_settlements:[settled]}).db)
 assert.equal(response.status,200)
 const dto=await response.json()
 assert.deepEqual(dto.bankStatements,[])
 assert.deepEqual(dto.settlements,[settled])
})

test('payout preview only excludes unique confirmed settlement links and requires named remaining transactions',async()=>{
 const linked={...providerFixture,id:key(0xabc)}
 const link={provider_transaction_id:linked.id.toUpperCase()}
 const open=await nativeProviderSettlementRegister(boundedReadFixture({
  admin_provider_transactions:[linked,providerFixture],
  admin_provider_bank_settlement_items:[link],
 }).db)
 assert.equal(open.status,200)
 assert.deepEqual((await open.json()).transactions.map(row=>row.id),[providerFixture.id])
 for(const rows of [[{provider_transaction_id:'pending'}],[link,{provider_transaction_id:linked.id}]]){
  const read=await nativeProviderSettlementRegister(boundedReadFixture({admin_provider_bank_settlement_items:rows}).db)
  assert.equal(read.status,503)
  assert.deepEqual(await read.json(),{error:'invalid_settlement_register'})
 }
 for(const transaction_id of [undefined,null,'','  ']){
  const read=await nativeProviderSettlementRegister(boundedReadFixture({
   admin_provider_transactions:[{...providerFixture,transaction_id}],
  }).db)
  assert.equal(read.status,503)
  assert.deepEqual(await read.json(),{error:'invalid_settlement_register'})
 }
})

test('bank reconciliation returns a complete register at the request ceiling and never issues the next read',async()=>{
 for(const size of [2800,2801]){
  const called=[]
  const result=await nativeBankStatementRegister(fixture(0,{invoiceTotal:size,called}))
  const body=await result.json()
  assert.equal(called.length,37,'one additional request is the approval lookup')
  assert.equal(called.filter(query=>query.name==='admin_financial_payment_balances').length,28)
  if(size===2800){
   assert.equal(result.status,200)
   assert.deepEqual(body.invoices.map(row=>row.id),[key(2800)])
  }else{
   assert.equal(result.status,503)
   assert.deepEqual(body,{error:'invoice_balance_data_unavailable'})
  }
 }
})
