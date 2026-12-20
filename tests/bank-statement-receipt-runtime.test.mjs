import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {nativeBankStatementImport as mainImport,nativeBankStatementReview as mainReview} from '../modern/src/api/native-bank-settlement-writes.ts'

const source=new URL('../app/api/administration/bank-statements/route.ts',import.meta.url).href
const hook=registerHooks({resolve(id,ctx,next){
 if(ctx.parentURL===source){
  if(id==='next/server')return next('next/server.js',ctx)
  if(id==='@/lib/administration/access')return {url:'data:text/javascript,export const admin=()=>globalThis.__bankStatementFixture;export const administrationAccess=async()=>admin().access;export const sameOrigin=request=>new URL(request.url).origin===request.headers.get("origin")',shortCircuit:true}
  if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,ctx)
 }
 return next(id,ctx)
}})
const {POST:nextImport,PATCH:nextReview}=await import(source).finally(()=>hook.deregister())

const id=k=>'11000000-0000-4000-8000-'+String(k).padStart(12,'0')
const [statementId,documentId,paymentId,otherId]=[1,2,3,4].map(id)
const origin='https://fixture.invalid'
const csv='transaction_id,booked_on,direction,amount,currency,payment_reference,description\nfixture-01,2026-03-04,credit,16.75,EUR,Ref 1,Synthetic deposit\nfixture-02,2026-03-04,debit,2.50,EUR,Ref 2,Synthetic cost\n'
const mutation={
 post:['upt_admin_post_bank_statement_payment',{p_statement:statementId,p_document:documentId}],
 link:['upt_admin_link_existing_bank_statement_payment',{p_statement:statementId,p_payment:paymentId}],
 ignore:['upt_admin_ignore_bank_statement',{p_statement:statementId,p_reason:'Local fixture reason'}],
}
const selections={post:{documentId},link:{paymentId},ignore:{reason:' Local fixture reason '}}
const receipt={post:{created:true,paymentId,documentId},link:{linked:true,paymentId,documentId},ignore:{ignored:true,statementId}}
const csvFields={creditCents:1675,debitCents:250}
async function request(runtime,{method='POST',data,error=null,body,role=true,access=true}={}){
 const calls=[]
 const db={async rpc(name,args){
  calls.push([name,args])
  if(name==='upt_is_admin')return {data:role,error:null}
  return {data,error}
 }}
 globalThis.__bankStatementFixture={access:access?{ok:true,db,user:{id:'fixture-operator'}}:{ok:false,status:403}}
 const headers=new Headers({Origin:origin,'Sec-Fetch-Site':'same-origin'})
 if(method==='POST'){
  if(!(body instanceof FormData)){
   body=new FormData()
   body.set('file',new File([csv],'fixture.csv',{type:'text/csv'}))
  }
 }else{
  headers.set('Content-Type','application/json')
  body=JSON.stringify(body)
 }
 const request=new Request(origin+'/api/administration/bank-statements',{method,headers,body})
 try{
  return {res:runtime==='Main'?await (method==='POST'?mainImport:mainReview)(db,request):await (method==='POST'?nextImport:nextReview)(request),calls}
 }finally{delete globalThis.__bankStatementFixture}
}
async function notConfirmed(res,code){
 assert.equal(res.status,503)
 assert.equal(res.headers.get('cache-control'),'private, no-store')
 assert.deepEqual(await res.json(),{error:code})
}

for(const runtime of ['Main','Next']){
 test(runtime+' only confirms a bank import if the nonnegative counts cover the complete CSV',async()=>{
  for(const data of [null,{inserted:-1,skipped:3},{inserted:3,skipped:-1},{inserted:1,skipped:0},{inserted:'1',skipped:1}]){
   const {res,calls}=await request(runtime,{data})
   await notConfirmed(res,'unexpected_import_result')
   assert.equal(calls.length,1)
  }
  for(const data of [{inserted:1,skipped:1},{inserted:0,skipped:2}]){
   const {res,calls}=await request(runtime,{data})
   assert.equal(res.status,200)
   assert.deepEqual(await res.json(),{result:data,preview:csvFields})
   assert.equal(calls[0][0],'upt_admin_import_bank_statement_transactions')
   assert.deepEqual(calls[0][1].p_rows.map(x=>[x.transactionId,x.amountCents]),[['fixture-01',1675],['fixture-02',250]])
   assert.equal(calls.length,1)
  }
 })
 test(runtime+' distinguishes conflicts from revoked permissions and rejected decisions',async()=>{
  for(const [code,status,importError,reviewError] of [
   ['23505',409,'conflicting_transaction','already_resolved'],
   ['42501',403,'access_denied','admin_required'],
   ['P0001',422,'import_rejected','match_rejected'],
  ]){
   const error={code,message:'Internal fixture detail'}
   const result=await request(runtime,{error})
   assert.equal(result.res.status,status)
   assert.deepEqual(await result.res.json(),{error:importError})
   assert.deepEqual(result.calls.map(([name])=>name),['upt_admin_import_bank_statement_transactions'])
   for(const action of Object.keys(selections)){
    const body={action,statementId,...selections[action]}
    const review=await request(runtime,{method:'PATCH',body,error})
    assert.equal(review.res.status,status)
    assert.deepEqual(await review.res.json(),{error:reviewError})
    assert.deepEqual(review.calls,[['upt_is_admin',undefined],mutation[action]])
   }
  }
 })
 test(runtime+' only confirms the exact bookkeeping decision requested',async()=>{
  for(const action of Object.keys(selections)){
   const body={action,statementId,...selections[action]}
   const wrong=action==='post'?{...receipt.post,documentId:otherId}:action==='link'?{...receipt.link,paymentId:otherId}:{...receipt.ignore,statementId:otherId}
   for(const data of [null,{},wrong]){
    const {res,calls}=await request(runtime,{method:'PATCH',body,data})
    await notConfirmed(res,'unexpected_review_result')
    assert.deepEqual(calls,[['upt_is_admin',undefined],mutation[action]])
   }
   for(const done of [true,false]){
    const key={post:'created',link:'linked',ignore:'ignored'}[action]
    const data={...receipt[action],[key]:done}
    const {res,calls}=await request(runtime,{method:'PATCH',body,data})
    assert.equal(res.status,200)
    assert.deepEqual(await res.json(),{result:data})
    assert.deepEqual(calls,[['upt_is_admin',undefined],mutation[action]])
   }
  }
 })
 test(runtime+' never posts an invoice when the signed role does not confirm approval',async()=>{
  const {res,calls}=await request(runtime,{method:'PATCH',body:{statementId,action:'post',documentId},role:false})
  assert.equal(res.status,403)
  assert.deepEqual(await res.json(),{error:'admin_required'})
  assert.deepEqual(calls,[['upt_is_admin',undefined]])
 })
}

test('Next denied administration access is checked before any bookkeeping',async()=>{
 for(const method of ['POST','PATCH']){
  const {res,calls}=await request('Next',{method,body:{statementId,action:'post',documentId},access:false})
  assert.equal(res.status,403)
  assert.deepEqual(calls,[])
 }
})

for(const runtime of ['Main','Next']){
 test(runtime+' does not book an interrupted local CSV read',async t=>{
  const entered=Promise.withResolvers(),release=Promise.withResolvers(),writes=[]
  const db={async rpc(name,args){writes.push([name,args]);return {data:{inserted:2,skipped:0},error:null}}}
  globalThis.__bankStatementFixture={access:{ok:true,db}}
  const original=File.prototype.text
  t.mock.method(File.prototype,'text',function(){
   if(this.name!=='read-interrupted.csv')return original.call(this)
   entered.resolve()
   return release.promise
  })
  const fd=new FormData()
  fd.set('file',new File([csv],'read-interrupted.csv',{type:'text/csv'}))
  const abort=new AbortController()
  const req=new Request(origin+'/api/administration/bank-statements',{method:'POST',
   headers:{Origin:origin,'Sec-Fetch-Site':'same-origin'},body:fd,signal:abort.signal})
  let response
  const run=(runtime==='Main'?mainImport(db,req):nextImport(req)).then(result=>{response=result})
  try{
   await entered.promise
   abort.abort()
   await new Promise(resolve=>setImmediate(resolve))
   assert.equal(response?.status,503)
   assert.deepEqual(await response.json(),{error:'bank_file_unreadable'})
  }finally{
   release.resolve(csv)
   await run
   delete globalThis.__bankStatementFixture
  }
  assert.deepEqual(writes,[])
 })
}

for(const runtime of ['Main','Next']){
 test(runtime+' cancels an unconfirmed bank write once and does not replay it',async()=>{
  const ready=Promise.withResolvers(),pending=Promise.withResolvers(),requestAbort=new AbortController()
  let signal,calls=0
  const query={
   retry(value){assert.equal(value,false);return this},
   abortSignal(value){signal=value;return this},
   then(resolve,reject){ready.resolve();return pending.promise.then(resolve,reject)},
  }
  const db={rpc(name){assert.equal(name,'upt_admin_import_bank_statement_transactions');calls++;return query}}
  globalThis.__bankStatementFixture={access:{ok:true,db}}
  const fd=new FormData()
  fd.set('file',new File([csv],'write-interrupted.csv',{type:'text/csv'}))
  const req=new Request(origin+'/api/administration/bank-statements',{method:'POST',
   headers:{Origin:origin,'Sec-Fetch-Site':'same-origin'},body:fd,signal:requestAbort.signal})
  try{
   const run=runtime==='Main'?mainImport(db,req):nextImport(req)
   await ready.promise
   requestAbort.abort()
   await notConfirmed(await run,'unexpected_import_result')
   assert.equal(signal.aborted,true)
   assert.equal(calls,1)
  }finally{
   pending.resolve({data:{inserted:2,skipped:0},error:null,status:200})
   delete globalThis.__bankStatementFixture
  }
  assert.equal(calls,1)
 })
}

for(const runtime of ['Main','Next']){
 test(runtime+' cannot book after leaving a pending bank approval check',async()=>{
  const ready=Promise.withResolvers(),pending=Promise.withResolvers(),requestAbort=new AbortController()
  let signal,response
  const calls=[]
  const query={
   retry(value){assert.equal(value,false);return this},
   abortSignal(value){signal=value;return this},
   then(resolve,reject){ready.resolve();return pending.promise.then(resolve,reject)},
  }
  const db={rpc(name,args){calls.push([name,args]);return name==='upt_is_admin'?query:Promise.resolve({data:receipt.post,error:null,status:200})}}
  globalThis.__bankStatementFixture={access:{ok:true,db}}
  const req=new Request(origin+'/api/administration/bank-statements',{method:'PATCH',
   headers:{Origin:origin,'Sec-Fetch-Site':'same-origin','Content-Type':'application/json'},
   body:JSON.stringify({statementId,action:'post',documentId}),signal:requestAbort.signal})
  const run=(runtime==='Main'?mainReview(db,req):nextReview(req)).then(result=>{response=result})
  try{
   await ready.promise
   requestAbort.abort()
   await new Promise(resolve=>setImmediate(resolve))
   assert.equal(response?.status,503)
   await notConfirmed(response,'approval_permission_unavailable')
   assert.equal(signal.aborted,true)
  }finally{
   pending.resolve({data:true,error:null,status:200})
   await run
   delete globalThis.__bankStatementFixture
  }
  assert.deepEqual(calls,[['upt_is_admin',undefined]])
 })
}

for(const runtime of ['Main','Next']){
 test(runtime+' does not mistake a malformed approval for a denial or a booking',async()=>{
  for(const role of [null,'true',1]){
   const {res,calls}=await request(runtime,{method:'PATCH',body:{statementId,action:'post',documentId},role})
   await notConfirmed(res,'approval_permission_unavailable')
   assert.deepEqual(calls,[['upt_is_admin',undefined]])
  }
 })
}

for(const runtime of ['Main','Next']){
 test(runtime+' rejects an incomplete, duplicate, or oversized bank file before import',async()=>{
  for(const [mode,status,code] of [
   ['absent',422,'invalid_file_or_size'],['empty',422,'invalid_file_or_size'],
   ['duplicate',422,'invalid_file_or_size'],['oversized',413,'file_too_large'],
  ]){
   const form=new FormData(),contents=mode==='oversized'?'a'.repeat(1_000_001):mode==='empty'?'':csv
   if(mode!=='absent')form.append('file',new File([contents],'statement.csv',{type:'text/csv'}))
   if(mode==='duplicate')form.append('file',new File([csv],'second.csv',{type:'text/csv'}))
   const {res,calls}=await request(runtime,{data:{inserted:2,skipped:0},body:form})
   assert.equal(res.status,status,mode)
   assert.deepEqual(await res.json(),{error:code})
   assert.deepEqual(calls,[])
  }
 })
 test(runtime+' does not match an invoice if the same submission specifies ignoring the bank entry',async()=>{
  const {res,calls}=await request(runtime,{method:'PATCH',body:{statementId,action:'post',documentId,reason:'Conflicting draft choice'}})
  assert.equal(res.status,422)
  assert.deepEqual(await res.json(),{error:'invalid_action'})
  assert.deepEqual(calls,[['upt_is_admin',undefined]])
 })
}

for(const runtime of ['Main','Next'])test(runtime+' never imports malformed bank amounts or treats an incomplete review selection as a write',async()=>{
 const form=new FormData()
 form.set('file',new File([csv.replace('16.75,EUR','-16.75,EUR')],'invalid-amount.csv',{type:'text/csv'}))
 const invalid=await request(runtime,{body:form})
 assert.equal(invalid.res.status,422)
 const details=await invalid.res.json()
 assert.equal(details.error,'invalid_bank_rows')
 assert.ok(details.errors.length>0)
 assert.deepEqual(invalid.calls,[])
 for(const [body,error] of [
  [null,'invalid_request'],
  [[], 'invalid_request'],
  [{action:'post',statementId:''},'invalid_statement'],
  [{action:'ignore',statementId,reason:' '},'invalid_action'],
  [{action:'link',statementId,paymentId:'removed selection'},'invalid_action'],
 ]){
  const res=await request(runtime,{method:'PATCH',body})
  assert.equal(res.res.status,422)
  assert.deepEqual(await res.res.json(),{error})
  assert.deepEqual(res.calls,[['upt_is_admin',undefined]])
 }
})
