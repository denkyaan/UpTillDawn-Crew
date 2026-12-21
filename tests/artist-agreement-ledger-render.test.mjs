import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,readFileSync} from 'node:fs'
import {registerHooks} from 'node:module'
import ts from 'typescript'
import {renderToStaticMarkup} from 'react-dom/server'

const file=new URL('../app/(app)/portals/administration/modules/artists/[id]/agreement/page.tsx',import.meta.url).href
const slot=Symbol.for('upt.artist.ledger.fixture'),state='globalThis[Symbol.for("upt.artist.ledger.fixture")]'
const unavailableFile=new URL('../components/administration/administration-unavailable.tsx',import.meta.url).href
const fixtures={
 'next/link':'import {createElement} from '+JSON.stringify(import.meta.resolve('react'))+';export default props=>createElement("a",props)',
 'next/navigation':'export function redirect(path){throw Error("REDIRECT:"+path)};export function notFound(){throw Error("NOT_FOUND")}',
 'next/cache':'export function revalidatePath(){throw Error("unexpected write")}',
 '@/lib/actions/auth':'export const getCurrentUser=async()=>'+state+'.actor',
 '@/lib/supabase/crew-server':'export const createClient=async()=>'+state+'.db',
 '@/lib/server-locale':'export const requestUiLocale=async()=>'+state+'.locale',
 '@/components/administration/artist-agreement-snapshot-form':'export const ArtistAgreementSnapshotForm=({children})=>children',
 '@/components/administration/signing-status-check':'import {createElement} from '+JSON.stringify(import.meta.resolve('react'))+';export const SigningStatusCheck=({versionId})=>createElement("button",{"data-fixture-check":versionId})',
 '@/lib/administration/documenso':'export const checkSigningConnection=()=>'+state+'.connection();export const signingDispatchEnabled=()=>false',
 '@/lib/administration/contract-signing-refresh':'export function refreshContractSigningStatus(){throw Error("Unexpected refresh")}',
 '@/lib/administration/contract-approval-verifier':'export function createApprovedArtistVersionVerifier(){throw Error("Unexpected approval read")}',
}
const root=new URL('../',import.meta.url)
const hook=registerHooks({
 resolve(id,context,next){
  if(context.parentURL&&decodeURI(context.parentURL)===file&&Object.hasOwn(fixtures,id))
   return {url:'data:text/javascript,'+encodeURIComponent(fixtures[id]),shortCircuit:true}
  if(id==='@/components/administration/administration-unavailable')return next(unavailableFile,context)
  if(id.startsWith('@/'))return next(new URL(id.slice(2)+'.ts',root).href,context)
  if(id.startsWith('.')&&!/\.[a-z]+$/i.test(id)&&context.parentURL?.startsWith(root.href)){
   const candidate=new URL(id+'.ts',context.parentURL)
   if(existsSync(candidate))return next(candidate.href,context)
  }
  return next(id,context)
 },
 load(url,context,next){
  if(decodeURI(url)!==file&&url!==unavailableFile)return next(url,context)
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
const booking={id:bookingId,event_id:eventId,agency_contact_id:agencyId,artist_name:'Fixture artist',status:'confirmed',
   performance_at:stamp,fee_amount:140,currency:'EUR',internal_notes:null,rider_notes:'Fixture rider',updated_at:stamp,
   agreement_payment_terms:'Fixture',agreement_cancellation_terms:'Fixture',agreement_liability_terms:'Fixture',agreement_governing_law:'Fixture'}
async function render(ledger,locale='en',admin=false,overrides={},options={}){
 const replies={
  admin_artist_bookings:ack(booking),
  events:ack({name:'Fixture event',start_at:stamp}),
  admin_counterparties:ack({name:'Fixture agency',email:'bookings@example.invalid'}),
  admin_artist_agreement_versions:ack(versions),
  admin_artist_agreement_signature_requests:ack([]),
  administration_contract_signing_requests:ledger,...overrides,
 }
 const ctx={actor:{id:user,realIsAdmin:true,isAdmin:true,approved:true,isOwner:false},locale,connection:()=>options.connection?.()??Promise.resolve({configured:false}),db:{from(table){
  assert.ok(Object.hasOwn(replies,table),table)
  options.reads?.push(table)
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

const headings={nl:'Concept boekingsafspraak',fr:'Projet d’accord de réservation',en:'Booking agreement draft',de:'Entwurf der Buchungsvereinbarung'}
const retryLabels={nl:'Opnieuw proberen',fr:'Réessayer',en:'Try again',de:'Erneut versuchen'}
test('agreement recovery keeps the current portal after an unacknowledged or contradictory version list',async()=>{
 for(const [locale,heading] of Object.entries(headings))for(const admin of [false,true]){
  for(const payload of [
   {data:versions}, ack([{id:version1,snapshot:{uncertain:true}}]),
   ack([{...versions[0],version_number:0}]),
   ack([versions[0],{...versions[1],version_number:2}]),ack([versions[0],{...versions[0],version_number:4}]),
  ]){
   const reads=[]
   const failed=await render(ack([]),locale,admin,{admin_artist_agreement_versions:payload},{reads})
   assert.ok(failed.includes('href=""'),locale)
   assert.ok(failed.includes(retryLabels[locale]),locale)
   assert.doesNotMatch(failed,/Fixture artist|name="version_id"/)
   assert.ok(!reads.includes('admin_artist_agreement_signature_requests'))
  }
  const recovered=await render(ack([]),locale,admin)
  assert.ok(recovered.includes(heading),locale)
  assert.match(recovered,/Fixture artist/)
  assert.match(recovered,/Fixture agency/)
  assert.match(recovered,/Fixture event/)
  assert.match(recovered,/<strong>2<\/strong>.*<strong>1<\/strong>/)
  assert.doesNotMatch(recovered,/href=""/)
 }
})

test('Original agreement distinguishes absent booking, missing event/agency information, and timed-out read receipts',async()=>{
 const failure={data:null,error:{code:'timeout'}}
 const base='/portals/administration/modules/artists/'+bookingId
 for(const admin of [false,true]){
  const missingBooking=render(ack([]),'en',admin,{admin_artist_bookings:ack(null)})
  await assert.rejects(missingBooking,{message:'NOT_FOUND'})
  for(const name of ['admin_artist_bookings','events','admin_counterparties','admin_artist_agreement_versions']){
   for(const receipt of [failure,{data:null}]){
    const reads=[]
    const html=await render(ack([]),'en',admin,{[name]:receipt},{reads,connection:()=>assert.fail('Unconfirmed required reads must not check service readiness')})
    assert.match(html,/href=""[^>]*>Try again</)
    assert.ok(html.includes(admin?'You are still in this event in Admin.':'You are still in Administration.'))
    assert.doesNotMatch(html,/Fixture artist/)
    assert.ok(!reads.includes('admin_artist_agreement_signature_requests'))
   }
  }
  const reads=[]
  const empty=await render(ack([]),'en',admin,{
   admin_artist_bookings:ack({...booking,status:'negotiating',agency_contact_id:null,fee_amount:null,performance_at:null,
    rider_notes:null,agreement_payment_terms:null,agreement_cancellation_terms:null,agreement_liability_terms:null,agreement_governing_law:null}),
   events:ack(null),admin_artist_agreement_versions:ack([]),
  },{reads})
  assert.match(empty,/Fixture artist/)
  assert.match(empty,/<li>Agency<\/li>/)
  assert.match(empty,/<li>Event<\/li>/)
  assert.match(empty,/<li>Agreed fee<\/li>/)
  assert.match(empty,/Save conditions/)
  assert.doesNotMatch(empty,/Save new draft version|name="recipient_email"|data-signing-history-retry/)
  assert.deepEqual(reads,['admin_artist_bookings','events','admin_artist_agreement_versions'])
  const filled=await render(ack([]),'en',admin,{admin_artist_agreement_versions:ack([])})
  assert.match(filled,/Save new draft version/)
  assert.doesNotMatch(filled,/data-signing-history-retry|name="recipient_email"/)
  if(!admin)assert.ok(filled.includes('href="'+base+'"'))
 }
})

test('Original agreement renders confirmed version eligibility and identifies pending versions without signing',async()=>{
 const pending={...versionRow(version2,2),approved_at:null,created_by:id(8),snapshot:{note:'Fixture snapshot'}}
 for(const admin of [false,true]){
  const current=await render(ack([]),'en',admin,{
   admin_artist_bookings:ack({...booking,status:'negotiating'}),
   admin_artist_agreement_versions:ack([pending,versions[1]]),
   admin_artist_agreement_signature_requests:ack([
     {id:id(20),agreement_version_id:version1,recipient_email:'prepared@example.invalid',status:'prepared',created_at:stamp},
     {id:id(21),agreement_version_id:version1,recipient_email:'cancelled@example.invalid',status:'cancelled',created_at:stamp},
   ]),
  })
  assert.match(current,/Save conditions/)
  assert.match(current,/Save new draft version/)
  assert.match(current,/Fixture snapshot/)
  assert.match(current,/Approve internally/)
  assert.match(current,/Internally approved/)
  assert.match(current,/Print preview/)
  assert.match(current,/name="recipient_email"[^>]*value="bookings@example.invalid"/)
  assert.match(current,/prepared@example.invalid.*Cancel preparation/)
  assert.match(current,/cancelled@example.invalid.*Cancelled/)
  assert.doesNotMatch(current,/data-signing-history-retry/)
  if(admin)assert.ok(current.includes('artists=signing&amp;booking='+bookingId))
  const own=await render(ack([]),'en',admin,{
   admin_artist_bookings:ack({...booking,status:'cancelled'}),
   admin_artist_agreement_versions:ack([{...pending,created_by:user}]),
  })
  assert.match(own,/Awaiting another approver/)
  assert.doesNotMatch(own,/Save new draft version|Save conditions|name="recipient_email"|>Approve internally</)
  const missingAddress=await render(ack([]),'en',admin,{admin_counterparties:ack({name:'Fixture agency',email:null})})
  assert.match(missingAddress,/First add a valid agency email address/)
  assert.doesNotMatch(missingAddress,/name="recipient_email"/)
 }
})

test('optional signing connection observations preserve agreement details and expose retry on confirmed temporary states',async()=>{
 for(const [connection,copy,retry] of [
  [{configured:true,healthy:true,certificateReady:true},'Signing server reachable',false],
  [{configured:true,healthy:true,certificateReady:false,reason:'certificate_unverified'},'certificate could not be verified',true],
  [{configured:true,healthy:true,certificateReady:false,reason:'certificate_missing'},'certificate is not ready',true],
  [{configured:true,healthy:false,certificateReady:false,reason:'unreachable'},'signing server could not be reached',true],
  [{configured:true,healthy:false,certificateReady:false},'Signing server not ready',true],
  [new Error('fixture none'), 'Could not check the connection',true],
 ]){
  const html=await render(ack([]),'en',false,{},{
   connection:()=>connection instanceof Error?Promise.reject(connection):Promise.resolve(connection),
  })
  assert.ok(html.includes(copy),copy)
  assert.match(html,/Fixture artist/)
  assert.equal(html.includes('data-signing-connection-retry'),retry)
 }
})

test('Original agreement draft readiness agrees with the actual fee and timestamp rules',async()=>{
 const copies={en:['Save new draft version','Agreed fee','Performance','Event','Internally approved'],
  nl:['Nieuwe conceptversie vastleggen','Afgesproken vergoeding','Optreden','Evenement','Intern goedgekeurd'],
  fr:['Enregistrer une version du projet','Cachet convenu','Prestation','Événement','Approuvé en interne'],
  de:['Neue Entwurfsversion speichern','Vereinbarte Gage','Auftritt','Veranstaltung','Intern genehmigt']}
 for(const admin of [false,true])for(const [locale,[save,fee,performance,event,approved]] of Object.entries(copies)){
  const scenarios=[
   [{fee_amount:1_000_000_000},{},fee],
   [{performance_at:'2030-02-30T19:00:00Z'},{},performance],
   [{},{events:ack({name:'Fixture event',start_at:'2030-02-30T19:00:00Z'})},event],
  ]
  for(const [patch,extra,missing] of scenarios){
   const html=await render(ack([]),locale,admin,{admin_artist_bookings:ack({...booking,...patch}),...extra})
   assert.ok(html.includes('<li>'+missing+'</li>'),locale+' '+missing)
   assert.ok(!html.includes(save),locale+' '+save)
  }
  for(const amount of ['140.50',0]){
   const html=await render(ack([]),locale,admin,{admin_artist_bookings:ack({...booking,fee_amount:amount,
    performance_at:'2030-01-03T19:00:00.123456+01:00'})})
   assert.ok(html.includes(save),locale+' '+save)
   assert.ok(!html.includes('<li>'+fee+'</li>'))
  }
  const invalidApproval=await render(ack([]),locale,admin,{
   admin_artist_agreement_versions:ack([{...versions[0],approved_at:'2030-02-30T20:00:00Z'}]),
  })
  assert.ok(!invalidApproval.includes(approved))
  assert.doesNotMatch(invalidApproval,/name="recipient_email"/)
 }
})

test('Original agreement separates confirmed preparations from an interrupted read and keeps recovery in the active portal',async()=>{
 const row={id:id(20),agreement_version_id:version1,recipient_email:'prepared@example.invalid',status:'prepared',created_at:stamp}
 for(const [locale,warning] of [['nl','De ondertekenhistoriek is onvolledig'],['fr','historique des signatures est incomplet'],['en','The signing history is incomplete'],['de','Der Signaturverlauf ist unvollständig']]){
  for(const admin of [false,true]){
   const page=async receipt=>render(ack([]),locale,admin,{admin_artist_agreement_signature_requests:receipt})
   const unknown=await page({data:[row]})
   assert.ok(unknown.includes(warning),locale)
   assert.match(unknown,/Fixture artist/)
   assert.doesNotMatch(unknown,/prepared@example.invalid|name="request_id"/)
   const reload=unknown.match(/data-signing-history-retry[^>]*href="([^"]+)"/)?.[1]
   assert.ok(admin?reload?.includes('artists=agreement&amp;booking='+bookingId):reload==='/portals/administration/modules/artists/'+bookingId+'/agreement')
   const recovered=await page(ack([row]))
   assert.match(recovered,/prepared@example.invalid/)
   assert.match(recovered,/name="request_id"/)
   assert.doesNotMatch(recovered,/data-signing-history-retry/)
   const empty=await page(ack([]))
   assert.doesNotMatch(empty,/data-signing-history-retry|name="request_id"/)
  }
 }
})
