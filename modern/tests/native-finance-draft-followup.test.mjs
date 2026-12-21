import test from 'node:test'
import assert from 'node:assert/strict'
import {encode} from '../../lib/migration/wire.ts'
import {finalFinanceResponse} from '../src/api/native-final-finance-actions.ts'

const key=n=>'71000000-0000-4000-8000-'+String(n).padStart(12,'0')
const [actor,doc,party,event,line,payment]=Array.from({length:6},(_,i)=>key(i+1))
const base='/admin/management/finance'
const origin='https://fixture.invalid'
function fixture({kind='sales_invoice',status='draft',currency='EUR',invoiceRowId=doc,settlementRowId=invoiceRowId,eventRowId=event,terms=30,issueDate='2028-02-28',partyKind='customer',paymentCount=1,credited='20.00',dueDate='2028-03-29',writeResult={data:[{id:doc}],error:null},paymentReads=[],payments=[{amount:'30.00'}],reminderDocument=doc,reminderHistory=[],readReminderHistory=null,admin=true,failEventRead=false}={}){
 const changes=[],reads=[],pendingPayments=[...paymentReads]
 const db={
  auth:{getUser:async()=>({data:{user:{id:actor}},error:null})},
  rpc:async(name)=>{
   if(name==='upt_current_session_context')return {data:[{id:actor,effective_role:'admin',role:'admin',approved:true,account_blocked:false,is_owner:false}],error:null}
   if(name==='upt_is_admin')return {data:admin,error:null}
   assert.fail('Unexpected RPC: '+name)
  },
  from(table){
   let action='read',payload,filters=[],select='',writeSignal,retryEnabled
   const q={
    select(value){select=value;return q},
    eq(k,v){filters.push([k,v]);return q},
    in(k,v){filters.push([k,v]);return q},
    limit:()=>q,order:()=>q,retry(value){assert.equal(value,false);retryEnabled=value;return q},
    abortSignal(signal){assert.ok(signal instanceof AbortSignal);writeSignal=signal;return q},
    update(value){action='update';payload=value;return q},
    insert(value){action='insert';payload=value;return q},
    delete(){action='delete';return q},
    maybeSingle:async()=>{
     reads.push([table,filters])
     if(table==='events'&&failEventRead)return {data:null,error:{code:'fixture_read_unavailable'}}
     if(table==='admin_financial_payments'){
      assert.equal(retryEnabled,false,'exact receipt reads must not retry in the transport')
      assert.deepEqual(filters,[['id',payment]])
      return {data:pendingPayments.shift()??null,error:null}
     }
     if(table==='admin_payment_reminders')return {data:reminderDocument?{document_id:reminderDocument}:null,error:null}
     const data={
      admin_financial_documents:{id:select.includes("gross_amount")&&!select.includes("due_date")?settlementRowId:invoiceRowId,kind,status,currency,issue_date:issueDate,counterparty_id:party,gross_amount:'100.00',due_date:dueDate},
      admin_counterparties:{id:party,kind:partyKind,payment_terms_days:terms},
      events:{id:eventRowId}
     }[table]
     assert.ok(data,table)
     return {data,error:null}
    },
    then(resolve,reject){
     if(action!=='read'){
      changes.push([action,table,payload,filters])
      return Promise.resolve(typeof writeResult==='function'?writeResult({action,table,payload,filters,signal:writeSignal,retryEnabled}):writeResult).then(resolve,reject)
     }
     reads.push([table,filters])
     if(table==='admin_payment_reminders'&&readReminderHistory)
      return Promise.resolve(readReminderHistory(writeSignal,retryEnabled)).then(resolve,reject)
     const data=table==='admin_payment_reminders'?reminderHistory:table==='admin_financial_payments'?payments:
      table==='admin_financial_documents'&&select==='gross_amount'?[{gross_amount:credited}]:[]
     return Promise.resolve({data,count:table==='admin_financial_payments'?paymentCount:data?.length??null,error:null}).then(resolve,reject)
    }
   };return q
  }
 }
 return {db,changes,reads}
}
async function run(f,action,fields,status=200,signal){
 const id='app/(app)/portals/administration/finance/page.tsx#'+action
 const form=new FormData()
 for(const [key,value] of Object.entries({admin_finance_workspace:'admin',...fields})){
  if(Array.isArray(value))for(const item of value)form.append(key,item)
  else form.set(key,value)
 }
 const body=new FormData();body.set('_id',id);body.set('_args',JSON.stringify(encode([form],body)))
 const result=await finalFinanceResponse(new Request(origin+'/api/migration/actions',{method:'POST',
  headers:{Origin:origin,'Sec-Fetch-Site':'same-origin'},body,signal}),f.db,id)
 assert.equal(result.status,status)
 return result.json()
}
test('draft due date uses the linked counterparty terms across a leap day, in the same workspace',async()=>{
 const f=fixture()
 assert.deepEqual(await run(f,'updateInvoiceDates',{document_id:doc,issue_date:'2028-02-28',use_payment_terms:'on'}),{redirect:base})
 assert.deepEqual(f.changes,[['update','admin_financial_documents',{issue_date:'2028-02-28',due_date:'2028-03-29'},[['id',doc],['status','draft'],['kind','sales_invoice'],['counterparty_id',party]]]])
 const invalid=fixture({terms:366})
 assert.deepEqual(await run(invalid,'updateInvoiceDates',{document_id:doc,issue_date:'2028-02-28',use_payment_terms:'on'}),{redirect:base+'?error=1'})
 assert.deepEqual(invalid.changes,[])
})
test('new credit note is tied to an eligible original invoice, never a draft or quote',async()=>{
 const fields={kind:'credit_note',original_invoice_id:doc,net_amount:'10.00',tax_amount:'2.10',event_id:event}
 const good=fixture({status:'issued',writeResult:({payload})=>({data:[{id:payload.id}],error:null})})
 assert.deepEqual(await run(good,'createDraft',fields),{redirect:base})
 const id=good.changes[0]?.[2].id
 assert.match(id,/^[a-f0-9-]{36}$/i)
 assert.deepEqual(good.changes,[['insert','admin_financial_documents',{id,kind:'credit_note',document_number:null,net_amount:10,tax_amount:2.1,event_id:event,notes:null,status:'draft',currency:'EUR',counterparty_id:null,issue_date:null,due_date:null,original_invoice_id:doc},[]]])
 for(const bad of [{status:'draft'},{status:'issued',kind:'quote'},{status:'issued',currency:'USD'},{status:'issued',invoiceRowId:line},{status:'issued',eventRowId:party}]){
  const f=fixture(bad)
  assert.deepEqual(await run(f,'createDraft',fields),{redirect:base+'?error=1'})
  assert.deepEqual(f.changes,[])
 }
})
test('invoice line removal uses both line and draft document, never an issued invoice',async()=>{
 const fields={document_id:doc,line_id:line},f=fixture({writeResult:{data:[{id:line}],error:null}})
 assert.deepEqual(await run(f,'removeInvoiceLine',fields),{redirect:base})
 assert.deepEqual(f.changes,[['delete','admin_financial_lines',undefined,[['id',line],['document_id',doc]]]])
 const issued=fixture({status:'issued'})
 assert.deepEqual(await run(issued,'removeInvoiceLine',fields),{redirect:base+'?error=1'})
 assert.deepEqual(issued.changes,[])
})

test('an overdue reminder stays a draft and incomplete or fully credited balances prevent drafting',async()=>{
 const fields={document_id:doc,recipient_email:'fixture@example.invalid',subject:'Fixture reminder',body:'Review the outstanding invoice.'}
 const f=fixture({status:'issued',dueDate:'2020-03-29',writeResult:({payload,signal,retryEnabled})=>{
  assert.ok(signal instanceof AbortSignal)
  assert.equal(retryEnabled,false)
  return {data:[{id:payload.id}],error:null}
 }})
 assert.deepEqual(await run(f,'createPaymentReminder',fields),{redirect:base})
 const id=f.changes[0]?.[2].id
 assert.match(id,/^[a-f0-9-]{36}$/i)
 assert.deepEqual(f.changes,[['insert','admin_payment_reminders',{id,document_id:doc,reminder_number:1,recipient_email:fields.recipient_email,subject:fields.subject,body:fields.body,status:'draft'},[]]])
 for(const bad of [{paymentCount:2},{credited:'70.00'}]){
  const rejected=fixture({status:'issued',dueDate:'2020-03-29',...bad})
  assert.deepEqual(await run(rejected,'createPaymentReminder',fields),{redirect:base+'?error=1'})
  assert.deepEqual(rejected.changes,[])
 }
})

test('cancelled reminder-history read does not hang or start a draft write',async()=>{
 const cancel=new AbortController()
 const fields={document_id:doc,recipient_email:'fixture@example.invalid',subject:'Fixture reminder',body:'Review the outstanding invoice.'}
 let capturedRetry, readSignal, release, enter
 const entered=new Promise(resolve=>{enter=resolve})
 const f=fixture({status:'issued',dueDate:'2020-03-29',readReminderHistory:(signal,retry)=>{
  readSignal=signal
  capturedRetry=retry
  return new Promise(resolve=>{release=resolve;enter();cancel.abort()})
 }})
 const reviewing=run(f,'createPaymentReminder',fields,200,cancel.signal)
 await entered
 const result=await Promise.race([
  reviewing,
  new Promise(resolve=>setTimeout(()=>resolve('hung'),80)),
 ])
 release?.({data:[],error:null})
 assert.notEqual(result,'hung','cancelled history must resolve before its transport does')
 assert.equal(readSignal?.aborted,true)
 assert.equal(capturedRetry,false)
 assert.deepEqual(result,{redirect:base+'?reminderUnconfirmed=1'})
 assert.deepEqual(f.changes,[])
})

test('finance contact uses normalized account and address fields, with no write for invalid terms',async()=>{
 const fields={name:' Crew Supplier ',kind:'supplier',email:'accounts@example.invalid',country_code:'be',
  street_address:'Voorbeeldstraat 10',postal_code:'3000',city:'Leuven',iban:'be12 0000 0000 0000',payment_terms_days:'30'}
 const f=fixture({writeResult:({payload})=>({data:[{id:payload.id}],error:null})})
 assert.deepEqual(await run(f,'createCounterparty',fields),{redirect:base})
 const id=f.changes[0]?.[2].id
 assert.match(id,/^[a-f0-9-]{36}$/i)
 assert.deepEqual(f.changes,[['insert','admin_counterparties',{id,
  name:'Crew Supplier',kind:'supplier',email:fields.email,country_code:'BE',street_address:fields.street_address,
  postal_code:'3000',city:'Leuven',iban:'BE12000000000000',bic:null,payment_terms_days:30,
  vat_number:null,enterprise_number:null,peppol_endpoint:null
 },[]]])
 const rejected=fixture()
 assert.deepEqual(await run(rejected,'createCounterparty',{...fields,payment_terms_days:'366'}),{redirect:base+'?error=1'})
 assert.deepEqual(rejected.changes,[])
})

test('draft counterparty selection recomputes due date only when explicitly requested',async()=>{
 const fields={document_id:doc,counterparty_id:party}
 for(const useTerms of [true,false]){
  const f=fixture()
  assert.deepEqual(await run(f,'updateDraftCounterparty',{...fields,...(useTerms?{use_payment_terms:'on'}:{})}),{redirect:base})
  assert.deepEqual(f.changes,[['update','admin_financial_documents',
   {counterparty_id:party,...(useTerms?{due_date:'2028-03-29'}:{})},[['id',doc],['status','draft'],...(useTerms?[['kind','sales_invoice'],['issue_date','2028-02-28']]:[])]]])
 }
 const supplier=fixture({partyKind:'supplier'})
 assert.deepEqual(await run(supplier,'updateDraftCounterparty',fields),{redirect:base+'?error=1'})
 assert.deepEqual(supplier.changes,[])
})

test('draft reminder edit compares revisions and reports if its row changed meanwhile',async()=>{
 const fields={reminder_id:line,expected_revision:'2',recipient_email:'fixture@example.invalid',subject:'New subject',body:'New body'}
 for(const rowExists of [false,true]){
  const f=fixture({writeResult:{data:rowExists?[{id:line}]:[],error:null}})
  assert.deepEqual(await run(f,'editPaymentReminderDraft',fields),{redirect:base+(rowExists?'':'?conflict=1')})
  assert.deepEqual(f.changes,[['update','admin_payment_reminders',{
   recipient_email:fields.recipient_email,subject:fields.subject,body:fields.body
  },[['id',line],['status','draft'],['revision',2]]]])
 }
 const invalid=fixture()
 assert.deepEqual(await run(invalid,'editPaymentReminderDraft',{...fields,expected_revision:'0'}),{redirect:base+'?error=1'})
 assert.deepEqual(invalid.changes,[])
})

test('recorded payment is acknowledged once after an uncertain response, but a different amount is rejected',async()=>{
 const fields={document_id:doc,payment_id:payment,amount:'50.00',paid_on:'2028-02-29',bank_reference:'Fixture settlement'}
 const stored={id:payment,document_id:doc,amount:'50.00',paid_on:fields.paid_on,bank_reference:fields.bank_reference}
 const uncertain=fixture({status:'issued',paymentReads:[null,stored],writeResult:{data:null,error:{message:'unconfirmed fixture write'}}})
 assert.deepEqual(await run(uncertain,'recordFinancialPayment',fields),{redirect:base})
 assert.deepEqual(uncertain.changes,[['insert','admin_financial_payments',{id:payment,...stored,amount:50},[]]])
 const replay=fixture({status:'issued',paymentReads:[stored]})
 assert.deepEqual(await run(replay,'recordFinancialPayment',fields),{redirect:base})
 assert.deepEqual(replay.changes,[])
 const different=fixture({status:'issued',paymentReads:[stored]})
 assert.deepEqual(await run(different,'recordFinancialPayment',{...fields,amount:'49.99'}),{redirect:base+'?error=1'})
 assert.deepEqual(different.changes,[])
 for(const read of [null,{...stored,id:line}]){
  const missing=fixture({status:'issued',paymentReads:[null,read],writeResult:{data:null,error:null}})
  assert.deepEqual(await run(missing,'recordFinancialPayment',fields),{redirect:base+'?paymentUnconfirmed=1'})
  assert.equal(missing.changes.length,1)
  assert.equal(missing.reads.filter(r=>r[0]==='admin_financial_payments'&&r[1][0]?.[0]==='id').length,2)
 }
})

test('native Finance rejects non-exact or out-of-range payments before reading the ledger',async()=>{
 for(const [workspace,path] of [['admin',base],['office','/portals/administration/finance']]){
  for(const amount of ['3.015','0.001','3e1','3,15','0.00','999999999.01']){
   const f=fixture({status:'issued'})
   const fields={admin_finance_workspace:workspace,document_id:doc,payment_id:payment,amount,paid_on:'2028-02-29'}
   assert.deepEqual(await run(f,'recordFinancialPayment',fields),{redirect:path+'?error=1'})
   assert.deepEqual(f.reads,[])
   assert.deepEqual(f.changes,[])
  }
 }
})

test('a definitively rejected payment is not replayed or shown as saved',async()=>{
 const fields={document_id:doc,payment_id:payment,amount:'50.00',paid_on:'2028-02-29'}
 const rejected=fixture({status:'issued',paymentReads:[null,null],writeResult:details=>{
  assert.equal(details.retryEnabled,false)
  assert.ok(details.signal instanceof AbortSignal)
  return {data:null,error:{code:'23514'}}
 }})
 assert.deepEqual(await run(rejected,'recordFinancialPayment',fields),{redirect:base+'?error=1'})
 assert.equal(rejected.changes.length,1)
 assert.equal(rejected.reads.filter(r=>r[0]==='admin_financial_payments'&&r[1][0]?.[0]==='id').length,2)
})

test('invoice status becomes paid only when payments and credits exactly settle it',async()=>{
 const fields={document_id:doc,status:'paid'}
 const paid=fixture({status:'issued',credited:'70.00',writeResult:{data:[{id:doc,status:'paid'}],error:null}})
 assert.deepEqual(await run(paid,'updateFinancialStatus',fields),{redirect:base})
 assert.deepEqual(paid.changes,[['update','admin_financial_documents',{status:'paid'},[['id',doc],['status','issued']]]])
 for(const credited of ['69.99','70.01']){
  const f=fixture({status:'issued',credited})
  assert.deepEqual(await run(f,'updateFinancialStatus',fields),{redirect:base+'?error=1'})
  assert.deepEqual(f.changes,[])
 }
})

test('overdue draft approval records the exact Admin and revision without sending a reminder',async()=>{
 const reminder=key(9)
 const f=fixture({status:'issued',dueDate:'2020-03-29',writeResult:{data:[{id:reminder}],error:null}})
 const result=await run(f,'updatePaymentReminder',{reminder_id:reminder,expected_revision:'2',status:'approved'})
 assert.deepEqual(result,{redirect:base})
 assert.equal(f.changes.length,1)
 const [action,table,patch,filters]=f.changes[0]
 assert.equal(action,'update')
 assert.equal(table,'admin_payment_reminders')
 assert.deepEqual(filters,[['id',reminder],['status','draft'],['revision',2]])
 assert.deepEqual({...patch,approved_at:new Date(patch.approved_at).toISOString()},
  {status:'approved',approved_by:actor,approved_at:patch.approved_at})
})
test('unverified or fully settled draft reminder cannot be approved',async()=>{
 const fields={reminder_id:key(9),expected_revision:'2',status:'approved'}
 for(const [options,result] of [
  [{reminderDocument:null},'?conflict=1'],
  [{credited:'70.00'},'?error=1'],
  [{dueDate:'2099-12-31'},'?error=1'],
 ]){
  const f=fixture({status:'issued',dueDate:'2020-03-29',...options})
  assert.deepEqual(await run(f,'updatePaymentReminder',fields),{redirect:base+result})
  assert.deepEqual(f.changes,[])
 }
 const denied=fixture({status:'issued',dueDate:'2020-03-29',admin:false})
 assert.equal((await run(denied,'updatePaymentReminder',fields,422)).code,'action_failed')
 assert.deepEqual(denied.changes,[])
})
test('cancellation never sends a reminder or changes a newer draft revision',async()=>{
 const reminder=key(9)
 const f=fixture({writeResult:{data:[],error:null}})
 assert.deepEqual(await run(f,'updatePaymentReminder',{reminder_id:reminder,expected_revision:'2',status:'cancelled'}),{redirect:base+'?conflict=1'})
 assert.deepEqual(f.changes,[['update','admin_payment_reminders',{status:'cancelled'},[['id',reminder],['status','draft'],['revision',2]]]])
 assert.deepEqual(f.reads,[])
})

test('finance contact creation never reports success without a confirmed saved contact',async()=>{
 const f=fixture({writeResult:{data:null,error:null}})
 const fields={name:'Fixture Supplier',kind:'supplier',email:'accounts@example.invalid'}
 assert.deepEqual(await run(f,'createCounterparty',fields),{redirect:base+'?contactUnconfirmed=1'})
 assert.equal(f.changes.length,1)
})

test('a contact update requires exactly the selected contact receipt and never replays',async()=>{
 const fields={counterparty_id:party,name:'Fixture Supplier',kind:'supplier'}
 for(const [reply,expected] of [
  [{data:[{id:party}],error:null},base],
  [{data:[{id:doc}],error:null},base+'?contactUnconfirmed=1'],
  [{data:[],error:null},base+'?contactUnconfirmed=1'],
  [{data:null,error:{code:'23514'}},base+'?error=1'],
 ]){
  const f=fixture({writeResult:reply})
  assert.deepEqual(await run(f,'updateCounterparty',fields),{redirect:expected})
  assert.equal(f.changes.length,1)
  assert.deepEqual(f.changes[0][3],[['id',party]])
 }
})


test('a reminder rejects unknown selection or save outcomes without replay, in both workspaces',async()=>{
 const recipient_email='fixture@example.invalid',subject='Fixture reminder',body='Fixture body'
 const modes=[
  ['createPaymentReminder',{document_id:doc,recipient_email,subject,body}],
  ['editPaymentReminderDraft',{reminder_id:line,expected_revision:'2',recipient_email,subject,body}],
  ['updatePaymentReminder',{reminder_id:line,expected_revision:'2',status:'cancelled'}],
 ]
 for(const [admin_finance_workspace,path] of [['admin',base],['office','/portals/administration/finance']]){
  for(const [action,form] of modes){
   for(const writeResult of [{data:null,error:null},{data:[{id:event}],error:null},()=>Promise.reject(Error('Interrupted fixture'))]){
    const f=fixture({status:'issued',dueDate:'2020-03-29',writeResult})
    assert.deepEqual(await run(f,action,{...form,admin_finance_workspace}),{redirect:path+'?reminderUnconfirmed=1'})
    assert.equal(f.changes.length,1)
   }
  }
  for(const reminderHistory of [null,[null],[{reminder_number:-1}],[{reminder_number:'2'}],[{reminder_number:10}],[{reminder_number:2},{reminder_number:1}]]){
   const f=fixture({status:'issued',dueDate:'2020-03-29',reminderHistory})
   assert.deepEqual(await run(f,modes[0][0],{...modes[0][1],admin_finance_workspace}),{redirect:path+'?reminderUnconfirmed=1'})
   assert.deepEqual(f.changes,[])
  }
  const capped=fixture({status:'issued',dueDate:'2020-03-29',reminderHistory:[{reminder_number:9}]})
  assert.deepEqual(await run(capped,modes[0][0],{...modes[0][1],admin_finance_workspace}),{redirect:path+'?error=1'})
  assert.deepEqual(capped.changes,[])
 }
})


test('draft financial documents only report success for one exact confirmed write',async()=>{
 const values={net_amount:'0.00',tax_amount:'0.00'}
 for(const kind of ['sales_invoice','purchase_invoice','quote','expense']){
  const good=fixture({writeResult:({payload})=>({data:[{id:payload.id}],error:null})})
  assert.deepEqual(await run(good,'createDraft',{kind,...values}),{redirect:base})
  assert.equal(good.changes.length,1)
  assert.equal(good.changes[0][2].status,'draft')
  for(const reply of [{data:null,error:null},{data:[],error:null},{data:[{id:party}],error:null},()=>Promise.reject(Error('Fixture interrupted'))]){
   const f=fixture({writeResult:reply})
   assert.deepEqual(await run(f,'createDraft',{kind,...values}),{redirect:base+'?draftUnconfirmed=1'})
   assert.equal(f.changes.length,1)
  }
 }
 for(const fields of [{...values,kind:'unknown'},{...values,kind:'quote',net_amount:'0.001'},{...values,kind:'expense',issue_date:'2028-02-30'},{...values,kind:'sales_invoice',issue_date:'2028-03-01',due_date:'2028-02-29'}]){
  const f=fixture()
  assert.deepEqual(await run(f,'createDraft',fields),{redirect:base+'?error=1'})
  assert.deepEqual(f.changes,[])
 }
})


const invoiceEditFields={description:'Fixture line',quantity:'2',unit_price:'5.00',vat_rate:'21'}
test('invoice line and document actions leave no false success or retry on partial receipts',async()=>{
 const actions=[
  ['addInvoiceLine',invoiceEditFields],
  ['updateInvoiceLine',{...invoiceEditFields,line_id:line}],
  ['removeInvoiceLine',{line_id:line}],
  ['updateDraftNotes',{notes:'Fixture text'}],
  ['updateDraftDocumentNumber',{document_number:'FIXTURE-001'}],
  ['updateDraftCounterparty',{counterparty_id:party,use_payment_terms:'on'}],
  ['updateInvoiceDates',{issue_date:'2028-02-28',use_payment_terms:'on'}],
 ]
 for(const [admin_finance_workspace,path] of [['admin',base],['office','/portals/administration/finance']])
 for(const [operation,fields] of actions){
  const input={document_id:doc,admin_finance_workspace,...fields}
  const good=fixture({writeResult:({payload})=>({data:[{id:payload?.id??fields.line_id??doc}],error:null})})
  assert.deepEqual(await run(good,operation,input),{redirect:path})
  assert.equal(good.changes.length,1)
  for(const reply of [{data:[],error:null},{data:[{id:event}],error:null},()=>Promise.reject(Error('Fixture interrupted'))]){
   const f=fixture({writeResult:reply})
   assert.deepEqual(await run(f,operation,input),{redirect:path+'?draftUnconfirmed=1'})
   assert.equal(f.changes.length,1)
  }
  if(operation.endsWith('InvoiceLine')||operation==='updateDraftCounterparty'||operation==='updateInvoiceDates'){
   for(const options of [{invoiceRowId:event},{status:'issued'}]){
    const f=fixture(options)
    assert.deepEqual(await run(f,operation,input),{redirect:path+'?error=1'})
    assert.deepEqual(f.changes,[])
   }
  }
 }
})

test('status updates cannot confirm a different document or a lost transition',async()=>{
 const fields={document_id:doc,status:'review'}
 const wrongSource=fixture({invoiceRowId:line})
 assert.deepEqual(await run(wrongSource,'updateFinancialStatus',fields),{redirect:base+'?error=1'})
 assert.deepEqual(wrongSource.changes,[])
 for(const data of [[{id:line,status:'review'}],[{id:doc,status:'draft'}],null]){
  const f=fixture({writeResult:{data,error:null}})
  assert.deepEqual(await run(f,'updateFinancialStatus',fields),{redirect:base+'?draftUnconfirmed=1'})
  assert.equal(f.changes.length,1)
 }
})

test('payment and paid transition refuse a balance returned for a different invoice',async()=>{
 const paymentFields={document_id:doc,payment_id:payment,amount:'50.00',paid_on:'2028-02-29'}
 const charged=fixture({status:'issued',settlementRowId:line})
 assert.deepEqual(await run(charged,'recordFinancialPayment',paymentFields),{redirect:base+'?paymentUnconfirmed=1'})
 assert.deepEqual(charged.changes,[])
 const paid=fixture({status:'issued',settlementRowId:line,credited:'70.00',writeResult:{data:[{id:doc,status:'paid'}],error:null}})
 assert.deepEqual(await run(paid,'updateFinancialStatus',{document_id:doc,status:'paid'}),{redirect:base+'?error=1'})
 assert.deepEqual(paid.changes,[])
})


test('a linked-event outage keeps the signed draft attempt on its original page without writing',async()=>{
 const finance_draft_attempt='34faaede-e4db-48ad-95df-5f6319657d72'
 for(const [admin_finance_workspace,path] of [['admin',base],['office','/portals/administration/finance']]){
  const fields={admin_finance_workspace,kind:'sales_invoice',net_amount:'10',tax_amount:'2',event_id:event,counterparty_id:party}
  const bad=fixture({failEventRead:true})
  const response=await run(bad,'createDraft',{...fields,finance_draft_attempt})
  assert.deepEqual(response,{value:['value','unconfirmed'],refresh:false})
  assert.deepEqual(bad.changes,[])
  assert.deepEqual(await run(bad,'createDraft',fields),{redirect:path+'?draftUnconfirmed=1'})
  assert.deepEqual(bad.changes,[])
  const recovered=fixture({writeResult:({payload})=>({data:[{id:payload.id}],error:null})})
  assert.deepEqual(await run(recovered,'createDraft',{...fields,finance_draft_attempt}),{value:['value','saved'],refresh:false})
  assert.equal(recovered.changes.length,1)
  assert.equal(recovered.changes[0][2].id,finance_draft_attempt)
 }
})

test('interrupted reminder approval cannot read the invoice or save after the user leaves',async()=>{
 const controller=new AbortController()
 const f=fixture({status:'issued',dueDate:'2020-03-29'})
 const from=f.db.from
 let seenSignal,release,started
 const entered=new Promise(resolve=>{started=resolve})
 const held=new Promise(resolve=>{release=resolve})
 f.db.from=table=>{
  if(table!=='admin_payment_reminders')return from(table)
  const q=from(table)
  const read=q.maybeSingle
  q.abortSignal=signal=>{seenSignal=signal;return q}
  q.maybeSingle=async()=>{started();await held;return read()}
  return q
 }
 const result=run(f,'updatePaymentReminder',{reminder_id:key(9),expected_revision:'2',status:'approved'},200,controller.signal)
 await entered
 controller.abort()
 release()
 assert.deepEqual(await result,{redirect:base+'?error=1'})
 assert.ok(seenSignal?.aborted)
 assert.equal(f.reads.some(([table])=>table==='admin_financial_documents'),false)
 assert.deepEqual(f.changes,[])
})

test('leaving an invoice edit cancels the exact draft or counterparty lookup before any save',async()=>{
 const paths=[
  ['addInvoiceLine','admin_financial_documents',{description:'Fixture line',quantity:'1',unit_price:'3.50',vat_rate:'0'}],
  ['updateInvoiceLine','admin_financial_documents',{line_id:line,description:'Fixture line',quantity:'1',unit_price:'3.50',vat_rate:'0'}],
  ['removeInvoiceLine','admin_financial_documents',{line_id:line}],
  ['updateDraftCounterparty','admin_counterparties',{counterparty_id:party}],
  ['updateInvoiceDates','admin_counterparties',{issue_date:'2028-02-28',use_payment_terms:'on'}],
 ]
 for(const [action,blocked,fields] of paths){
  const controller=new AbortController(),f=fixture()
  const entered=Promise.withResolvers(),hold=Promise.withResolvers()
  const original=f.db.from
  let signal,attempts=0
  f.db.from=table=>{
   const query=original(table)
   if(table!==blocked)return query
   const complete=query.maybeSingle,abort=query.abortSignal
   query.abortSignal=value=>{signal=value;return abort(value)}
   query.maybeSingle=async()=>{attempts++;entered.resolve();await hold.promise;return complete()}
   return query
  }
  const reply=run(f,action,{document_id:doc,...fields},200,controller.signal)
  await entered.promise
  controller.abort()
  hold.resolve()
  assert.deepEqual(await reply,{redirect:base+'?error=1'},action)
  assert.ok(signal?.aborted,action)
  assert.equal(attempts,1,action)
  assert.deepEqual(f.changes,[],action)
 }
})

test('invoice notes and numbers cancel an unconfirmed write without hiding it or replaying it',async()=>{
 for(const [name,field,value] of [
  ['updateDraftNotes','notes','Fixture notes'],['updateDraftDocumentNumber','document_number','TEST-01'],
 ])for(const [workspace,location] of [['admin',base],['office','/portals/administration/finance']]){
  const controller=new AbortController()
  let observedSignal,observedRetry,entered
  const started=new Promise(resolve=>{entered=resolve})
  const fixtureData=fixture({writeResult:({signal,retryEnabled})=>{
   observedSignal=signal
   observedRetry=retryEnabled
   entered()
   return new Promise(()=>{})
  }})
  const request=run(fixtureData,name,{admin_finance_workspace:workspace,document_id:doc,[field]:value},200,controller.signal)
  // Even the deliberately never-resolving fixture has a bounded wait on failure.
  await Promise.race([started,request.then(()=>assert.fail('write never started'))])
  controller.abort()
  assert.ok(observedSignal instanceof AbortSignal,'write did not get a cancellation signal')
  assert.equal(observedSignal.aborted,true)
  assert.equal(observedRetry,false)
  assert.deepEqual(await request,{redirect:location+'?draftUnconfirmed=1'})
  assert.deepEqual(fixtureData.changes,[['update','admin_financial_documents',{[field]:value},[['id',doc],['status','draft']]]])
 }
})

test('Worker invoice create and edits calculate real due dates without writing invalid years',async()=>{
 for(const operation of ['createDraft','updateInvoiceDates','updateDraftCounterparty'])
 for(const [issueDate,terms,due] of [
  ['0000-01-01',0,null],['2029-02-29',10,null],['9999-12-31',1,null],
  ['9999-12-31',0,'9999-12-31'],['2028-02-28',2,'2028-03-01'],
 ]){
  const f=fixture({issueDate,terms,writeResult:({payload})=>({data:[{id:payload.id??doc}],error:null})})
  assert.deepEqual(await run(f,operation,{kind:'sales_invoice',document_id:doc,counterparty_id:party,net_amount:'10',
   tax_amount:'0',issue_date:issueDate,use_payment_terms:'on'}),{redirect:base+(due===null?'?error=1':'')})
  assert.deepEqual(f.changes.map(([, ,payload])=>payload.due_date),due===null?[]:[due],operation+' '+issueDate+' + '+terms)
 }
})

test('payment reminder drafts and approvals stop before reading the ledger when the invoice reply is invalid',async()=>{
 for(const option of [{invoiceRowId:key(20),settlementRowId:doc},{dueDate:'2020-02-31'},{dueDate:'0000-01-01'}]){
  for(const [action,form] of [
   ['createPaymentReminder',{document_id:doc,recipient_email:'fixture@example.invalid',subject:'Fixture reminder',body:'Fixture body'}],
   ['updatePaymentReminder',{reminder_id:key(9),expected_revision:'2',status:'approved'}],
  ]){
   const f=fixture({status:'issued',dueDate:'2020-03-29',...option})
   assert.deepEqual(await run(f,action,form),{redirect:base+'?error=1'})
   assert.deepEqual(f.reads.filter(r=>r[0]==='admin_financial_documents'),[
    ['admin_financial_documents',[['id',doc]]],
   ])
   assert.equal(f.reads.some(r=>r[0]==='admin_financial_payments'),false)
   assert.deepEqual(f.changes,[])
  }
 }
})

for(const [action,values] of [
 ['updateInvoiceDates',{issue_date:'2028-02-28',use_payment_terms:'on'}],
 ['updateDraftCounterparty',{counterparty_id:party,use_payment_terms:'on'}],
]){
 test(action+' cancels the transport, does not retry and does not report a late save as confirmed',async()=>{
  const cancel=new AbortController()
  let enter,release,writeSignal,retryEnabled
  const started=new Promise(resolve=>{enter=resolve})
  const f=fixture({writeResult:details=>{
   writeSignal=details.signal
   retryEnabled=details.retryEnabled
   return new Promise(resolve=>{release=resolve;enter()})
  }})
  const saving=run(f,action,{document_id:doc,...values},200,cancel.signal)
  await started
  cancel.abort()
  let timeout
  const result=await Promise.race([saving,new Promise(resolve=>{timeout=setTimeout(()=>resolve('hung'),100)})])
  clearTimeout(timeout)
  release({data:[{id:doc}],error:null})
  await saving
  assert.deepEqual(result,{redirect:base+'?draftUnconfirmed=1'})
  assert.equal(writeSignal?.aborted,true)
  assert.equal(retryEnabled,false)
  assert.equal(f.changes.length,1)
 })
}

for(const [action,form,unconfirmed] of [
 ['createCounterparty',{name:'Fixture',kind:'customer'},'?contactUnconfirmed=1'],
 ['updateCounterparty',{counterparty_id:party,name:'Fixture',kind:'supplier'},'?contactUnconfirmed=1'],
 ['createDraft',{kind:'quote',net_amount:'10',tax_amount:'0'},'?draftUnconfirmed=1'],
 ['addInvoiceLine',{document_id:doc,description:'Fixture',quantity:'1',unit_price:'10',vat_rate:'0'},'?draftUnconfirmed=1'],
 ['updateInvoiceLine',{document_id:doc,line_id:line,description:'Fixture',quantity:'1',unit_price:'10',vat_rate:'0'},'?draftUnconfirmed=1'],
 ['removeInvoiceLine',{document_id:doc,line_id:line},'?draftUnconfirmed=1'],
]){
 test(action+' cancels the submitted transport and never trusts a late receipt',async()=>{
  const controller=new AbortController(),started=Promise.withResolvers(),release=Promise.withResolvers()
  const f=fixture({writeResult(details){
   started.resolve(details)
   return release.promise.then(()=>({data:[{id:details.payload?.id??line}],error:null}))
  }})
  const request=run(f,action,form,200,controller.signal)
  try{
   const transport=await Promise.race([started.promise,request.then(result=>{assert.fail(JSON.stringify(result))})])
   assert.equal(transport.retryEnabled,false)
   assert.ok(transport.signal instanceof AbortSignal)
   controller.abort()
   assert.deepEqual(await request,{redirect:base+unconfirmed})
   assert.equal(transport.signal.aborted,true)
  }finally{release.resolve();await request.catch(()=>{})}
  assert.equal(f.changes.length,1)
 })
}

test('closing a keyed draft submission aborts the write without a late success or background receipt read',async()=>{
 const controller=new AbortController(),started=Promise.withResolvers(),release=Promise.withResolvers()
 const finance_draft_attempt='34faaede-e4db-48ad-95df-5f6319657d72'
 const f=fixture({writeResult(details){
  started.resolve(details)
  return release.promise.then(()=>({data:[{id:finance_draft_attempt}],error:null}))
 }})
 const pending=run(f,'createDraft',{kind:'quote',net_amount:'10',tax_amount:'0',finance_draft_attempt},200,controller.signal)
 try{
  const {signal,retryEnabled}=await started.promise
  assert.equal(retryEnabled,false)
  controller.abort()
  assert.equal(signal.aborted,true)
  assert.deepEqual(await pending,{value:['value','unconfirmed'],refresh:false})
 }finally{release.resolve();await pending.catch(()=>{})}
 assert.equal(f.changes.length,1)
 assert.deepEqual(f.reads,[])
})

for(const scope of ['upt_is_admin','upt_my_portal_assignments'])for(const disconnect of [false,true]){
 test((disconnect?'an interrupted ':'an expired ')+scope+' check cannot start saving a finance contact',async t=>{
  if(!disconnect)t.mock.timers.enable({apis:['setTimeout']})
  const controller=new AbortController(),started=Promise.withResolvers(),release=Promise.withResolvers()
  const f=fixture(), original=f.db.rpc, calls=[]
  let signal,retries
  f.db.rpc=(name,args)=>{
   calls.push(name)
   if(name===scope)return {
    retry(value){retries=value;return this},
    abortSignal(value){signal=value;return this},
    then(resolve,reject){
     started.resolve()
     return release.promise.then(()=>({data:scope==='upt_is_admin'?true:[
      {portal:'administration', role:'administrative_staff', approved:true, revoked_at:null},
     ],error:null})).then(resolve,reject)
    }
   }
   if(name==='upt_is_admin')return Promise.resolve({data:false,error:null})
   return original(name,args)
  }
  const done=run(f,'createCounterparty',{admin_finance_workspace:scope==='upt_is_admin'?'admin':'office',name:'Fixture',kind:'customer'},422,controller.signal)
  try{
   await started.promise
   assert.equal(retries,false)
   assert.ok(signal instanceof AbortSignal)
   if(disconnect)controller.abort()
   else t.mock.timers.tick(3500)
   assert.equal(signal.aborted,true)
   assert.equal((await done).code,'action_failed')
  }finally{release.resolve();await done.catch(()=>{})}
  assert.deepEqual(f.changes,[])
  assert.deepEqual(f.reads,[])
  assert.equal(calls.at(-1),scope)
 })
}

test('Worker rejects ambiguous invoice identifiers, invalid line numbers and binary values without a draft read',async()=>{
 const fields={document_id:doc,line_id:line,description:'Fixture line',quantity:'2',unit_price:'5.00',vat_rate:'21'}
 for(const operation of ['addInvoiceLine','updateInvoiceLine','removeInvoiceLine'])
 for(const [workspace,path] of [['admin',base],['office','/portals/administration/finance']])
 for(const key of [
  'document_id',...(operation==='addInvoiceLine'?[]:['line_id']),
  ...(operation==='removeInvoiceLine'?[]:['description','quantity','unit_price','vat_rate']),
 ]){
  const f=fixture()
  const id='app/(app)/portals/administration/finance/page.tsx#'+operation
  const form=new FormData()
  for(const [name,value] of Object.entries({admin_finance_workspace:workspace,...fields}))form.set(name,value)
  form.append(key,fields[key])
  const body=new FormData();body.set('_id',id);body.set('_args',JSON.stringify(encode([form],body)))
  const result=await finalFinanceResponse(new Request(origin+'/api/migration/actions',{method:'POST',
   headers:{Origin:origin,'Sec-Fetch-Site':'same-origin'},body}),f.db,id)
  assert.deepEqual(await result.json(),{redirect:path+'?error=1'},key)
  assert.deepEqual(f.reads,[],key)
  assert.deepEqual(f.changes,[],key)
 }
 for(const fieldsToAdd of [{quantity:'1.2345'},{description:new File(['Fixture'],'line.txt')},{line_id:'not-a-line'}]){
  const f=fixture()
  assert.deepEqual(await run(f,'updateInvoiceLine',{...fields,...fieldsToAdd}),{redirect:base+'?error=1'})
  assert.deepEqual(f.reads,[])
  assert.deepEqual(f.changes,[])
 }
})

test('finance draft does not choose between duplicate invoice inputs or read references before rejection',async()=>{
 const baseFields={kind:'quote',net_amount:'10',tax_amount:'0',event_id:'',notes:''}
 for(const [key,value] of [
  ['kind',['quote','credit_note']],['net_amount',['10','20']],['tax_amount',['0','1']],
  ['issue_date',['2026-01-02','2026-01-03']],['due_date',['2026-09-10','2026-10-10']],
  ['event_id',['',doc]],['counterparty_id',['',doc]],['original_invoice_id',['',doc]],
  ['document_number',['First','Second']],['notes',['First','Second']],
  ['notes',new File(['test'],'draft.txt')],['finance_draft_attempt',[doc,doc]],
 ]){
  const f=fixture()
  const response=await run(f,'createDraft',{...baseFields,[key]:value})
  if(key==='finance_draft_attempt')assert.deepEqual(response,{value:['value','rejected'],refresh:false})
  else assert.deepEqual(response,{redirect:base+'?error=1'},key)
  assert.deepEqual(f.changes,[],key)
  assert.deepEqual(f.reads,[],key)
 }
 const fixed=fixture({writeResult:({payload})=>({data:[{id:payload.id}],error:null})})
 assert.deepEqual(await run(fixed,'createDraft',baseFields),{redirect:base})
 assert.equal(fixed.changes.length,1)
})

test('never updates an invoice from conflicting edit controls and accepts the corrected edit',async()=>{
 for(const [action,field,conflicting,valid] of [
  ['updateDraftNotes','notes',['first','second'],''],
  ['updateDraftDocumentNumber','document_number',[new File(['a'],'a.txt')],'TEST-01'],
  ['updateDraftCounterparty','counterparty_id',[party,event],party],
  ['updateInvoiceDates','use_payment_terms',['on','off'],'on'],
  ['updateInvoiceDates','due_date',['2028-03-29','2028-04-29'],'2028-03-29'],
 ]){
  const f=fixture()
  const dates=action==='updateInvoiceDates'?{issue_date:'2028-02-28'}:{}
  const fields={document_id:doc,...dates}
  assert.deepEqual(await run(f,action,{...fields,[field]:conflicting}),{redirect:base+'?error=1'},action)
  assert.deepEqual(await run(f,action,{...fields,[field]:valid,document_id:[doc,event]}),{redirect:base+'?error=1'},action)
  assert.deepEqual(f.reads,[],action)
  assert.deepEqual(f.changes,[],action)
  assert.deepEqual(await run(f,action,{...fields,[field]:valid}),{redirect:base},action)
  assert.equal(f.changes.length,1,action)
  assert.deepEqual(f.changes[0][3],[['id',doc],['status','draft'],...(field==='use_payment_terms'?[['kind','sales_invoice'],['counterparty_id',party]]:[])],action)
  if(field==='notes')assert.equal(f.changes[0][2].notes,null,'intentional clear is still possible')
 }
})

test('Worker never applies terms calculated from a draft dependency changed in another tab',async()=>{
 for(const [operation,fields,dependency,changedValue] of [
  ['updateInvoiceDates',{issue_date:'2028-02-28'},'counterparty_id',event],
  ['updateDraftCounterparty',{counterparty_id:party},'issue_date','2028-03-01'],
 ])for(const workspace of ['office','admin'])for(const changed of ['before','after','no']){
  const common={id:doc,status:'draft',kind:'sales_invoice',counterparty_id:party,issue_date:'2028-02-28'}
  const record={...common,...(changed==='before'?{[dependency]:changedValue}:changed==='after'?{kind:'quote'}:{})}
  let applied=0
  const f=fixture({writeResult:({filters})=>{
   assert.deepEqual(filters,[['id',doc],['status','draft'],['kind','sales_invoice'],[dependency,common[dependency]]])
   if(!filters.every(([field,value])=>record[field]===value))return {data:[],error:null}
   applied++
   return {data:[{id:doc}],error:null}
  }})
  const base=workspace==='admin'?'/admin/management/finance':'/portals/administration/finance'
  assert.deepEqual(await run(f,operation,{document_id:doc,...fields,use_payment_terms:'on',admin_finance_workspace:workspace}),
   {redirect:base+(changed==='no'?'':'?draftUnconfirmed=1')})
  assert.equal(applied,changed==='no'?1:0)
  assert.equal(f.changes.length,1)
 }
})

test('Worker draft invoices distinguish selectable parties, automatic payment terms, and an explicit due date',async()=>{
 const saved=({payload})=>({data:[{id:payload.id}],error:null})
 const fields={event_id:event,counterparty_id:party,issue_date:'2028-02-28',net_amount:'19.99',tax_amount:'4.20'}
 for(const kind of ['sales_invoice','purchase_invoice']){
  for(const partyKind of ['customer','supplier','both']){
   const eligible=partyKind==='both'||partyKind===(kind==='sales_invoice'?'customer':'supplier')
   const f=fixture({partyKind,terms:0,writeResult:saved})
   const result=await run(f,'createDraft',{...fields,kind})
   assert.deepEqual(result,{redirect:base+(eligible?'':'?error=1')})
   assert.deepEqual(f.reads,[['events',[['id',event]]],['admin_counterparties',[['id',party]]]])
   assert.equal(f.changes.length,eligible?1:0)
   if(eligible)assert.deepEqual(
    [f.changes[0][2].event_id,f.changes[0][2].counterparty_id,f.changes[0][2].due_date],
    [event,party,'2028-02-28'])
  }
 }
 for(const [kind,terms,issueDate,explicit,expected] of [
  ['sales_invoice',30,'2028-02-28','','2028-03-29'],
  ['sales_invoice',1,'2028-02-28','','2028-02-29'],
  ['sales_invoice',1,'2029-02-28','','2029-03-01'],
  ['sales_invoice',365,'2028-02-28','','2029-02-27'],
  ['sales_invoice',null,'2028-02-28','',null],
  ['sales_invoice',30,'2028-02-28','2028-03-15','2028-03-15'],
  ['sales_invoice',30,'2028-02-28','2028-02-28','2028-02-28'],
  ['sales_invoice',30,'','',null],
  ['purchase_invoice',1,'2028-02-28','','2028-02-29'],
  ['purchase_invoice',0,'2028-02-28','2028-03-02','2028-03-02'],
  ['purchase_invoice',null,'2028-02-28','',null],
  ['quote',30,'2028-02-28','',null],
  ['expense',30,'2028-02-28','',null],
  ['quote',30,'2028-02-28','2028-03-05','2028-03-05'],
 ]){
  const f=fixture({terms,partyKind:'both',writeResult:saved})
  assert.deepEqual(await run(f,'createDraft',{...fields,kind,issue_date:issueDate,due_date:explicit}),{redirect:base})
  assert.equal(f.changes.length,1)
  assert.deepEqual(f.changes[0][2],{id:f.changes[0][2].id,kind,document_number:null,net_amount:19.99,tax_amount:4.2,
   event_id:event,notes:null,status:'draft',currency:'EUR',counterparty_id:party,issue_date:issueDate||null,
   due_date:expected,original_invoice_id:null})
 }
 for(const fields of [
  {kind:'sales_invoice',event_id:'',counterparty_id:''},
  {kind:'purchase_invoice',event_id:'',counterparty_id:'',issue_date:'2028-02-29'},
 ]){
  const f=fixture({writeResult:saved})
  assert.deepEqual(await run(f,'createDraft',{net_amount:'0',tax_amount:'0',...fields}),{redirect:base})
  assert.deepEqual(f.reads,[])
  assert.equal(f.changes.length,1)
  assert.deepEqual([f.changes[0][2].event_id,f.changes[0][2].counterparty_id,f.changes[0][2].due_date],[null,null,null])
 }
})

test('native payment rejects ambiguous or uploaded form controls without consulting the ledger in either workspace',async t=>{
 const fields={document_id:doc,payment_id:payment,amount:'50.00',paid_on:'2028-02-29',bank_reference:'Fixture settlement'}
 const alternatives={document_id:line,payment_id:line,amount:'49.99',paid_on:'2028-03-01',bank_reference:'Other reference'}
 for(const [workspace,path] of [['admin',base],['office','/portals/administration/finance']]){
  for(const [field,other] of Object.entries({...alternatives,admin_finance_workspace:workspace==='admin'?'office':'admin'}))for(const [kind,value] of [
   ['conflicting',[fields[field]??workspace,other]],['duplicate',[fields[field]??workspace,fields[field]??workspace]],['non-text',new File(['fixture'],'not-a-field.txt')],
  ])await t.test(workspace+' '+field+' '+kind,async()=>{
   const f=fixture({status:'issued',paymentReads:[{id:payment,document_id:doc,amount:'50.00',paid_on:fields.paid_on,bank_reference:fields.bank_reference}]})
   const result=await run(f,'recordFinancialPayment',{...fields,admin_finance_workspace:workspace,[field]:value})
   assert.deepEqual(result,{redirect:(field==='admin_finance_workspace'&&kind==='non-text'?'/portals/administration/finance':path)+'?error=1'})
   assert.deepEqual(f.reads,[])
   assert.deepEqual(f.changes,[])
  })
 }
})
