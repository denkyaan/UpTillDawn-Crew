import test from "node:test"
import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
const source=readFileSync(new URL("../lib/administration/contract-signing-operator-preflight.ts",import.meta.url),"utf8")
test("operator preflight checks actual approved version and authorization",()=>{
 assert.match(source,/getCurrentUser\(/)
 assert.match(source,/canOpenPortal\("administration"/)
 assert.match(source,/\.eq\("booking_id",bookingId\)/)
 assert.match(source,/version\.approved_at/)
})
test("preflight is fail-closed and cannot dispatch invitations",()=>{
 assert.match(source,/ready:false/)
 assert.match(source,/archive_verification_required/)
 assert.match(source,/dispatch_disabled/)
 assert.doesNotMatch(source,/distributeContractSigningDraft|dispatchApprovedSigningEnvelope|\bfetch\(/)
})

const fixture='globalThis.artistSigningPreflightFixture'
const {registerHooks}=await import('node:module')
const stubs={
 'server-only':'export {}',
 '@/lib/actions/auth':'export const getCurrentUser=async()=>'+fixture+'.account()',
 '@/lib/supabase/crew-server':'export const createClient=async()=>'+fixture+'.db',
 './contract-signing-supabase':'export const authorizedSigningLedger=async signal=>({load:async input=>'+fixture+'.load(input,signal)})',
 './documenso':'export const signingDispatchEnabled=()=>'+fixture+'.enabled',
}
const hooks=registerHooks({resolve(id,ctx,next){
 if(Object.hasOwn(stubs,id))return {url:'data:text/javascript,'+encodeURIComponent(stubs[id]),shortCircuit:true}
 if(id==='@/lib/request-deadline')return next(new URL('../lib/request-deadline.ts',import.meta.url).href,ctx)
 if(id==='@/lib/portal-access')return next(new URL('../lib/portal-access.ts',import.meta.url).href,ctx)
 return next(id,ctx)
}})
const {getArtistSigningDispatchPreflight}=await import('../lib/administration/contract-signing-operator-preflight.ts').finally(()=>hooks.deregister())
const booking='53b30cb6-41d3-44a4-a645-e42297dbff23',version='55af0bc4-bb6f-469c-91b3-23e58329b677'
const input={bookingId:booking,agreementVersionId:version}
function scenario(t,{row={},error=null,record=null,user={isAdmin:true,approved:true},assignments=[],enabled=false,read}={}){
 const calls=[]
 const deliver=(stage,signal,value)=>read?read(stage,signal,value):value
 const current={account:async()=>deliver('identity',undefined,user),enabled,
  load:async(identity,signal)=>{calls.push(['ledger',identity]);return deliver('ledger',signal,record)},db:{
  rpc:key=>{
   calls.push(['rpc',key])
   let signal
   const q={retry(value){assert.equal(value,false);return q},abortSignal(value){signal=value;return q},
    then(resolve,reject){return Promise.resolve(deliver('assignment',signal,{data:assignments,error:null})).then(resolve,reject)}}
   return q
  },
  from(table){
   calls.push(['from',table])
   let signal
   const q={select(){return q},eq(key,value){calls.push([key,value]);return q},
    retry(value){assert.equal(value,false);return q},abortSignal(value){assert.ok(value instanceof AbortSignal);signal=value;return q},
    maybeSingle:async()=>deliver('version',signal,{data:{id:version,booking_id:booking,version_number:2,approved_at:null,...row},error})}
   return q
  }
 }}
 globalThis.artistSigningPreflightFixture=current
 t.after(()=>delete globalThis.artistSigningPreflightFixture)
 return calls
}
test('selected approved signing version is read-only and normalized consistently',async t=>{
 const calls=scenario(t,{row:{approved_at:'2026-01-01T10:30:00+01:00'},record:{state:'sent',envelopeId:'fixture'},enabled:true})
 assert.deepEqual(await getArtistSigningDispatchPreflight({bookingId:booking.toUpperCase(),agreementVersionId:version.toUpperCase()}),
  {ready:false,status:'sent',reasons:['not_draft','archive_verification_required']})
 assert.deepEqual(calls,[['from','admin_artist_agreement_versions'],['id',version],['booking_id',booking],
  ['ledger',{documentType:'artist',documentId:version,version:2}]])
})
test('no signing lookup for mismatched, unreadable or nonpositive version',async t=>{
 for(const params of [{row:{booking_id:version}},{row:{id:booking}},{row:{version_number:0}},{error:Error('temporary')}]) {
  const calls=scenario(t,params)
  await assert.rejects(getArtistSigningDispatchPreflight(input),/version not accessible/)
  assert.equal(calls.some(([type])=>type==='ledger'),false)
 }
})
test('office role can view a missing signing request but other accounts cannot use the preflight',async t=>{
 for(const params of [{user:null},{user:{isAdmin:true,approved:false}},
  {user:{isAdmin:true,approved:true,account_blocked:true}},{user:{approved:true}}]){
  const calls=scenario(t,params)
  await assert.rejects(getArtistSigningDispatchPreflight(input),/Access denied/)
  assert.equal(calls.some(([type])=>type==='from'),false)
 }
 const calls=scenario(t,{user:{approved:true},assignments:[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]})
 assert.deepEqual(await getArtistSigningDispatchPreflight(input),{ready:false,status:null,reasons:['approval_missing','signing_request_missing','dispatch_disabled','archive_verification_required']})
 assert.deepEqual(calls[0],['rpc','upt_my_portal_assignments'])
})

for(const [stage,names] of [['identity',[]],['assignment',['rpc']],['version',['from','id','booking_id']],['ledger',['from','id','booking_id','ledger']]])
 test('original signing preflight bounds the '+stage+' check and ignores its late response',async t=>{
  const entered=Promise.withResolvers(),reply=Promise.withResolvers()
  const assignments=[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]
  const calls=scenario(t,{user:{isAdmin:stage!=='assignment',approved:true},assignments,read(name,signal,value){
   if(name!==stage)return value
   entered.resolve(signal)
   return reply.promise.then(()=>value)
  }})
  t.mock.timers.enable({apis:['setTimeout']})
  let error
  const p=getArtistSigningDispatchPreflight(input).catch(reason=>{error=reason})
  try{
   const signal=await entered.promise
   t.mock.timers.tick(6_500)
   await new Promise(resolve=>setImmediate(resolve))
   assert.equal(error?.name,'TimeoutError')
   if(stage!=='identity')assert.equal(signal.aborted,true)
  }finally{reply.resolve();await p;t.mock.timers.reset()}
  assert.deepEqual(calls.map(([name])=>name),names)
 })

test('original signing navigation stops between version and ledger with no dispatch',async t=>{
 const entered=Promise.withResolvers(),reply=Promise.withResolvers(),parent=new AbortController()
 const calls=scenario(t,{read(stage,signal,value){
  if(stage!=='version')return value
  entered.resolve(signal);return reply.promise.then(()=>value)
 }})
 let error
 const p=getArtistSigningDispatchPreflight(input,parent.signal).catch(reason=>{error=reason})
 try{
  const signal=await entered.promise
  parent.abort()
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(error?.name,'AbortError')
  assert.equal(signal.aborted,true)
 }finally{reply.resolve();await p}
 assert.deepEqual(calls.map(([name])=>name),['from','id','booking_id'])
})

test('original signed approval distinguishes an unreadable value from absence before consulting the ledger',async t=>{
 for(const approved_at of [undefined,false,42,'','yesterday','2026-01-01','2026-02-31T13:00:00Z']){
  const calls=scenario(t,{row:{approved_at}})
  await assert.rejects(getArtistSigningDispatchPreflight(input),/version not accessible/)
  assert.equal(calls.some(([type])=>type==='ledger'),false)
 }
 const calls=scenario(t,{read(stage,signal,receipt){return stage==='version'?{data:receipt.data}:receipt}})
 await assert.rejects(getArtistSigningDispatchPreflight(input),/version not accessible/)
 assert.equal(calls.some(([type])=>type==='ledger'),false)
})
