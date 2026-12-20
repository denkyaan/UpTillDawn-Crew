import test from 'node:test'
import assert from 'node:assert/strict'
import {encode} from '../../lib/migration/wire.ts'
import {finalFinanceResponse} from '../src/api/native-final-finance-actions.ts'

const key=n=>'71000000-0000-4000-8000-'+String(n).padStart(12,'0')
const [actor,doc,party,payment,reminder]=[1,2,3,4,5].map(key)
const origin='https://fixture.invalid'
const portal='/portals/administration/finance'
const admin='/admin/management/finance'
const ok=data=>({data,error:null})
function fixture({partyKind='supplier',payments=[],noLedger=false,writeCode,documentStatus='draft'}={}){
 const reads=[],writes=[]
 const seenPayments=[...payments]
 const db={
  auth:{getUser:async()=>ok({user:{id:actor}})},
  rpc:async(name)=>{
   if(name==='upt_current_session_context')return ok([{id:actor,approved:true,account_blocked:false,is_owner:false,
    role:'admin',effective_role:'admin'}])
   assert.equal(name,'upt_is_admin')
   return ok(true)
  },
  from(table){
   let columns,action,patch
   const filters=[]
   const exec=()=>{
    if(action){
     writes.push({action,table,patch,filters})
     return writeCode?{data:null,error:{code:writeCode}}:ok([{id:doc}])
    }
    reads.push({table,columns,filters})
    if(table==='admin_counterparties')return ok({id:party,kind:partyKind,payment_terms_days:2})
    if(table==='admin_financial_documents'&&columns==='id,kind,status,gross_amount'&&noLedger)
     throw Error('fixture ledger unavailable')
    if(table==='admin_financial_documents'){
     assert.deepEqual(filters,[['eq','id',doc]])
     return ok({id:doc,kind:'purchase_invoice',status:documentStatus,counterparty_id:party,
      issue_date:'2028-02-28',due_date:'2028-03-01',gross_amount:'20.00'})
    }
    if(table==='admin_financial_payments'){
     assert.equal(columns,'id,document_id,amount,paid_on,bank_reference')
     assert.deepEqual(filters,[['eq','id',payment]])
     return ok(seenPayments.shift()??null)
    }
    assert.fail('Unexpected fixture table '+table)
   }
   const q={
    select(value){columns=value;return q},
    eq(...args){filters.push(['eq',...args]);return q},
    in(...args){filters.push(['in',...args]);return q},
    limit(){return q},
    retry(value){assert.equal(value,false);return q},
    abortSignal(signal){assert.ok(signal instanceof AbortSignal);return q},
    update(value){action='update';patch=value;return q},
    insert(value){action='insert';patch=value;return q},
    async maybeSingle(){return exec()},
    then(resolve,reject){return Promise.resolve().then(exec).then(resolve,reject)},
   }
   return q
  },
 }
 return {db,reads,writes}
}
async function invoke(f,operation,entries={},workspace='office'){
 const id='app/(app)/portals/administration/finance/page.tsx#'+operation
 const form=new FormData()
 for(const [key,value] of Object.entries({admin_finance_workspace:workspace,document_id:doc,...entries}))form.set(key,value)
 const body=new FormData()
 body.set('_id',id);body.set('_args',JSON.stringify(encode([form],body)))
 const result=await finalFinanceResponse(new Request(origin+'/api/migration/actions',{
  method:'POST',headers:{Origin:origin,'Sec-Fetch-Site':'same-origin'},body,
 }),f.db,id)
 assert.equal(result.status,200)
 return result.json()
}

test('saving blank optional invoice fields clears only those fields and does not invent a payment due date',async()=>{
 for(const [workspace,path] of [['admin',admin],['office',portal]]){
  for(const [operation,fields,patch] of [
   ['updateDraftCounterparty',{counterparty_id:''},{counterparty_id:null}],
   ['updateInvoiceDates',{issue_date:'',due_date:''},{issue_date:null,due_date:null}],
   ['updateInvoiceDates',{issue_date:'2028-02-28',due_date:''},{issue_date:'2028-02-28',due_date:null}],
  ]){
   const f=fixture()
   assert.deepEqual(await invoke(f,operation,fields,workspace),{redirect:path})
   assert.deepEqual(f.writes,[{action:'update',table:'admin_financial_documents',patch,filters:[['eq','id',doc],['eq','status','draft']]}])
   assert.equal(f.reads.some(query=>query.table==='admin_counterparties'),false)
  }
  for(const partyKind of ['customer','supplier']){
   const f=fixture({partyKind})
   const result=await invoke(f,'updateInvoiceDates',{issue_date:'2028-02-28',use_payment_terms:'on'},workspace)
   assert.deepEqual(result,{redirect:path+(partyKind==='customer'?'?error=1':'')})
   if(partyKind==='supplier'){
    assert.deepEqual(f.writes[0].patch,{issue_date:'2028-02-28',due_date:'2028-03-01'})
    assert.deepEqual(f.writes[0].filters,[['eq','id',doc],['eq','status','draft'],['eq','kind','purchase_invoice'],['eq','counterparty_id',party]])
   }else assert.deepEqual(f.writes,[])
  }
 }
})

test('interrupted invoice ledger uses only the existing exact payment receipt and never posts a second ledger entry',async()=>{
 const input={payment_id:payment,amount:'12.50',paid_on:'2028-02-29',bank_reference:'Fixture reference'}
 const receipt={id:payment,document_id:doc,amount:'12.50',paid_on:'2028-02-29',bank_reference:'Fixture reference'}
 for(const [workspace,path] of [['admin',admin],['office',portal]])for(const [observed,warning] of [
  [receipt,''],[null,'?paymentUnconfirmed=1'],[{...receipt,amount:'12.51'},'?error=1'],
 ]){
  const f=fixture({documentStatus:'issued',noLedger:true,payments:[null,observed]})
  assert.deepEqual(await invoke(f,'recordFinancialPayment',input,workspace),{redirect:path+warning})
  assert.deepEqual(f.writes,[])
  assert.equal(f.reads.filter(row=>row.columns==='id,document_id,amount,paid_on,bank_reference').length,2)
  assert.equal(f.reads.filter(row=>row.columns==='id,kind,status,gross_amount').length,1)
 }
})

test('a known reminder validation error never masquerades as a successful draft or queues a delivery',async()=>{
 const f=fixture({writeCode:'23514'})
 const result=await invoke(f,'editPaymentReminderDraft',{
  reminder_id:reminder,expected_revision:'2',recipient_email:'fixture@example.invalid',
  subject:'Fixture reminder',body:'Local workflow fixture',
 })
 assert.deepEqual(result,{redirect:portal+'?error=1'})
 assert.deepEqual(f.writes,[{action:'update',table:'admin_payment_reminders',
  patch:{recipient_email:'fixture@example.invalid',subject:'Fixture reminder',body:'Local workflow fixture'},
  filters:[['eq','id',reminder],['eq','status','draft'],['eq','revision',2]]}])
 assert.deepEqual(f.reads,[])
})
