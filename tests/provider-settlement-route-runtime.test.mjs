import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {nativeProviderSettlementApprove as main} from '../modern/src/api/native-bank-settlement-writes.ts'

const source=new URL('../app/api/administration/provider-settlements/route.ts',import.meta.url).href
const hook=registerHooks({resolve(id,ctx,next){
 if(ctx.parentURL===source){
  if(id==='next/server')return next('next/server.js',ctx)
  if(id==='@/lib/administration/access')return {url:'data:text/javascript,export const administrationAccess=async()=>globalThis.__settlementFixture;export const sameOrigin=request=>new URL(request.url).origin===request.headers.get("origin")',shortCircuit:true}
  if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,ctx)
 }
 return next(id,ctx)
}})
const {POST:next}=await import(source).finally(()=>hook.deregister())

const id=k=>'11000000-0000-4000-8000-'+String(k).padStart(12,'0')
const [statementId,eventId,paidId,refundId,settlementId,otherId]=[1,2,3,4,5,6].map(id)
const origin='https://fixture.invalid'
const bank={id:statementId,direction:'credit',currency:'EUR',amount_cents:'1675',posted_payment_id:null,ignored_at:null}
const paid={id:paidId,event_id:eventId,provider:'sumup',transaction_id:'fixture-paid',status:'paid',amount_cents:2000,currency:'EUR'}
const refunded={...paid,id:refundId,transaction_id:'fixture-refund',status:'refunded',amount_cents:200}
const recognized={id:settlementId,provider:'sumup',eventId,providerNetCents:1800,feeCents:125,payoutCents:1675,transactions:2}
const requested={statementId,transactionIds:[paidId,refundId],feeCents:125,note:'Fictieve afstemming in geïsoleerde test'}
const confirmCall=['upt_admin_settle_provider_bank_statement',{
 p_statement:statementId,p_transactions:[paidId,refundId],p_fee_cents:125,p_note:requested.note,
}]

async function request(runtime,{bankRow=bank,transactions=[paid,refunded],receipt=recognized,canApprove=true,access=true,
 stall,writeStatus=200,writeError=null,writeReject=false,cancel,headers={},body=requested}={}){
 const calls=[],reads=[],signals=[]
 const controller=new AbortController()
 if(cancel==='before')controller.abort()
 function result(stage,value){
  if(cancel===stage)queueMicrotask(()=>controller.abort())
  if(stall===stage)return new Promise(()=>{})
  if(writeReject&&stage==='save')return Promise.reject(new Error('interrupted synthetic RPC'))
  return Promise.resolve(value)
 }
 function cancellable(query,stage){
  let used=false
  return Object.assign(query,{
   retry(value){assert.equal(value,false);used=true;return query},
   abortSignal(signal){assert.equal(used,true);assert.equal(signal.aborted,false);signals.push([stage,signal]);return query},
  })
 }
 const db={
  rpc(name,args){
   const stage=name==='upt_is_admin'?'permission':'save'
   const value=stage==='permission'?{data:canApprove,error:null}:{data:receipt,error:writeError,status:writeStatus}
   return cancellable({then(resolve,reject){
    calls.push([name,args])
    return result(stage,value).then(resolve,reject)
   }},stage)
  },
  from(table){
   const filters=[]
   const query={select(){return query},eq(k,v){filters.push([k,v]);return query},
    in(k,v){filters.push([k,v]);return query},maybeSingle(){
     assert.equal(table,'admin_bank_statement_transactions')
     reads.push([table,filters])
     return result('bank',{data:bankRow,error:null})
    },then(resolve,reject){
     assert.equal(table,'admin_provider_transactions')
     reads.push([table,filters])
     return result('provider',{data:transactions,error:null}).then(resolve,reject)
    }}
   return cancellable(query,table==='admin_bank_statement_transactions'?'bank':'provider')
  }
 }
 globalThis.__settlementFixture=access?{ok:true,db,user:{id:'fixture-actor'}}:{ok:false,status:403}
 const req=new Request(origin+'/api/administration/provider-settlements',{method:'POST',signal:controller.signal,
  headers:{Origin:origin,'Sec-Fetch-Site':'same-origin','Content-Type':'application/json',...headers},body:typeof body==='string'?body:JSON.stringify(body)})
 try{return {res:runtime==='Main'?await main(db,req):await next(req),calls,reads,signals}}
 finally{delete globalThis.__settlementFixture}
}
async function rejected(res,status,error){
 assert.equal(res.status,status)
 assert.equal(res.headers.get('cache-control'),'private, no-store')
 assert.deepEqual(await res.json(),{error})
}

for(const runtime of ['Main','Next']){
 test(runtime+' cancels stalled permission and input reads, and never starts a late settlement',async()=>{
  for(const [stage,statusCode] of [['permission','permission_unavailable'],['bank','settlement_source_unavailable'],['provider','settlement_source_unavailable']]){
   const timer=globalThis.setTimeout
   globalThis.setTimeout=(fn,ms,...args)=>timer(fn,[4_500,6_500].includes(ms)?25:ms,...args)
   try{
    const {res,calls,signals}=await request(runtime,{stall:stage})
    await rejected(res,503,statusCode)
    assert.deepEqual(calls,[['upt_is_admin',undefined]])
    assert.ok(signals.find(([name])=>name===stage)?.[1].aborted)
    if(stage!=='permission')assert.equal(signals.find(([name])=>name==='bank')[1],signals.find(([name])=>name==='provider')[1])
   }finally{globalThis.setTimeout=timer}
  }
  const malformed=await request(runtime,{canApprove:null})
  await rejected(malformed.res,503,'permission_unavailable')
  assert.deepEqual(malformed.reads,[])
  const interrupted=await request(runtime,{cancel:'before'})
  await rejected(interrupted.res,503,'permission_unavailable')
  assert.deepEqual(interrupted.calls,[])
 })
 test(runtime+' never replays a pending write or reports that a lost result was rejected',async()=>{
  const timer=globalThis.setTimeout
  globalThis.setTimeout=(fn,ms,...args)=>timer(fn,ms===8_000?25:ms,...args)
  try{
   for(const options of [{stall:'save'},{writeReject:true},{writeStatus:0,writeError:{code:''}},{writeStatus:504}]){
    const {res,calls,signals}=await request(runtime,options)
    await rejected(res,503,'unexpected_settlement_result')
    assert.deepEqual(calls,[['upt_is_admin',undefined],confirmCall])
    if(options.stall)assert.ok(signals.find(([name])=>name==='save')?.[1].aborted)
   }
  }finally{globalThis.setTimeout=timer}
 })
 test(runtime+' confirmed SQL conflicts and denials retain their exact outcome',async()=>{
  for(const [code,status,error] of [['23505',409,'already_settled'],['42501',403,'admin_required'],['23514',422,'settlement_rejected']]){
   const r=await request(runtime,{writeStatus:400,writeError:{code}})
   await rejected(r.res,status,error)
   assert.deepEqual(r.calls,[['upt_is_admin',undefined],confirmCall])
  }
 })
 test(runtime+' only matches the selected bank credit and the complete selected provider rows',async()=>{
  for(const options of [
   {bankRow:{...bank,id:otherId}},
   {transactions:[paid,{...refunded,id:otherId}]},
   {transactions:[refunded]},
   {transactions:[paid,paid]},
   {transactions:[paid,null]},
  ]){
   const {res,calls}=await request(runtime,options)
   await rejected(res,503,'settlement_source_unavailable')
   assert.deepEqual(calls,[['upt_is_admin',undefined]])
  }
 })
 test(runtime+' never reports confirmed reconciliation for an unrelated or incomplete receipt',async()=>{
  for(const receipt of [null,{}, {...recognized,eventId:otherId}, {...recognized,payoutCents:1674}, {...recognized,transactions:1}]){
   const {res,calls}=await request(runtime,{receipt})
   await rejected(res,503,'unexpected_settlement_result')
   assert.deepEqual(calls,[['upt_is_admin',undefined],confirmCall])
  }
 })
 test(runtime+' exact subtotal, fee and payout produce one signed bookkeeping confirmation',async()=>{
  const {res,calls,reads}=await request(runtime,{transactions:[refunded,paid]})
  assert.equal(res.status,200)
  assert.deepEqual(await res.json(),{result:recognized})
  assert.deepEqual(calls,[['upt_is_admin',undefined],confirmCall])
  assert.deepEqual(reads,[['admin_bank_statement_transactions',[['id',statementId]]],
   ['admin_provider_transactions',[['id',[paidId,refundId]],['provider',['eventix','sumup']]]]])
 })
 test(runtime+' no confirmed Admin permission means no statement read or write',async()=>{
  const {res,calls,reads}=await request(runtime,{canApprove:false})
  await rejected(res,403,'admin_required')
  assert.deepEqual(calls,[['upt_is_admin',undefined]])
  assert.deepEqual(reads,[])
 })
}
test('Next denied administration access performs no accounting RPC',async()=>{
 const {res,calls,reads}=await request('Next',{access:false})
 await rejected(res,403,'access_denied')
 assert.deepEqual(calls,[])
 assert.deepEqual(reads,[])
})

for(const runtime of ['Main','Next']){
 test(runtime+' bookkeeping reconciliation rejects incomplete form selections before requesting any bank rows',async()=>{
  for(const [fixture,status,error] of [
   ['unreadable draft',400,'invalid_request_or_size'],
   [null,422,'invalid_request'],
   [[],422,'invalid_request'],
   [{...requested,statementId:''},422,'invalid_settlement'],
   [{...requested,transactionIds:[]},422,'invalid_settlement'],
   [{...requested,transactionIds:[paidId,paidId.toUpperCase()]},422,'invalid_settlement'],
   [{...requested,feeCents:-1},422,'invalid_settlement'],
   [{...requested,note:'Short'},422,'invalid_settlement'],
  ]){
   const {res,reads,calls}=await request(runtime,{body:fixture})
   await rejected(res,status,error)
   assert.deepEqual(reads,[])
   assert.deepEqual(calls,[['upt_is_admin',undefined]])
  }
 })
 test(runtime+' distinguishes an unsettled payout from a bank row or transaction that no longer qualifies',async()=>{
  for(const [fixture,error] of [
   [{bankRow:{...bank,direction:'debit'}},'settlement_does_not_balance'],
   [{bankRow:{...bank,amount_cents:'1674'}},'settlement_does_not_balance'],
   [{bankRow:{...bank,posted_payment_id:otherId}},'settlement_does_not_balance'],
   [{bankRow:{...bank,ignored_at:'2030-07-12T19:00:00Z'}},'settlement_does_not_balance'],
   [{transactions:[paid,{...refunded,status:'pending'}]},'invalid_provider_transaction'],
   [{transactions:[paid,{...refunded,amount_cents:0}]},'invalid_provider_transaction'],
   [{transactions:[paid,{...refunded,currency:'USD'}]},'invalid_provider_transaction'],
   [{transactions:[paid,{...refunded,provider:'eventpay'}]},'invalid_provider_transaction'],
   [{transactions:[paid,{...refunded,event_id:otherId}]},'settlement_does_not_balance'],
  ]){
   const {res,reads,calls}=await request(runtime,fixture)
   await rejected(res,422,error)
   assert.equal(reads.length,2)
   assert.deepEqual(calls,[['upt_is_admin',undefined]])
  }
 })
}
