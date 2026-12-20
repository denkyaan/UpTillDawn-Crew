import test from 'node:test'
import assert from 'node:assert/strict'
import {nativeArtistContractPrint} from '../modern/src/api/native-artist-agreements.ts'

const key=n=>'d7000000-0000-4000-8000-'+String(n).padStart(12,'0')
const [booking,version,other]=[1,2,3].map(key)
const ok=data=>({data,error:null})
const snapshot={
 agreement_payment_terms:'After the performance',agreement_cancellation_terms:'Written notice',
 agreement_liability_terms:'As agreed',agreement_governing_law:'Belgium',
 event_name:' Community Jazz & Friends ',event_start_at:'2026-03-01T22:00:00+01:00',
 agency_name:' Zürich Artists ',agency_email:'Bookings@Agency.Example.Invalid',
 fee_amount:1250,currency:'EUR',
}
const approved={id:version,version_number:4,approved_at:'2026-02-20T14:00:00Z',snapshot}
function fixture(result){
 const calls=[]
 const query={
  select(columns){calls.push(['select',columns]);return query},
  eq(column,value){calls.push(['eq',column,value]);return query},
  retry(value){calls.push(['retry',value]);return query},
  abortSignal(signal){calls.push(['signal',signal]);return query},
  async maybeSingle(){return typeof result==='function'?result():result},
 }
 return {calls,db:{
  from(table){calls.push(['from',table]);return query},
  storage:{from(){assert.fail('Print preview must not read or publish an archive')}},
 }}
}
const expectedReads=[
 ['from','admin_artist_agreement_versions'],['select','id,version_number,snapshot,approved_at'],
 ['eq','id',version],['eq','booking_id',booking],
]
test('Original native printable agreement uses the approved version, saved terms, display names and optional fee',async()=>{
 for(const [fee,issuer,planned] of [[1250,undefined,true],[null,'Desk@Crew.Example.Invalid',false],[0,undefined,true],['1250',undefined,false]]){
  const desk=fixture(ok({...approved,snapshot:{...snapshot,fee_amount:fee}}))
  const result=await nativeArtistContractPrint(desk.db,booking,version,issuer)
  assert.equal(result.status,200)
  assert.equal(result.headers.get('cache-control'),'private, no-store')
  assert.equal(result.headers.get('content-disposition'),'inline; filename="agreement-4.html"')
  assert.match(result.headers.get('content-type'),/^text\/html/)
  const html=await result.text()
  for(const display of ['Community Jazz &amp; Friends','Zürich Artists','bookings@agency.example.invalid','After the performance','Written notice','Belgium',
   issuer?'desk@crew.example.invalid':'contracts@uptilldawn.be',`artist-${version}-v4`])assert.ok(html.includes(display),display)
  if(planned)assert.match(html,new RegExp('Agreed fee: '+fee+' EUR'))
  else assert.doesNotMatch(html,/Agreed fee:/)
  assert.deepEqual(desk.calls,expectedReads)
 }
})

test('Original native agreement print distinguishes unavailable source records from versions without a complete approved snapshot',async()=>{
 for(const [reply,status] of [
  [{data:null,error:{code:'PGRST000'}},503],
  [ok({...approved,version_number:0}),503],[ok({...approved,version_number:1.5}),503],
  [ok({...approved,version_number:'4'}),503],
  [ok(null),404],[ok({...approved,id:other}),404],[ok({...approved,approved_at:null}),404],
  [ok({...approved,snapshot:null}),404],[ok({...approved,snapshot:[]}),404],[ok({...approved,snapshot:'loading'}),404],
  ...['agreement_payment_terms','agreement_cancellation_terms','agreement_liability_terms','agreement_governing_law']
   .map(term=>[ok({...approved,snapshot:{...snapshot,[term]:null}}),404]),
  [ok({...approved,snapshot:{...snapshot,agency_email:'not configured'}}),404],
  [ok({...approved,snapshot:{...snapshot,event_start_at:'2026-02-31'}}),404],
 ]){
  const desk=fixture(reply)
  const result=await nativeArtistContractPrint(desk.db,booking,version)
  assert.equal(result.status,status)
  assert.equal(result.headers.get('cache-control'),'private, no-store')
  assert.equal(result.headers.get('content-disposition'),null)
  if(status===503)assert.deepEqual(await result.json(),{error:'contract_read_unavailable'})
  else assert.equal(await result.text(),'Not found')
  assert.deepEqual(desk.calls,expectedReads)
 }
})

test('Original native artist printable version stays unavailable after the viewer closes during its read',async()=>{
 const started=Promise.withResolvers(),pending=Promise.withResolvers(),view=new AbortController()
 const desk=fixture(()=>{started.resolve();return pending.promise})
 const request=nativeArtistContractPrint(desk.db,booking,version,undefined,view.signal)
 await started.promise
 view.abort()
 pending.resolve(ok(approved))
 const result=await request
 assert.equal(result.status,503)
 assert.deepEqual(await result.json(),{error:'contract_read_unavailable'})
 assert.deepEqual(desk.calls,[...expectedReads,['retry',false],['signal',view.signal]])
})
