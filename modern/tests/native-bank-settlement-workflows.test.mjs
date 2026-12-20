import test from 'node:test'
import assert from 'node:assert/strict'
import {nativeBankStatementImport,nativeBankStatementReview,nativeProviderSettlementApprove} from '../src/api/native-bank-settlement-writes.ts'

const key=n=>'71000000-0000-4000-8000-'+String(n).padStart(12,'0')
const [bank,doc,payment,event,sale,refund]=Array.from({length:6},(_,i)=>key(i+1))
const origin='https://fixture.invalid'
const confirmedSettlement={id:key(7),provider:'sumup',eventId:event,providerNetCents:1800,feeCents:125,payoutCents:1675,transactions:2}
const csvHeader='transaction_id,booked_on,direction,amount,currency,payment_reference,description\n'
const csv=csvHeader+'bank-1,2028-02-29,credit,16.75,EUR,Ref 1,Payout\nbank-2,2028-02-28,debit,2.50,EUR,Ref 2,Cost\n'
const statement={id:bank,direction:'credit',currency:'EUR',amount_cents:'1675',posted_payment_id:null,ignored_at:null}
const entries=[
 {id:sale,event_id:event,provider:'sumup',transaction_id:'fixture-paid',status:'paid',amount_cents:'2000',currency:'EUR'},
 {id:refund,event_id:event,provider:'sumup',transaction_id:'fixture-refund',status:'refunded',amount_cents:200,currency:'EUR'},
]
function req(body){
 const headers={Origin:origin,'Sec-Fetch-Site':'same-origin'}
 if(body instanceof FormData)return new Request(origin+'/fixture',{method:'POST',headers,body})
 return new Request(origin+'/fixture',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify(body)})
}
function csvReq(text){
 const f=new FormData()
 f.set('file',new File([text],'fixture-bank.csv',{type:'text/csv'}))
 return req(f)
}
function fixture({canApprove=true,roleError=null,importData={inserted:1,skipped:1},statementRow=statement,providerRows=entries,error=null,withoutReceipt,receiptStatus,settlement=confirmedSettlement,transportStatus}={}){
 const calls=[],reads=[]
 const confirm=(stage,data,replyError)=>stage===withoutReceipt
  ?{data,...(receiptStatus===undefined?{}:{error:receiptStatus})}:{data,error:replyError}
 const db={
  rpc(name,args){
   const query={retry(enabled){assert.equal(enabled,false);return query},abortSignal(){return query},then(resolve,reject){return execute().then(resolve,reject)}}
   return query
   async function execute(){
   calls.push([name,args])
   if(name==='upt_is_admin')return confirm('role',canApprove,roleError)
   const reviews={
    upt_admin_post_bank_statement_payment:{created:true,paymentId:payment,documentId:doc},
    upt_admin_link_existing_bank_statement_payment:{linked:true,paymentId:payment,documentId:doc},
    upt_admin_ignore_bank_statement:{ignored:true,statementId:bank},
   }
   return {...confirm('write',name==='upt_admin_import_bank_statement_transactions'?importData:
    name==='upt_admin_settle_provider_bank_statement'?settlement:reviews[name],error),
    ...(transportStatus===undefined?{}:{status:transportStatus})}
   }
  },
  from(table){
   let cols
   const filters=[]
   const q={
    select(value){cols=value;return q},
    eq(k,v){filters.push([k,v]);return q},
    in(k,v){filters.push([k,v]);return q},
    retry(enabled){assert.equal(enabled,false);return q},abortSignal(){return q},
    async maybeSingle(){reads.push([table,cols,filters]);assert.equal(table,'admin_bank_statement_transactions');return confirm('bank',statementRow,null)},
    then(y,n){reads.push([table,cols,filters]);assert.equal(table,'admin_provider_transactions');return Promise.resolve(confirm('provider',providerRows,null)).then(y,n)}
   };return q
  }
 }
 return {db,calls,reads}
}
const auth=['upt_is_admin',undefined]

test('bank CSV reports signed import totals and exact cents without posting an invoice payment',async()=>{
 const f=fixture()
 const result=await nativeBankStatementImport(f.db,csvReq(csv))
 assert.equal(result.status,200)
 assert.deepEqual(await result.json(),{result:{inserted:1,skipped:1},preview:{creditCents:1675,debitCents:250}})
 assert.deepEqual(f.calls,[['upt_admin_import_bank_statement_transactions',{p_rows:[
  {transactionId:'bank-1',bookedOn:'2028-02-29',direction:'credit',amountCents:1675,paymentReference:'Ref 1',description:'Payout'},
  {transactionId:'bank-2',bookedOn:'2028-02-28',direction:'debit',amountCents:250,paymentReference:'Ref 2',description:'Cost'},
 ]}]])
 const incomplete=fixture({importData:{inserted:1,skipped:0}})
 assert.equal((await nativeBankStatementImport(incomplete.db,csvReq(csv))).status,503)
 const malformed=fixture()
 assert.equal((await nativeBankStatementImport(malformed.db,csvReq(csv.replace('2028-02-29','2027-02-29')))).status,422)
 assert.deepEqual(malformed.calls,[])
})

test('explicit review records only the selected operation, with a reason for ignoring a bank row',async()=>{
 const cases=[
  [{action:'post',documentId:doc},['upt_admin_post_bank_statement_payment',{p_statement:bank,p_document:doc}]],
  [{action:'link',paymentId:payment},['upt_admin_link_existing_bank_statement_payment',{p_statement:bank,p_payment:payment}]],
  [{action:'ignore',reason:'  Duplicate bank export row  '},['upt_admin_ignore_bank_statement',{p_statement:bank,p_reason:'Duplicate bank export row'}]],
 ]
 for(const [fields,call] of cases){
  const f=fixture()
  const result=await nativeBankStatementReview(f.db,req({statementId:bank,...fields}))
  assert.equal(result.status,200)
  const expected={post:{created:true,paymentId:payment,documentId:doc},link:{linked:true,paymentId:payment,documentId:doc},ignore:{ignored:true,statementId:bank}}
  assert.deepEqual(await result.json(),{result:expected[fields.action]})
  assert.deepEqual(f.calls,[auth,call])
 }
 for(const [setup,status] of [[{canApprove:false},403],[{roleError:new Error('fixture unavailable')},503]]){
  const f=fixture(setup)
  assert.equal((await nativeBankStatementReview(f.db,req({statementId:bank,action:'post',documentId:doc}))).status,status)
  assert.deepEqual(f.calls,[auth])
 }
})

test('only an exact provider payout reconciles sales, refunds and fees; stale results remain explicit',async()=>{
 const fields={statementId:bank,transactionIds:[sale,refund],feeCents:125,note:'  Review fixture deposit  '}
 const f=fixture()
 assert.equal((await nativeProviderSettlementApprove(f.db,req(fields))).status,200)
 assert.deepEqual(f.calls,[auth,['upt_admin_settle_provider_bank_statement',{
  p_statement:bank,p_transactions:[sale,refund],p_fee_cents:125,p_note:'Review fixture deposit'
 }]])
 assert.ok(f.reads.some(([table,,filters])=>table==='admin_provider_transactions'&&
  JSON.stringify(filters)===JSON.stringify([['id',[sale,refund]],['provider',['eventix','sumup']]])))
 for(const invalid of [{statementRow:{...statement,amount_cents:'1674'}},{providerRows:[entries[0]]},
  {providerRows:[entries[0],{...entries[1],status:'pending'}]},{statementRow:{...statement,posted_payment_id:payment}}]){
  const rejected=fixture(invalid)
  assert.equal((await nativeProviderSettlementApprove(rejected.db,req(fields))).status,invalid.providerRows?.length===1?503:422)
  assert.deepEqual(rejected.calls,[auth])
 }
 const already=fixture({error:{code:'23505'}})
 const conflicted=await nativeProviderSettlementApprove(already.db,req(fields))
 assert.equal(conflicted.status,409)
 assert.deepEqual(await conflicted.json(),{error:'already_settled'})
})

test('concurrent duplicate bank import and already matched row do not display a success',async()=>{
 for(const [dbCode,status,externalCode] of [
  ['23505',409,'conflicting_transaction'],['42501',403,'access_denied'],
 ]){
  const f=fixture({error:{code:dbCode}})
  const result=await nativeBankStatementImport(f.db,csvReq(csv))
  assert.equal(result.status,status)
  assert.deepEqual(await result.json(),{error:externalCode})
 }
 const already=fixture({error:{code:'23505'}})
 const conflicted=await nativeBankStatementReview(already.db,req({statementId:bank,action:'link',paymentId:payment}))
 assert.equal(conflicted.status,409)
 assert.deepEqual(await conflicted.json(),{error:'already_resolved'})
 assert.deepEqual(already.calls,[auth,['upt_admin_link_existing_bank_statement_payment',{p_statement:bank,p_payment:payment}]])
})


test('an incomplete accounting receipt is never success, even with exact-looking financial data',async()=>{
 const settle=()=>req({statementId:bank,transactionIds:[sale,refund],feeCents:125,note:'Review fixture deposit'})
 const review=()=>req({statementId:bank,action:'post',documentId:doc})
 for(const [stage,operation,create,expected,count] of [
  ['role',nativeBankStatementReview,review,'approval_permission_unavailable',1],
  ['role',nativeProviderSettlementApprove,settle,'permission_unavailable',1],
  ['bank',nativeProviderSettlementApprove,settle,'settlement_source_unavailable',1],
  ['provider',nativeProviderSettlementApprove,settle,'settlement_source_unavailable',1],
  ['write',nativeBankStatementImport,()=>csvReq(csv),'unexpected_import_result',1],
  ['write',nativeBankStatementReview,review,'unexpected_review_result',2],
  ['write',nativeProviderSettlementApprove,settle,'unexpected_settlement_result',2],
 ])for(const receiptStatus of [undefined,false]){
  const f=fixture({withoutReceipt:stage,receiptStatus})
  const result=await operation(f.db,create())
  assert.equal(result.status,503)
  assert.deepEqual(await result.json(),{error:expected})
  assert.equal(f.calls.length,count)
 }
})

test('settlement rejects repeated transaction identities of different UUID casing before reads',async()=>{
 const transactionId='71000000-0000-4000-8000-0000000000ab'
 const f=fixture()
 const result=await nativeProviderSettlementApprove(f.db,req({statementId:bank,
  transactionIds:[transactionId,transactionId.toUpperCase()],feeCents:125,note:'Review fixtures deposit'}))
 assert.equal(result.status,422)
 assert.deepEqual(await result.json(),{error:'invalid_settlement'})
 assert.deepEqual(f.calls,[auth])
 assert.deepEqual(f.reads,[])
})

test('bank import never silently selects one of several files',async()=>{
 const actual=new File([csv],'fixture.csv',{type:'text/csv'})
 for(const uploads of [[actual,actual],[actual,'extra'],['extra',actual]]){
  const f=fixture(),form=new FormData()
  for(const entry of uploads)form.append('file',entry)
  const result=await nativeBankStatementImport(f.db,req(form))
  assert.equal(result.status,422)
  assert.deepEqual(await result.json(),{error:'invalid_file_or_size'})
  assert.deepEqual(f.calls,[])
 }
 const f=fixture()
 assert.equal((await nativeBankStatementImport(f.db,csvReq(csv))).status,200)
 assert.equal(f.calls.length,1)
})

test('bank review rejects submissions with fields from two different decisions',async()=>{
 for(const intent of [
  {action:'post',documentId:doc,paymentId:payment},
  {action:'post',documentId:doc,reason:null},
  {action:'link',paymentId:payment,documentId:doc},
  {action:'link',paymentId:payment,reason:'Duplicate fixture'},
  {action:'ignore',reason:'Duplicate fixture',paymentId:payment},
  {action:'ignore',reason:'Duplicate fixture',documentId:doc},
 ]){
  const f=fixture()
  const result=await nativeBankStatementReview(f.db,req({statementId:bank,...intent}))
  assert.equal(result.status,422)
  assert.deepEqual(await result.json(),{error:'invalid_action'})
  assert.deepEqual(f.calls,[auth])
 }
})

test('an incomplete settlement status must never be treated as an open bank statement',async()=>{
 const valid={statementId:bank,transactionIds:[sale,refund],feeCents:125,note:'Fictieve afrekening'}
 for(const changes of [{posted_payment_id:undefined},{ignored_at:undefined},{posted_payment_id:false},{ignored_at:''}]){
  const f=fixture({statementRow:{...statement,...changes}})
  const result=await nativeProviderSettlementApprove(f.db,req(valid))
  assert.equal(result.status,422)
  assert.deepEqual(await result.json(),{error:'settlement_does_not_balance'})
  assert.deepEqual(f.calls,[auth])
 }
 const f=fixture()
 assert.equal((await nativeProviderSettlementApprove(f.db,req(valid))).status,200)
 assert.equal(f.calls.filter(([name])=>name==='upt_admin_settle_provider_bank_statement').length,1)
})

test('settlement receipt must identify the exact event, provider, count and cents; a later confirmation remains a separate decision',async()=>{
 const input={statementId:bank,transactionIds:[sale,refund],feeCents:125,note:'Review fixture deposit'}
 for(const patch of [
  {eventId:key(20)},{provider:'eventix'},{providerNetCents:1799},{feeCents:124},{payoutCents:1676},{transactions:1},
  {id:''},
 ]){
  const f=fixture({settlement:{...confirmedSettlement,...patch}})
  const result=await nativeProviderSettlementApprove(f.db,req(input))
  assert.equal(result.status,503,JSON.stringify(patch))
  assert.deepEqual(await result.json(),{error:'unexpected_settlement_result'})
  assert.equal(result.headers.get('cache-control'),'private, no-store')
  assert.equal(f.calls.filter(([name])=>name==='upt_admin_settle_provider_bank_statement').length,1)
  assert.equal(f.reads.length,2)
 }
 const onlyConfirmed=fixture()
 const result=await nativeProviderSettlementApprove(onlyConfirmed.db,req(input))
 assert.equal(result.status,200)
 assert.deepEqual(await result.json(),{result:confirmedSettlement})
 assert.equal(onlyConfirmed.calls.filter(([name])=>name==='upt_admin_settle_provider_bank_statement').length,1)
})

test('temporary bank write receipts, and known review/settlement rejections, stay distinct without retrying either operation',async()=>{
 const input={statementId:bank,transactionIds:[sale,refund],feeCents:125,note:'Review fixture deposit'}
 const importNote=()=>csvReq(csv)
 const reviewNote=()=>req({statementId:bank,action:'post',documentId:doc})
 for(const [operation,request,unknown,denied,rejected] of [
  [nativeBankStatementImport,importNote,'unexpected_import_result','access_denied','import_rejected'],
  [nativeBankStatementReview,reviewNote,'unexpected_review_result','admin_required','match_rejected'],
  [nativeProviderSettlementApprove,()=>req(input),'unexpected_settlement_result','admin_required','settlement_rejected'],
 ]){
  for(const [options,status,error] of [
   [{transportStatus:503,error:{code:'42501'}},503,unknown],
   [{transportStatus:0},503,unknown],
   [{error:{code:'42501'}},403,denied],
   [{error:{code:'23514'}},422,rejected],
  ]){
   const f=fixture(options)
   const result=await operation(f.db,request())
   assert.equal(result.status,status)
   assert.deepEqual(await result.json(),{error})
   assert.equal(f.calls.filter(([name])=>name!=='upt_is_admin').length,1)
  }
 }
})

test('bank import distinguishes no selected CSV, too-large CSV, and a cancelled file read',async()=>{
 const aborted=new AbortController()
 aborted.abort()
 const interrupted=new Request(csvReq(csv),{signal:aborted.signal})
 const cases=[
  [req({}),422,'invalid_file_or_size'],
  [csvReq(''),422,'invalid_file_or_size'],
  [csvReq('a'.repeat(1_000_001)),413,'file_too_large'],
  [interrupted,503,'bank_file_unreadable'],
 ]
 for(const [request,status,error] of cases){
  const f=fixture()
  const response=await nativeBankStatementImport(f.db,request)
  assert.equal(response.status,status)
  assert.deepEqual(await response.json(),{error})
  assert.deepEqual(f.calls,[])
 }
 const fresh=fixture()
 const result=await nativeBankStatementImport(fresh.db,csvReq(csv))
 assert.equal(result.status,200)
 assert.equal(fresh.calls.length,1)
})

test('incomplete bank review or settlement JSON permits a fresh form but no accounting write',async()=>{
 for(const [operation,invalidJson] of [
  [nativeBankStatementReview,'invalid_request'],
  [nativeProviderSettlementApprove,'invalid_request_or_size'],
 ]){
  const malformed=new Request(origin+'/fixture',{method:'POST',headers:{
   Origin:origin,'Content-Type':'application/json',
  },body:'{"statementId":'})
  for(const [request,status,error] of [
   [malformed,400,invalidJson],[req(null),422,'invalid_request'],[req([]),422,'invalid_request'],
  ]){
   const f=fixture()
   const response=await operation(f.db,request)
   assert.equal(response.status,status)
   assert.deepEqual(await response.json(),{error})
   assert.deepEqual(f.calls,[auth])
   assert.deepEqual(f.reads,[])
  }
 }
 const f=fixture()
 const absent=await nativeBankStatementReview(f.db,req({action:'ignore',reason:'Fees with no matching invoice'}))
 assert.equal(absent.status,422)
 assert.deepEqual(await absent.json(),{error:'invalid_statement'})
 assert.deepEqual(f.calls,[auth])
})

test('bank report transport errors, empty reads and already reconciled results are not a successful payout',async()=>{
 const input={statementId:bank,transactionIds:[sale,refund],feeCents:125,note:'Review fixture deposit'}
 for(const kind of ['bank-read-error','provider-read-error','missing-bank','missing-provider','already-settled']){
  const f=fixture(kind==='missing-bank'?{statementRow:null}:kind==='missing-provider'?{providerRows:null}:
   kind==='already-settled'?{error:{code:'23505'}}:{})
  if(kind.endsWith('-read-error')){
   const normal=f.db.from
   f.db.from=table=>{
    if(table===(kind==='bank-read-error'?'admin_bank_statement_transactions':'admin_provider_transactions')){
     throw Error('Temporary synthetic database disconnect')
    }
    return normal(table)
   }
  }
  const response=await nativeProviderSettlementApprove(f.db,req(input))
  const duplicate=kind==='already-settled'
  assert.equal(response.status,duplicate?409:503)
  assert.deepEqual(await response.json(),{error:duplicate?'already_settled':'settlement_source_unavailable'})
  assert.equal(f.calls.filter(([name])=>name==='upt_admin_settle_provider_bank_statement').length,duplicate?1:0)
 }
})

test('a malformed review receipt retains the statement instead of reporting a completed match',async()=>{
 const f=fixture()
 const rpc=f.db.rpc
 f.db.rpc=(name,args)=>name==='upt_admin_link_existing_bank_statement_payment'?
  rpc(name,args).then(result=>({...result,data:{...result.data,paymentId:key(20)}})):rpc(name,args)
 const response=await nativeBankStatementReview(f.db,req({statementId:bank,action:'link',paymentId:payment}))
 assert.equal(response.status,503)
 assert.deepEqual(await response.json(),{error:'unexpected_review_result'})
 assert.deepEqual(f.calls,[auth,['upt_admin_link_existing_bank_statement_payment',{p_statement:bank,p_payment:payment}]])
})

test('statement CSV identifies original bad physical rows and cannot book a partial import',async()=>{
 const statement='fixture-batch,2028-02-29,credit,12.40,EUR,FEB-24,Fixture'
 const text=[
  csvHeader.trim(),statement,'',statement,
  'bad-date,2027-02-29,debit,2.50,EUR,,Fixture',
  'bad-direction,2028-02-29,incoming,2.50,EUR,,Fixture',
  'wrong-currency,2028-02-29,credit,2.50,USD,,Fixture',
  'wrong-scale,2028-02-29,credit,2.500,EUR,,Fixture',
  'zero,2028-02-29,credit,0,EUR,,Fixture',
  'wrong-fields,2028-02-29,credit,2.50,EUR,Fixture',
  'reference,2028-02-29,credit,2.50,EUR,'+'r'.repeat(201)+',Fixture',
 ].join('\r\n')
 const noWrite={rpc:()=>assert.fail('malformed statement must not dispatch any import')}
 const response=await nativeBankStatementImport(noWrite,csvReq(text))
 assert.equal(response.status,422)
 assert.deepEqual(await response.json(),{error:'invalid_bank_rows',errors:[
  {line:4,message:'Invalid or repeated transaction ID'},
  {line:5,message:'Invalid booking date'},{line:6,message:'Invalid direction'},
  {line:7,message:'Invalid EUR amount'},{line:8,message:'Invalid EUR amount'},
  {line:9,message:'Amount out of bounds'},{line:10,message:'Incorrect field count'},
  {line:11,message:'Invalid reference or description'},
 ]})
 for(const [text,expected] of [
  ['booked_on,amount\n2028-02-29,10.00\n',{line:1,message:'Incorrect bank CSV columns'}],
  [csvHeader+statement+'\r\n'+'incomplete,2028-02-29,credit,12.40,EUR,,"Text',
   {line:3,message:'Invalid CSV quoting'}],
  [csvHeader,{line:1,message:'No bank transactions'}],
  [csvHeader+Array.from({length:501},(_,i)=>'statement-'+i+',2028-02-29,credit,0.01,EUR,,Fixture').join('\r\n'),
   {line:1,message:'Too many bank transactions'}],
 ]){
  const failed=await nativeBankStatementImport(noWrite,csvReq(text))
  assert.equal(failed.status,422)
  assert.deepEqual(await failed.json(),{error:'invalid_bank_rows',errors:[expected]})
 }
})

test('corrected statement import preserves quoted references, independent cents and all 500 confirmed rows',async()=>{
 const text='\ufeff'+csvHeader.replace('\n','\r\n')+Array.from({length:500},(_,i)=>
  'statement-'+i+',2028-02-29,'+(i%2?'debit,0.01':'credit,12.4')+',EUR," Ref, '+i+' "," Fixture ""row"" "'
 ).join('\r\n')
 const f=fixture({importData:{inserted:499,skipped:1}})
 const response=await nativeBankStatementImport(f.db,csvReq(text))
 assert.equal(response.status,200)
 assert.deepEqual(await response.json(),{result:{inserted:499,skipped:1},preview:{creditCents:310000,debitCents:250}})
 assert.deepEqual(f.reads,[])
 assert.equal(f.calls.length,1)
 const [[rpc,args]]=f.calls
 assert.equal(rpc,'upt_admin_import_bank_statement_transactions')
 assert.equal(args.p_rows.length,500)
 for(const i of [0,1,498,499]){
  assert.deepEqual(args.p_rows[i],{transactionId:'statement-'+i,bookedOn:'2028-02-29',
   direction:i%2?'debit':'credit',amountCents:i%2?1:1240,paymentReference:'Ref, '+i,description:'Fixture "row"'})
 }
})
