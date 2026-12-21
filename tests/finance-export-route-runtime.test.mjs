import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {nativeFinanceExportResponse as main} from '../modern/src/api/native-finance-export.ts'

const source=new URL('../app/api/administration/finance/export/route.ts',import.meta.url).href
const hook=registerHooks({resolve(id,ctx,next){
 if(ctx.parentURL===source){
  if(id==='next/server')return next('next/server.js',ctx)
  if(id==='@/lib/supabase/crew-server')return {url:'data:text/javascript,export const createClient=async()=>globalThis.__financeFixture.db',shortCircuit:true}
  if(id==='@/lib/actions/auth')return {url:'data:text/javascript,export const getCurrentUser=async()=>globalThis.__financeFixture.actor',shortCircuit:true}
  if(id.startsWith('@/lib/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,ctx)
 }
 return next(id,ctx)
}})
const {GET:next}=await import(source).finally(()=>hook.deregister())

const docsTable='admin_financial_documents',paymentsTable='admin_financial_payments'
const user={id:'fixture-operator',role:'staff',approved:true,realIsAdmin:false,isOwner:false,account_blocked:false,is_owner:false}
const invoice={id:'invoice',kind:'sales_invoice',document_number:'Fictieve factuur',status:'issued',
 currency:'EUR',gross_amount:'20.00',due_date:null,issue_date:'2026-04-04',original_invoice_id:null}
const credit={...invoice,id:'credit',kind:'credit_note',status:'approved',gross_amount:'2.25',original_invoice_id:invoice.id}
const payment={id:'payment',document_id:invoice.id,amount:'7.50'}
const goodGrant={portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}
const result=(data,count=data?.length??0,error=null)=>({data,count,error})

async function request(runtime,{actor=user,grants=[goodGrant],documents=[invoice],payments=[],read}={}){
 const calls=[]
 const db={
  async rpc(name){
   calls.push(name)
   assert.equal(name,'upt_my_portal_assignments')
   return {data:grants,error:null}
  },
  from(table){
   assert.ok([docsTable,paymentsTable].includes(table))
   let order=[]
   const query={select(fields,options){
    assert.equal(options?.count,'exact')
    assert.match(fields,/\bid\b/)
    return query
   },order(field){order.push(field);return query},async range(start,end){
    assert.deepEqual(order,table===docsTable?['id']:['document_id','id'])
    assert.equal(end-start,499)
    calls.push([table,start,end])
    const list=table===docsTable?documents:payments
    return read?.(table,start,end,list)??result(list.slice(start,end+1),list.length)
   }}
   return query
  }
 }
 globalThis.__financeFixture={actor,db}
 try{return {res:runtime==='Main'?await main(db,actor):await next(new Request('https://finance.fixture.invalid/api/administration/finance/export')),calls}}
 finally{delete globalThis.__financeFixture}
}
async function rejected(res,status,error){
 assert.equal(res.status,status)
 assert.equal(res.headers.get('content-disposition'),null)
 assert.deepEqual(await res.json(),{error})
}

test('the original export abandons a stalled signed invoice snapshot rather than waiting or starting payments',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 const arrived=Promise.withResolvers(),reply=Promise.withResolvers()
 const reads=[]
 let appliedSignal
 const q={
  select:()=>q,order:()=>q,range:()=>q,then(resolve,reject){arrived.resolve();return reply.promise.then(resolve,reject)},
  retry(enabled){assert.equal(enabled,false);return q},
  abortSignal(signal){appliedSignal=signal;return q},
 }
 globalThis.__financeFixture={actor:{...user,role:'admin',realIsAdmin:true},db:{
  from(name){reads.push(name);return q},
 }}
 t.after(()=>{
  t.mock.timers.reset()
  delete globalThis.__financeFixture
 })
 const pending=next(new Request('https://finance.fixture.invalid/api/administration/finance/export'))
 await arrived.promise
 t.mock.timers.tick(27_000)
 const res=await Promise.race([pending,new Promise(resolve=>setImmediate(()=>resolve(null)))])
 assert.ok(res,'a stalled invoice page must not block the original export')
 await rejected(res,503,'Financial export temporarily unavailable')
 assert.equal(res.headers.get('cache-control'),'private, no-store')
 assert.equal(appliedSignal?.aborted,true)
 reply.resolve(result([invoice]))
 await new Promise(resolve=>setImmediate(resolve))
 assert.deepEqual(reads,[docsTable])
})

for(const runtime of ['Main','Next']){
 test(runtime+' exports normal complete data, credit and cash reconciliation privately',async()=>{
  const {res,calls}=await request(runtime,{documents:[credit,invoice],payments:[payment]})
  assert.equal(res.status,200)
  assert.equal(res.headers.get('cache-control'),'private, no-store')
  assert.equal(res.headers.get('content-disposition'),'attachment; filename="administration-finance.csv"')
  assert.equal(res.headers.get('x-content-type-options'),'nosniff')
  const rows=(await res.text()).trimEnd().split('\r\n')
  assert.equal(rows.length,3)
  assert.match(rows[1],/"not_applicable"/)
  assert.match(rows[2],/"20\.00";"7\.50";"2\.25";"10\.25";"0\.00";"no_due_date"/)
  assert.deepEqual(calls,['upt_my_portal_assignments',[docsTable,0,499],[paymentsTable,0,499]])
 })
 test(runtime+' marks an invalid invoice settlement for review instead of reporting it as settled',async()=>{
  for(const [status,issue] of [['review','unapproved_document_has_settlement'],['void','void_document_has_settlement']]){
   const {res,calls}=await request(runtime,{documents:[{...invoice,status}],payments:[{...payment,amount:'20.00'}]})
   assert.equal(res.status,200)
   assert.match(await res.text(),new RegExp('"20\\.00";"20\\.00";"0\\.00";"0\\.00";"0\\.00";"needs_review";"'+issue+'"'))
   assert.deepEqual(calls,['upt_my_portal_assignments',[docsTable,0,499],[paymentsTable,0,499]])
  }
 })
 test(runtime+' keeps exact cents in a high aggregate supported by the integer ledger',async()=>{
  const payments=Array.from({length:8},(_,index)=>({...payment,id:'fixture-payment-'+index,
   amount:index===7?'9999999999999.97':'9999999999999.99'}))
  const {res}=await request(runtime,{payments})
  assert.equal(res.status,200)
  assert.match(await res.text(),/"20\.00";"79999999999999\.90";"0\.00";"0\.00";"79999999999979\.90";"settled";"overpayment; settled_but_not_marked_paid"/)
 })
 test(runtime+' refuses an incomplete or changing page without downloading a partial ledger',async()=>{
  const documents=Array.from({length:501},(_,index)=>({...invoice,id:String(index).padStart(4,'0')}))
  for(const [response,status,message] of [
   [result([],501),503,'Incomplete document export'],
   [result([],500),409,'Document count changed during export'],
   [result([documents[499]],501),409,'Document pagination changed during export'],
  ]){
   const {res,calls}=await request(runtime,{documents,read:(table,start)=>table===docsTable&&start===500?response:undefined})
   await rejected(res,status,message)
   assert.deepEqual(calls,['upt_my_portal_assignments',[docsTable,0,499],[docsTable,500,999]])
  }
  const {res,calls}=await request(runtime,{documents})
  assert.equal((await res.text()).trimEnd().split('\r\n').length,502)
  assert.deepEqual(calls,['upt_my_portal_assignments',[docsTable,0,499],[docsTable,500,999],[paymentsTable,0,499]])
 })
 test(runtime+' stops immediately once an exact row count exceeds the export policy',async()=>{
  for(const [target,total,label] of [[docsTable,10001,'documents'],[paymentsTable,50001,'payments']]){
   const rows=Array.from({length:500},(_,index)=>({...((target===docsTable)?invoice:payment),id:String(index).padStart(6,'0')}))
   const {res,calls}=await request(runtime,{read:(table,start)=>table===target?
    start===0?result(rows,total):result(null,0,{message:'later page unavailable'}):undefined})
   const limit=total-1
   await rejected(res,413,'Export exceeds '+limit+' '+label+'; narrow the dataset before exporting')
   assert.deepEqual(calls,target===docsTable?['upt_my_portal_assignments',[docsTable,0,499]]:
    ['upt_my_portal_assignments',[docsTable,0,499],[paymentsTable,0,499]])
  }
 })
 test(runtime+' never reports an empty register for a missing invoice or payment list',async()=>{
  for(const [table,subject] of [[docsTable,'Document'],[paymentsTable,'Payment']]){
   const {res,calls}=await request(runtime,{read:name=>name===table?result([],-1):undefined})
   await rejected(res,503,subject+' count unavailable')
   assert.equal(calls.filter(item=>item[0]===table).length,1)
  }
  for(const [table,message] of [[docsTable,'Financial documents unavailable'],[paymentsTable,'Payments unavailable']]){
   for(const malformed of [null,{}]){
    const {res,calls}=await request(runtime,{read:name=>name===table?result(malformed,0):undefined})
    await rejected(res,503,message)
    assert.deepEqual(calls,table===docsTable?['upt_my_portal_assignments',[docsTable,0,499]]:
     ['upt_my_portal_assignments',[docsTable,0,499],[paymentsTable,0,499]])
   }
  }
 })
 test(runtime+' never reads invoices or cash rows if the assignment is revoked',async()=>{
  const {res,calls}=await request(runtime,{grants:[{...goodGrant,revoked_at:'2026-04-01T12:00:00Z'}]})
  await rejected(res,403,'Forbidden')
  assert.deepEqual(calls,['upt_my_portal_assignments'])
 })
 test(runtime+' rejects an unverifiable cash subtotal and unrelated credit notes',async()=>{
  const orphan=await request(runtime,{payments:[{...payment,document_id:'unknown-invoice'}]})
  await rejected(orphan.res,409,'Payment references a missing document')
  const wrongCurrency=await request(runtime,{documents:[{...credit,currency:'USD'},invoice]})
  await rejected(wrongCurrency.res,422,'Credit note has an invalid original invoice')
  const partial=await request(runtime,{read:table=>table===paymentsTable?result([payment],2):undefined})
  await rejected(partial.res,503,'Incomplete payment export')
  const duplicate=await request(runtime,{payments:[payment,payment]})
  await rejected(duplicate.res,409,'Payment pagination changed during export')
  const malformed=await request(runtime,{payments:[{...payment,amount:'1.001'}]})
  await rejected(malformed.res,422,'Invalid payment amount in export')
 })
}

test('expired Next session does not query any financial data',async()=>{
 const {res,calls}=await request('Next',{actor:null})
 await rejected(res,401,'Unauthorized')
 assert.deepEqual(calls,[])
})

for(const runtime of ['Main','Next']){
 for(const [name,options,message,reads] of [
  ['null financial document',{documents:[null]},'Financial documents unavailable',[docsTable]],
  ['non-text financial document ID',{documents:[{...invoice,id:1}]},'Financial documents unavailable',[docsTable]],
  ['null payment',{payments:[null]},'Payments unavailable',[docsTable,paymentsTable]],
  ['non-text payment ID',{payments:[{...payment,id:1}]},'Payments unavailable',[docsTable,paymentsTable]],
  ['non-text payment document ID',{payments:[{...payment,document_id:1}]},'Payments unavailable',[docsTable,paymentsTable]],
 ]){
  test(runtime+' refuses an unidentifiable '+name+' without starting a download',async()=>{
   const {res,calls}=await request(runtime,options)
   await rejected(res,503,message)
   assert.deepEqual(calls,['upt_my_portal_assignments',...reads.map(table=>[table,0,499])])
  })
 }
}

for(const runtime of ['Next','Main']){
 test(runtime+' report requires confirmed counts before exporting both empty and populated ledger pages',async()=>{
  for(const [table,message] of [[docsTable,'Document count unavailable'],[paymentsTable,'Payment count unavailable']]){
   for(const count of [null,1.5]){
    const {res,calls}=await request(runtime,{read:(name,_start,_end,list)=>name===table?result(list,count):undefined})
    await rejected(res,503,message)
    assert.deepEqual(calls,['upt_my_portal_assignments',[docsTable,0,499],...(table===paymentsTable?[[paymentsTable,0,499]]:[])])
   }
  }
  const empty=await request(runtime,{documents:[]})
  assert.equal(empty.res.status,200)
  assert.equal((await empty.res.text()).trimEnd().split('\r\n').length,1)
 })

 test(runtime+' report paginates 501 payments exactly and rejects a changing payment count',async()=>{
  const payments=Array.from({length:501},(_,i)=>({...payment,id:String(i).padStart(4,'0'),amount:'0.01'}))
  const expected=['upt_my_portal_assignments',[docsTable,0,499],[paymentsTable,0,499],[paymentsTable,500,999]]
  const mismatch=await request(runtime,{payments,read:(table,start)=>table===paymentsTable&&start===500?result([],500):undefined})
  await rejected(mismatch.res,409,'Payment count changed during export')
  assert.deepEqual(mismatch.calls,expected)
  const complete=await request(runtime,{payments})
  assert.equal(complete.res.status,200)
  assert.match(await complete.res.text(),/"20\.00";"5\.01";"0\.00";"14\.99"/)
  assert.deepEqual(complete.calls,expected)
 })

 test('Original over-limit report requests never return truncated downloads',async()=>{
  for(const [table,count,description] of [[docsTable,10001,'documents'],[paymentsTable,50001,'payments']]){
   const {res,calls}=await request(runtime,{read:name=>name===table?result([],count):undefined})
   await rejected(res,413,'Export exceeds '+(count-1)+' '+description+'; narrow the dataset before exporting')
   assert.deepEqual(calls,['upt_my_portal_assignments',[docsTable,0,499],...(table===paymentsTable?[[paymentsTable,0,499]]:[])])
  }
 })

 test(runtime+' report refuses absent original invoices and missing ledger money rather than presenting zero',async()=>{
  for(const original_invoice_id of [null,'previous-invoice']){
   const {res}=await request(runtime,{documents:[{...credit,original_invoice_id},invoice]})
   await rejected(res,409,'Credit note references a missing invoice')
  }
  const noCreditTotal=await request(runtime,{documents:[{...credit,gross_amount:null},invoice]})
  await rejected(noCreditTotal.res,422,'Invalid credit note amount')
  const noGross=await request(runtime,{documents:[{...invoice,gross_amount:null}]})
  await rejected(noGross.res,422,'Invalid financial amount in export')
 })

 test(runtime+' report refuses settlement beyond the exact cents range for payments, credits or their combination',async()=>{
  const high='9999999999999.99'
  const manyPayments=n=>Array.from({length:n},(_,i)=>({...payment,id:'p'+i,amount:high}))
  const manyCredits=n=>Array.from({length:n},(_,i)=>({...credit,id:'credit'+i,gross_amount:high}))
  for(const [options,error] of [
   [{payments:manyPayments(10)},'Payment total overflow'],
   [{documents:[...manyCredits(10),invoice]},'Credit note total overflow'],
   [{documents:[...manyCredits(5),invoice],payments:manyPayments(5)},'Financial settlement total overflow'],
  ]){
   const {res}=await request(runtime,options)
   await rejected(res,422,error)
  }
 })
}

test('Shared export aborts a pending delegated read without opening any ledger',async()=>{
 const controller=new AbortController()
 const reached=Promise.withResolvers(),pending=Promise.withResolvers()
 const calls=[]
 const query={retry(enabled){assert.equal(enabled,false);return query},abortSignal(signal){
  reached.resolve(signal);return pending.promise
 }}
 const db={
  rpc(name){calls.push(name);return query},
  from(){assert.fail('an unconfirmed read cannot load the ledger')},
 }
 const exporting=main(db,user,controller.signal)
 const signal=await reached.promise
 controller.abort()
 pending.resolve({data:[goodGrant],error:null})
 await assert.rejects(exporting,error=>error.name==='AbortError')
 assert.equal(signal.aborted,true)
 assert.deepEqual(calls,['upt_my_portal_assignments'])
})

test('Original export distinguishes absent accounts and unconfirmed Administration access without reading the ledger',async()=>{
 for(const [actor,grants,status,message,expected] of [
  [null,[],401,'Unauthorized',[]],
  [{...user,approved:false},[goodGrant],403,'Forbidden',[]],
  [{...user,account_blocked:true},[goodGrant],403,'Forbidden',[]],
  [user,null,403,'Forbidden',['upt_my_portal_assignments']],
  [user,[],403,'Forbidden',['upt_my_portal_assignments']],
  [user,[{...goodGrant,revoked_at:'2026-04-04T10:00:00Z'}],403,'Forbidden',['upt_my_portal_assignments']],
 ]){
  const {res,calls}=await request('Next',{actor,grants})
  await rejected(res,status,message)
  assert.deepEqual(calls,expected)
 }
})
