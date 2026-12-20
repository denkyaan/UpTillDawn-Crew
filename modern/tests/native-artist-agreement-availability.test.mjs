import test from 'node:test'
import assert from 'node:assert/strict'
import {nativeArtistContractArchive,nativeArtistContractPrint} from '../src/api/native-artist-agreements.ts'

const booking='25b2c4a0-2222-4222-8222-222222222222'
const revision='25b2c4a0-3333-4333-8333-333333333333'
const snapshot={
 agreement_payment_terms:'Payment conditions as approved',
 agreement_cancellation_terms:'Cancel up to 14 days before event',
 agreement_liability_terms:'Each party is responsible for its own material',
 agreement_governing_law:'Belgian law',
 event_name:'Fictional Venue Event',event_start_at:'2028-07-14T20:00:00Z',
 agency_name:'Fixture Agency',agency_email:'booking@example.invalid',
}
const saved={id:revision,version_number:4,approved_at:'2025-06-11T09:00:00Z',snapshot}
const versionReply=data=>({data,error:null})
const archiveRequest=new Request('https://fixture.invalid/administration/artists/'+booking+'/agreement/archive/'+revision)
function store(reply,after){
 const reads=[]
 const db={from(table){
  assert.equal(table,'admin_artist_agreement_versions')
  const filters=[]
  let fields,signal
  const query={
   select(value){fields=value;return query},
   eq(key,value){filters.push([key,value]);return query},
   retry(value){assert.equal(value,false);return query},
   abortSignal(value){signal=value;return query},
   async maybeSingle(){reads.push({fields,filters,signal});after?.();return reply},
  }
  return query
 },get storage(){assert.fail('Incomplete archival read attempted storage')}}
 return {db,reads}
}

test('artist agreement preview distinguishes unavailable versions, unapproved drafts and incomplete documents',async()=>{
 for(const [reply,status] of [
  [{data:null,error:{message:'Offline fixture'}},503],
  [versionReply(null),404],[versionReply({...saved,approved_at:null}),404],
  [versionReply({...saved,version_number:0}),503],
  [versionReply({...saved,version_number:4.5}),503],
  [versionReply({...saved,snapshot:null}),404],
  [versionReply({...saved,snapshot:'Not synchronized yet'}),404],
  [versionReply({...saved,snapshot:[]}),404],
  [versionReply({...saved,snapshot:{...snapshot,agreement_payment_terms:null}}),404],
  [versionReply({...saved,snapshot:{...snapshot,agency_email:'Awaiting contact'}}),404],
 ]){
  const f=store(reply),signal=new AbortController().signal
  const result=await nativeArtistContractPrint(f.db,booking,revision,undefined,signal)
  assert.equal(result.status,status,JSON.stringify(reply))
  assert.equal(result.headers.get('cache-control'),'private, no-store')
  assert.equal(result.headers.get('content-disposition'),null)
  assert.equal(result.headers.get('location'),null)
  assert.deepEqual(f.reads,[{fields:'id,version_number,snapshot,approved_at',filters:[['id',revision],['booking_id',booking]],signal}])
 }
 const f=store(versionReply(saved))
 const confirmed=await nativeArtistContractPrint(f.db,booking,revision,'contracts@example.invalid')
 assert.equal(confirmed.status,200)
 assert.equal(confirmed.headers.get('content-disposition'),'inline; filename="agreement-4.html"')
 const html=await confirmed.text()
 assert.match(html,/Fictional Venue Event/)
 assert.match(html,/Fixture Agency/)
 assert.doesNotMatch(html,/Agreed fee:/)
})

test('interrupted artist revision reads and missing archive selection never trigger a download',async()=>{
 for(const [reply,stop,status] of [
  [{data:null,error:{message:'Offline fixture'}},false,503],
  [versionReply({...saved,approved_at:null}),false,404],
  [versionReply({...saved,version_number:0}),false,503],
  [versionReply(saved),true,503],
  [versionReply(saved),false,404],
 ]){
  const controller=new AbortController()
  const f=store(reply,()=>{if(stop)controller.abort()})
  const result=await nativeArtistContractArchive(f.db,archiveRequest,booking,revision,controller.signal)
  assert.equal(result.status,status)
  assert.equal(result.headers.get('content-disposition'),null)
  assert.equal(result.headers.get('cache-control'),'private, no-store')
  assert.deepEqual(f.reads,[{fields:'id,version_number,approved_at',filters:[['id',revision],['booking_id',booking]],signal:controller.signal}])
 }
 const controller=new AbortController()
 const cancelled=store(versionReply(saved),()=>controller.abort())
 const preview=await nativeArtistContractPrint(cancelled.db,booking,revision,undefined,controller.signal)
 assert.equal(preview.status,503)
 assert.equal(preview.headers.get('content-disposition'),null)
 assert.deepEqual(await preview.json(),{error:'contract_read_unavailable'})
})
