import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,readFileSync} from 'node:fs'
import {registerHooks} from 'node:module'
import ts from 'typescript'
import {renderToStaticMarkup} from 'react-dom/server'

const file=new URL('../app/(app)/portals/administration/modules/artists/[id]/agreement/page.tsx',import.meta.url).href
const slot=Symbol.for('upt.artist.ledger.fixture'),state='globalThis[Symbol.for("upt.artist.ledger.fixture")]'
const fixtures={
 'next/link':'import {createElement} from '+JSON.stringify(import.meta.resolve('react'))+';export default props=>createElement("a",props)',
 'next/navigation':'export function redirect(path){throw Error("REDIRECT:"+path)};export function notFound(){throw Error("NOT_FOUND")}',
 'next/cache':'export function revalidatePath(){throw Error("unexpected write")}',
 '@/lib/actions/auth':'export const getCurrentUser=async()=>'+state+'.actor',
 '@/lib/supabase/crew-server':'export const createClient=async()=>'+state+'.db',
 '@/lib/server-locale':'export const requestUiLocale=async()=>'+state+'.locale',
 '@/components/administration/administration-unavailable':'export const AdministrationUnavailable=()=>{throw Error("Unexpected full-page block")}',
 '@/components/administration/artist-agreement-snapshot-form':'export const ArtistAgreementSnapshotForm=({children})=>children',
 '@/components/administration/signing-status-check':'import {createElement} from '+JSON.stringify(import.meta.resolve('react'))+';export const SigningStatusCheck=({versionId})=>createElement("button",{"data-fixture-check":versionId})',
 '@/lib/administration/documenso':'export const checkSigningConnection=async()=>({configured:false});export const signingDispatchEnabled=()=>false',
 '@/lib/administration/contract-signing-refresh':'export function refreshContractSigningStatus(){throw Error("Unexpected refresh")}',
 '@/lib/administration/contract-approval-verifier':'export function createApprovedArtistVersionVerifier(){throw Error("Unexpected approval read")}',
}
const root=new URL('../',import.meta.url)
const hook=registerHooks({
 resolve(id,context,next){
  if(context.parentURL&&decodeURI(context.parentURL)===file&&Object.hasOwn(fixtures,id))
   return {url:'data:text/javascript,'+encodeURIComponent(fixtures[id]),shortCircuit:true}
  if(id.startsWith('@/'))return next(new URL(id.slice(2)+'.ts',root).href,context)
  if(id.startsWith('.')&&!/\.[a-z]+$/i.test(id)&&context.parentURL?.startsWith(root.href)){
   const candidate=new URL(id+'.ts',context.parentURL)
   if(existsSync(candidate))return next(candidate.href,context)
  }
  return next(id,context)
 },
 load(url,context,next){
  if(decodeURI(url)!==file)return next(url,context)
  return {format:'module',shortCircuit:true,source:ts.transpileModule(readFileSync(new URL(url),'utf8'),{compilerOptions:{
   jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,inlineSources:true,inlineSourceMap:true,
  }}).outputText}
 },
})
const {default:Agreement}=await import(file).finally(()=>hook.deregister())

const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0')
const [bookingId,eventId,agencyId,version1,version2,user]=[1,2,3,4,5,6].map(id)
const stamp='2030-01-03T19:00:00Z',approved_at='2030-01-03T19:30:00Z'
const ack=data=>({data,error:null})
const versionRow=(versionId,version_number)=>({id:versionId,version_number,created_at:stamp,approved_at,snapshot:{},created_by:user})
const receipt=(iid,document_version,status='sent',signed_pdf_path=null)=>({
 document_id:iid,document_version,status,signed_pdf_path,envelope_id:'fixture-envelope-'+document_version,
})
const signedPath=(versionId,version)=>'artist/'+versionId+'/v'+version+'/signed-'+'a'.repeat(64)+'.pdf'
const versions=[versionRow(version2,2),versionRow(version1,1)]
async function render(ledger,locale='en',admin=false){
 const replies={
  admin_artist_bookings:ack({id:bookingId,event_id:eventId,agency_contact_id:agencyId,artist_name:'Fixture artist',status:'confirmed',
   performance_at:stamp,fee_amount:140,currency:'EUR',internal_notes:null,rider_notes:'Fixture rider',updated_at:stamp,
   agreement_payment_terms:'Fixture',agreement_cancellation_terms:'Fixture',agreement_liability_terms:'Fixture',agreement_governing_law:'Fixture'}),
  events:ack({name:'Fixture event',start_at:stamp}),
  admin_counterparties:ack({name:'Fixture agency',email:'bookings@example.invalid'}),
  admin_artist_agreement_versions:ack(versions),
  admin_artist_agreement_signature_requests:ack([]),
  administration_contract_signing_requests:ledger,
 }
 const ctx={actor:{id:user,realIsAdmin:true,isAdmin:true,approved:true,isOwner:false},locale,db:{from(table){
  assert.ok(Object.hasOwn(replies,table),table)
  const q={select(){return q},eq(){return q},order(){return q},limit(){return q},in(){return q},
   retry(value){assert.equal(value,false);return q},abortSignal(signal){assert.ok(signal instanceof AbortSignal);return q},
   maybeSingle(){return q},then(resolve,reject){return Promise.resolve(replies[table]).then(resolve,reject)}}
  return q
 }}}
 globalThis[slot]=ctx
 try{
  return renderToStaticMarkup(await Agreement({params:Promise.resolve({id:bookingId,...(admin?{adminArtistEvent:eventId}:{})})}))
 }finally{delete globalThis[slot]}
}
const states=html=>[...html.matchAll(/data-signing-ledger-state="([^"]+)"/g)].map(([,value])=>value)
test('Wrong-version archive evidence must not display an archived claim or status controls for that version',async t=>{
 for(const [locale,warning,archived] of [
  ['nl','De ondertekenhistoriek is onvolledig','Ondertekend document gearchiveerd'],
  ['fr','L’historique des signatures est incomplet','Document signé archivé'],
  ['en','The signing history is incomplete','Signed document archived'],
  ['de','Der Signaturverlauf ist unvollständig','Signiertes Dokument archiviert'],
 ])await t.test(locale,async()=>{
  for(const [name,invalid] of [
   ['other agreement version',receipt(version2,2,'completed',signedPath(version1,1))],
   ['earlier revision',receipt(version2,2,'completed',signedPath(version2,1))],
   ['wrong archive category',receipt(version2,2,'completed',signedPath(version2,2).replace('/signed-','/draft-'))],
   ['missing registered envelope',{...receipt(version2,2,'completed',signedPath(version2,2)),envelope_id:null}],
  ]){
   const html=await render(ack([receipt(version1,1),invalid]),locale,true)
   assert.ok(!html.includes(archived),name)
   assert.ok(html.includes(warning),name)
   assert.deepEqual(states(html),['sent'])
   assert.match(html,new RegExp('data-fixture-check="'+version1+'"'))
   assert.doesNotMatch(html,new RegExp('data-fixture-check="'+version2+'"'))
   assert.ok(html.includes('artists=agreement&amp;booking='+bookingId))
  }
  const recovered=await render(ack([receipt(version2,2,'completed',signedPath(version2,2))]),locale,true)
  assert.ok(!recovered.includes(warning))
  assert.ok(recovered.includes(archived))
  assert.deepEqual(states(recovered),['completed'])
 })
})

test('Ambiguous ledger and missing acknowledgements retain independent agreement details and same-page retry',async()=>{
 for(const bad of [
  ack([receipt(version1,1),receipt(version2,2,'completed',signedPath(version2,2)),receipt(version2,2)]),
  {data:[receipt(version2,2,'completed',signedPath(version2,2))]},
  {data:null,error:{message:'unavailable'}},
 ]){
  const html=await render(bad)
  assert.match(html,/Fixture artist/)
  assert.match(html,/The signing history is incomplete/)
  assert.match(html,new RegExp('data-signing-history-retry[^>]*href="/portals/administration/modules/artists/'+bookingId+'/agreement"'))
  assert.doesNotMatch(html,/Signed document archived/)
  assert.deepEqual(states(html),bad.error||bad.data.length===1?[]:['sent'])
 }
 const empty=await render(ack([]))
 assert.doesNotMatch(empty,/The signing history is incomplete/)
 assert.deepEqual(states(empty),[])
})
