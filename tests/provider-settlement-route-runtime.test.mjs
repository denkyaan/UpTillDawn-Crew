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

async function request(runtime,{bankRow=bank,transactions=[paid,refunded],receipt=recognized,canApprove=true,access=true}={}){
 const calls=[],reads=[]
 const db={
  async rpc(name,args){
   calls.push([name,args])
   return {data:name==='upt_is_admin'?canApprove:receipt,error:null}
  },
  from(table){
   const filters=[]
   const query={select(){return query},eq(k,v){filters.push([k,v]);return query},
    in(k,v){filters.push([k,v]);return query},async maybeSingle(){
     assert.equal(table,'admin_bank_statement_transactions')
     reads.push([table,filters])
     return {data:bankRow,error:null}
    },then(resolve,reject){
     assert.equal(table,'admin_provider_transactions')
     reads.push([table,filters])
     return Promise.resolve({data:transactions,error:null}).then(resolve,reject)
    }}
   return query
  }
 }
 globalThis.__settlementFixture=access?{ok:true,db,user:{id:'fixture-actor'}}:{ok:false,status:403}
 const req=new Request(origin+'/api/administration/provider-settlements',{method:'POST',
  headers:{Origin:origin,'Sec-Fetch-Site':'same-origin','Content-Type':'application/json'},body:JSON.stringify(requested)})
 try{return {res:runtime==='Main'?await main(db,req):await next(req),calls,reads}}
 finally{delete globalThis.__settlementFixture}
}
async function rejected(res,status,error){
 assert.equal(res.status,status)
 assert.equal(res.headers.get('cache-control'),'private, no-store')
 assert.deepEqual(await res.json(),{error})
}

for(const runtime of ['Main','Next']){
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
