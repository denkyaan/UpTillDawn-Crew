import test from 'node:test'
import assert from 'node:assert/strict'
import {encode} from '../../lib/migration/wire.ts'
import {finalFinanceResponse} from '../src/api/native-final-finance-actions.ts'

const key=n=>'71000000-0000-4000-8000-'+String(n).padStart(12,'0')
const [actor,doc,party,event,line]=Array.from({length:5},(_,i)=>key(i+1))
const base='/admin/management/finance'
const origin='https://fixture.invalid'
function fixture({kind='sales_invoice',status='draft',terms=30,partyKind='customer',paymentCount=1,credited='20.00',dueDate='2028-03-29'}={}){
 const changes=[],reads=[]
 const db={
  auth:{getUser:async()=>({data:{user:{id:actor}},error:null})},
  rpc:async(name)=>{
   if(name==='upt_current_session_context')return {data:[{id:actor,effective_role:'admin',role:'admin',approved:true,account_blocked:false,is_owner:false}],error:null}
   if(name==='upt_is_admin')return {data:true,error:null}
   assert.fail('Unexpected RPC: '+name)
  },
  from(table){
   let action='read',payload,filters=[],select=''
   const q={
    select(value){select=value;return q},
    eq(k,v){filters.push([k,v]);return q},
    in(k,v){filters.push([k,v]);return q},
    limit:()=>q,order:()=>q,
    update(value){action='update';payload=value;return q},
    insert(value){action='insert';payload=value;return q},
    delete(){action='delete';return q},
    maybeSingle:async()=>{
     reads.push([table,filters])
     const data={
      admin_financial_documents:{id:doc,kind,status,issue_date:'2028-02-28',counterparty_id:party,gross_amount:'100.00',due_date:dueDate},
      admin_counterparties:{id:party,kind:partyKind,payment_terms_days:terms},
      events:{id:event}
     }[table]
     assert.ok(data,table)
     return {data,error:null}
    },
    then(resolve,reject){
     if(action!=='read'){
      changes.push([action,table,payload,filters])
      return Promise.resolve({data:[{id:doc}],error:null}).then(resolve,reject)
     }
     reads.push([table,filters])
     const data=table==='admin_payment_reminders'?[]:table==='admin_financial_payments'?[{amount:'30.00'}]:
      table==='admin_financial_documents'&&select==='gross_amount'?[{gross_amount:credited}]:[]
     return Promise.resolve({data,count:table==='admin_financial_payments'?paymentCount:data.length,error:null}).then(resolve,reject)
    }
   };return q
  }
 }
 return {db,changes,reads}
}
async function run(f,action,fields){
 const id='app/(app)/portals/administration/finance/page.tsx#'+action
 const form=new FormData()
 for(const [key,value] of Object.entries({admin_finance_workspace:'admin',...fields}))form.set(key,value)
 const body=new FormData();body.set('_id',id);body.set('_args',JSON.stringify(encode([form],body)))
 const result=await finalFinanceResponse(new Request(origin+'/api/migration/actions',{method:'POST',
  headers:{Origin:origin,'Sec-Fetch-Site':'same-origin'},body}),f.db,id)
 assert.equal(result.status,200)
 return result.json()
}
test('draft due date uses the linked counterparty terms across a leap day, in the same workspace',async()=>{
 const f=fixture()
 assert.deepEqual(await run(f,'updateInvoiceDates',{document_id:doc,issue_date:'2028-02-28',use_payment_terms:'on'}),{redirect:base})
 assert.deepEqual(f.changes,[['update','admin_financial_documents',{issue_date:'2028-02-28',due_date:'2028-03-29'},[['id',doc],['status','draft']]]])
 const invalid=fixture({terms:366})
 assert.deepEqual(await run(invalid,'updateInvoiceDates',{document_id:doc,issue_date:'2028-02-28',use_payment_terms:'on'}),{redirect:base+'?error=1'})
 assert.deepEqual(invalid.changes,[])
})
test('new credit note is tied to an eligible original invoice, never a draft or quote',async()=>{
 const fields={kind:'credit_note',original_invoice_id:doc,net_amount:'10.00',tax_amount:'2.10',event_id:event}
 const good=fixture({status:'issued'})
 assert.deepEqual(await run(good,'createDraft',fields),{redirect:base})
 assert.deepEqual(good.changes,[['insert','admin_financial_documents',{kind:'credit_note',document_number:null,net_amount:10,tax_amount:2.1,event_id:event,notes:null,status:'draft',currency:'EUR',counterparty_id:null,issue_date:null,due_date:null,original_invoice_id:doc},[]]])
 for(const bad of [{status:'draft'},{status:'issued',kind:'quote'}]){
  const f=fixture(bad)
  assert.deepEqual(await run(f,'createDraft',fields),{redirect:base+'?error=1'})
  assert.deepEqual(f.changes,[])
 }
})
test('invoice line removal uses both line and draft document, never an issued invoice',async()=>{
 const fields={document_id:doc,line_id:line},f=fixture()
 assert.deepEqual(await run(f,'removeInvoiceLine',fields),{redirect:base})
 assert.deepEqual(f.changes,[['delete','admin_financial_lines',undefined,[['id',line],['document_id',doc]]]])
 const issued=fixture({status:'issued'})
 assert.deepEqual(await run(issued,'removeInvoiceLine',fields),{redirect:base+'?error=1'})
 assert.deepEqual(issued.changes,[])
})

test('an overdue reminder stays a draft and incomplete or fully credited balances prevent drafting',async()=>{
 const fields={document_id:doc,recipient_email:'fixture@example.invalid',subject:'Fixture reminder',body:'Review the outstanding invoice.'}
 const f=fixture({status:'issued',dueDate:'2020-03-29'})
 assert.deepEqual(await run(f,'createPaymentReminder',fields),{redirect:base})
 assert.deepEqual(f.changes,[['insert','admin_payment_reminders',{document_id:doc,reminder_number:1,recipient_email:fields.recipient_email,subject:fields.subject,body:fields.body,status:'draft'},[]]])
 for(const bad of [{paymentCount:2},{credited:'70.00'}]){
  const rejected=fixture({status:'issued',dueDate:'2020-03-29',...bad})
  assert.deepEqual(await run(rejected,'createPaymentReminder',fields),{redirect:base+'?error=1'})
  assert.deepEqual(rejected.changes,[])
 }
})
