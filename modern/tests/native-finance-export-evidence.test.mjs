import test from 'node:test'
import assert from 'node:assert/strict'
import {nativeFinanceExportResponse} from '../src/api/native-finance-export.ts'

const signed={id:'fixture-admin',role:'admin',effective_role:null,approved:true,account_blocked:false,is_owner:false}
const invoice={id:'inv',kind:'sales_invoice',document_number:'Fixture invoice',status:'issued',
 currency:'EUR',gross_amount:'20.00',due_date:'2026-01-01',issue_date:'2025-12-01',original_invoice_id:null}
const credit={...invoice,id:'credit',kind:'credit_note',document_number:'Fixture credit',gross_amount:'2.25',original_invoice_id:'inv'}
const payment={id:'pay',document_id:'inv',amount:'7.50'}
const docTable='admin_financial_documents',paymentTable='admin_financial_payments'
const result=(data,count=data?.length??0,error=null)=>({data,count,error})
const big='9999999999999.99'
const documents=Array.from({length:500},(_,i)=>({...invoice,id:String(i).padStart(4,'0')}))
const payments=Array.from({length:500},(_,i)=>({...payment,id:String(i).padStart(4,'0')}))
const error={message:'local fixture'}

function database(options={}){
 const calls=[]
 const db={
  rpc:async name=>{assert.equal(name,'upt_my_portal_assignments');calls.push([name]);return options.assignment??{data:[],error:null}},
  from(table){
   assert.ok([docTable,paymentTable].includes(table))
   const fields=[]
   const query={select(_,settings){assert.deepEqual(settings,{count:'exact'});return query},
    order(field){fields.push(field);return query},
    range:async(start,end)=>{
     assert.equal(end-start,499)
     assert.deepEqual(fields,table===docTable?['id']:['document_id','id'])
     calls.push([table,start,end])
     return (table===docTable?options.docs:options.pay)?.(start)??(table===docTable?result([invoice]):result([]))
    }}
   return query
  }
 }
 return {db,calls}
}
const failures=[
 ['document read failed',503,'Financial documents unavailable',{docs:()=>result(null,0,error)}],
 ['no document count',503,'Document count unavailable',{docs:()=>result([],null)}],
 ['document total changed',409,'Document count changed during export',{docs:i=>i?result([],500):result(documents,501)}],
 ['document duplicate across pages',409,'Document pagination changed during export',{docs:i=>i?result([documents.at(-1)],501):result(documents,501)}],
 ['document limit',413,'Export exceeds 10000 documents; narrow the dataset before exporting',{docs:()=>result([],10001)}],
 ['incomplete document set',503,'Incomplete document export',{docs:()=>result([invoice],2)}],
 ['payment read failed',503,'Payments unavailable',{pay:()=>result(null,0,error)}],
 ['no payment count',503,'Payment count unavailable',{pay:()=>result([],null)}],
 ['payment total changed',409,'Payment count changed during export',{pay:i=>i?result([],500):result(payments,501)}],
 ['payment duplicate across pages',409,'Payment pagination changed during export',{pay:i=>i?result([payments.at(-1)],501):result(payments,501)}],
 ['payment limit',413,'Export exceeds 50000 payments; narrow the dataset before exporting',{pay:()=>result([],50001)}],
 ['incomplete payment set',503,'Incomplete payment export',{pay:()=>result([payment],2)}],
 ['payment on a missing document',409,'Payment references a missing document',{pay:()=>result([{...payment,document_id:'unknown'}])}],
 ['fractional payment cents',422,'Invalid payment amount in export',{pay:()=>result([{...payment,amount:'1.001'}])}],
 ['individual payment total overflow',422,'Payment total overflow',{pay:()=>result(Array.from({length:10},(_,i)=>({...payment,id:'p'+i,amount:big})))}],
 ['credit on missing invoice',409,'Credit note references a missing invoice',{docs:()=>result([credit])}],
 ['credit on wrong-currency invoice',422,'Credit note has an invalid original invoice',{docs:()=>result([credit,{...invoice,currency:'USD'}])}],
 ['negative credit',422,'Invalid credit note amount',{docs:()=>result([{...credit,gross_amount:'-2.00'},invoice])}],
 ['individual credit total overflow',422,'Credit note total overflow',{docs:()=>result([...Array.from({length:10},(_,i)=>({...credit,id:'c'+i,gross_amount:big})),invoice])}],
 ['invalid document amount',422,'Invalid financial amount in export',{docs:()=>result([{...invoice,gross_amount:null}])}],
 ['combined payment and credit overflow',422,'Financial settlement total overflow',{
  docs:()=>result([...Array.from({length:5},(_,i)=>({...credit,id:'c'+i,gross_amount:big})),invoice]),
  pay:()=>result(Array.from({length:5},(_,i)=>({...payment,id:'p'+i,amount:big}))),
 }],
]
for(const [name,status,message,options] of failures)test('finance export refuses partial CSV: '+name,async()=>{
 const {db}=database(options)
 const response=await nativeFinanceExportResponse(db,signed)
 assert.equal(response.status,status)
 assert.deepEqual(await response.json(),{error:message})
 assert.equal(response.headers.has('content-disposition'),false)
})

test('browsable finance export checks signed delegation before any data access',async()=>{
 for(const [identity,assignment,expectCall] of [
  [{...signed,approved:false},undefined,false],
  [{...signed,account_blocked:true},undefined,false],
  [{...signed,role:'staff'},result([],0,error),true],
  [{...signed,role:'staff'},result([{portal:'promotion',role:'promoter',approved:true,revoked_at:null}]),true],
 ]){
  const {db,calls}=database({assignment})
  assert.equal((await nativeFinanceExportResponse(db,identity)).status,403)
  assert.deepEqual(calls,expectCall?[['upt_my_portal_assignments']]:[])
 }
})

test('valid credit, exact fractional cash and empty datasets serialize privately with no writes',async()=>{
 const {db,calls}=database({docs:()=>result([credit,invoice]),pay:()=>result([payment])})
 const response=await nativeFinanceExportResponse(db,signed)
 assert.equal(response.status,200)
 assert.equal(response.headers.get('cache-control'),'private, no-store')
 assert.equal(response.headers.get('content-disposition'),'attachment; filename="administration-finance.csv"')
 assert.match(await response.text(),/"20\.00";"7\.50";"2\.25";"10\.25";"0\.00"/)
 assert.deepEqual(calls,[[docTable,0,499],[paymentTable,0,499]])
 const empty=await nativeFinanceExportResponse(database({docs:()=>result([])}).db,signed)
 assert.equal(empty.status,200)
 assert.equal((await empty.text()).trim().split(/\r?\n/).length,1)
})

test('a zero count without a JSON row array does not confirm an empty export',async()=>{
 const absent=database({assignment:result(null,0)})
 assert.equal((await nativeFinanceExportResponse(absent.db,{...signed,role:'staff'})).status,403)
 assert.deepEqual(absent.calls,[['upt_my_portal_assignments']])
 const missingDocuments=database({docs:()=>result(null,0)})
 const missingPayments=database({docs:()=>result([]),pay:()=>result(null,0)})
 for(const [fixture,expectedCalls] of [
  [missingDocuments,[[docTable,0,499]]],
  [missingPayments,[[docTable,0,499],[paymentTable,0,499]]],
 ]){
  const response=await nativeFinanceExportResponse(fixture.db,signed)
  assert.equal(response.status,503)
  assert.equal(response.headers.get('content-disposition'),null)
  assert.deepEqual(fixture.calls,expectedCalls)
 }
})

test('a fully paid invoice is marked settled without fabricating a balance',async()=>{
 const {db}=database({docs:()=>result([{...invoice,status:'paid'}]),pay:()=>result([{...payment,amount:'20.00'}])})
 const response=await nativeFinanceExportResponse(db,signed)
 assert.equal(response.status,200)
 assert.match(await response.text(),/"20\.00";"20\.00";"0\.00";"0\.00";"0\.00";"settled";""/)
})

test('delegated Administration exports continue across exact 500-row document and payment boundaries',async()=>{
 const later={...invoice,id:'0500',kind:'purchase_invoice',status:'draft',due_date:null}
 const ordinary={...invoice,id:'0501',kind:'quote',status:'draft'}
 const earlierPayments=documents.map(doc=>({...payment,id:doc.id,document_id:doc.id,amount:'1.00'}))
 const {db,calls}=database({
  assignment:result([{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]),
  docs:offset=>result(offset?[later,ordinary]:documents,502),
  pay:offset=>result(offset?[{...payment,id:'0500',document_id:'0500',amount:'7.50'}]:earlierPayments,501),
 })
 const response=await nativeFinanceExportResponse(db,{...signed,role:'staff'})
 assert.equal(response.status,200)
 const rows=(await response.text()).trim().split(/\r?\n/)
 assert.equal(rows.length,503)
 assert.match(rows[1],/"0000".*"20\.00";"1\.00";"0\.00";"19\.00"/)
 assert.match(rows[501],/"0500".*"7\.50";"0\.00";"12\.50";"0\.00";"needs_review";"unapproved_document_has_settlement"/)
 assert.match(rows[502],/"0501".*"not_applicable";""$/)
 assert.deepEqual(calls,[['upt_my_portal_assignments'],[docTable,0,499],[docTable,500,999],[paymentTable,0,499],[paymentTable,500,999]])
})

test('finance export does not continue reading after cancellation races a document response',async()=>{
 const abort=new AbortController()
 const cause=new Error('Cashier closed the export')
 let queries=0
 const db={
  from(table){
   assert.equal(++queries,1)
   assert.equal(table,docTable)
   return this
  },
  select(){return this},order(){return this},range(){return this},
  retry(value){assert.equal(value,false);return this},
  async abortSignal(signal){
   assert.equal(signal,abort.signal)
   assert.equal(signal.aborted,false)
   abort.abort(cause)
   return result([invoice])
  },
 }
 await assert.rejects(nativeFinanceExportResponse(db,signed,abort.signal),error=>error===cause)
 assert.equal(queries,1)
})

test('same-sized but reordered export pages do not provide a CSV or fetch payments',async()=>{
 const {db,calls}=database({
  docs:offset=>result(offset?[{...invoice,id:'0042-replaced'}]:documents,501),
  pay:()=>{throw new Error('inconsistent snapshot must stop before payment reads')},
 })
 const response=await nativeFinanceExportResponse(db,signed)
 assert.equal(response.status,409)
 assert.equal(response.headers.get('content-disposition'),null)
 assert.deepEqual(await response.json(),{error:'Document pagination changed during export'})
 assert.deepEqual(calls,[[docTable,0,499],[docTable,500,999]])
})

test('multiple credits are exact, and an unapproved credit cannot reduce the balance',async()=>{
 const {db}=database({
  docs:()=>result([
   {...credit,id:'credit-a',gross_amount:'1.25'},
   {...credit,id:'credit-b',gross_amount:'2.25',status:'issued'},
   {...credit,id:'credit-c',gross_amount:'6.25',status:'draft'},
   {...invoice,due_date:null},
  ]),
  pay:()=>result([payment]),
 })
 const response=await nativeFinanceExportResponse(db,signed)
 assert.equal(response.status,200)
 const row=(await response.text()).trim().split(/\r?\n/).at(-1)
 assert.match(row,/"20\.00";"7\.50";"3\.50";"9\.00";"0\.00";"no_due_date";""$/)
})

test('finance export preserves exact invoice aging cutoffs and distinguishes reconciliation problems from balances',async t=>{
 const today=new Date('2026-03-15T12:00:00Z')
 t.mock.timers.enable({apis:['Date'],now:today})
 const due=days=>new Date(today.getTime()-days*86400000).toISOString().slice(0,10)
 const variants=[
  ['due-today',due(0),'issued',null,'not_due','', '20.00','0.00'],
  ['due-tomorrow',due(-1),'issued',null,'not_due','', '20.00','0.00'],
  ['past-1',due(1),'issued',null,'overdue_1_30','', '20.00','0.00'],
  ['past-30',due(30),'issued',null,'overdue_1_30','', '20.00','0.00'],
  ['past-31',due(31),'issued',null,'overdue_31_60','', '20.00','0.00'],
  ['past-60',due(60),'issued',null,'overdue_31_60','', '20.00','0.00'],
  ['past-61',due(61),'issued',null,'overdue_61_plus','', '20.00','0.00'],
  ['missing-date',null,'issued',null,'no_due_date','', '20.00','0.00'],
  ['old-invalid-date','2026-02-29','issued',null,'no_due_date','', '20.00','0.00'],
  ['approved-fully-settled',due(2),'approved','20.00','settled','settled_but_not_marked_paid','0.00','0.00'],
  ['open-balance-marked-paid',due(62),'paid','19.99','overdue_61_plus','marked_paid_with_balance','0.01','0.00'],
  ['one-cent-overpayment',due(2),'paid','20.01','settled','overpayment','0.00','0.01'],
  ['void-settlement',due(1),'void','1.00','needs_review','void_document_has_settlement','19.00','0.00'],
  ['draft-settlement',due(1),'draft','1.00','needs_review','unapproved_document_has_settlement','19.00','0.00'],
 ]
 const ids=variants.map((_,i)=>String(i).padStart(4,'0'))
 const docs=variants.map(([name,due_date,status],i)=>({...invoice,id:ids[i],document_number:name,due_date,status}))
 const pay=variants.flatMap((row,i)=>row[3]?[{id:'p'+ids[i],document_id:ids[i],amount:row[3]}]:[])
 const f=database({docs:()=>result(docs),pay:()=>result(pay)})
 const res=await nativeFinanceExportResponse(f.db,signed)
 assert.equal(res.status,200)
 assert.equal(res.headers.get('cache-control'),'private, no-store')
 const lines=(await res.text()).trimEnd().split('\r\n')
 assert.equal(lines.length,variants.length+1)
 for(const [i,[name,,,,aging,issue,outstanding,overpayment]] of variants.entries()){
  assert.ok(lines[i+1].startsWith('"'+ids[i]+'";"'+name+'";'))
  assert.ok(lines[i+1].endsWith(';"'+outstanding+'";"'+overpayment+'";"'+aging+'";"'+issue+'"'),lines[i+1])
 }
 assert.deepEqual(f.calls,[[docTable,0,499],[paymentTable,0,499]])
})

test('finance export rejects incomplete ledger rows before continuing or offering a download',async()=>{
 for(const bad of [null,{...invoice,id:23},{...invoice,id:'  '}]){
  const {db,calls}=database({docs:()=>result([bad])})
  const response=await nativeFinanceExportResponse(db,signed)
  assert.equal(response.status,503)
  assert.deepEqual(await response.json(),{error:'Financial documents unavailable'})
  assert.equal(response.headers.get('content-disposition'),null)
  assert.deepEqual(calls,[[docTable,0,499]])
 }
 for(const bad of [null,{...payment,id:'  '},{...payment,document_id:null},{...payment,document_id:' '} ]){
  const {db,calls}=database({pay:()=>result([bad])})
  const response=await nativeFinanceExportResponse(db,signed)
  assert.equal(response.status,503)
  assert.deepEqual(await response.json(),{error:'Payments unavailable'})
  assert.equal(response.headers.get('content-disposition'),null)
  assert.deepEqual(calls,[[docTable,0,499],[paymentTable,0,499]])
 }
})
