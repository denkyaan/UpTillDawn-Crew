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
 '@/lib/actions/auth':'export const getCurrentUser=async()=>'+fixture+'.user',
 '@/lib/supabase/crew-server':'export const createClient=async()=>'+fixture+'.db',
 './contract-signing-supabase':'export const authorizedSigningLedger=async()=>({load:async input=>'+fixture+'.load(input)})',
 './documenso':'export const signingDispatchEnabled=()=>'+fixture+'.enabled',
}
const hooks=registerHooks({resolve(id,ctx,next){
 if(Object.hasOwn(stubs,id))return {url:'data:text/javascript,'+encodeURIComponent(stubs[id]),shortCircuit:true}
 if(id==='@/lib/portal-access')return next(new URL('../lib/portal-access.ts',import.meta.url).href,ctx)
 return next(id,ctx)
}})
const {getArtistSigningDispatchPreflight}=await import('../lib/administration/contract-signing-operator-preflight.ts').finally(()=>hooks.deregister())
const booking='53b30cb6-41d3-44a4-a645-e42297dbff23',version='55af0bc4-bb6f-469c-91b3-23e58329b677'
const input={bookingId:booking,agreementVersionId:version}
function scenario(t,{row={},error=null,record=null,user={isAdmin:true,approved:true},assignments=[],enabled=false}={}){
 const calls=[]
 const current={user,enabled,load:async identity=>{calls.push(['ledger',identity]);return record},db:{
  rpc:async key=>{calls.push(['rpc',key]);return {data:assignments,error:null}},
  from(table){
   calls.push(['from',table])
   const q={select(){return q},eq(key,value){calls.push([key,value]);return q},
    retry(value){assert.equal(value,false);return q},abortSignal(value){assert.ok(value instanceof AbortSignal);return q},
    maybeSingle:async()=>({data:{id:version,booking_id:booking,version_number:2,approved_at:null,...row},error})}
   return q
  }
 }}
 globalThis.artistSigningPreflightFixture=current
 t.after(()=>delete globalThis.artistSigningPreflightFixture)
 return calls
}
test('selected approved signing version is read-only and normalized consistently',async t=>{
 const calls=scenario(t,{row:{approved_at:'2026-01-01'},record:{state:'sent',envelopeId:'fixture'},enabled:true})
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
