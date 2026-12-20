import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const evidence=readFileSync('lib/administration/assistant-evidence.ts','utf8')
const route=readFileSync('app/api/administration/assistant/route.ts','utf8')
test('administration AI uses exact head-only counts with explicit statuses',()=>{
 for(const table of ['admin_financial_documents','admin_artist_bookings','admin_roster_proposals','timesheets']){
  assert.ok(route.includes('db.from("'+table+'").select("id",{count:"exact",head:true})'),table)
 }
 for(const key of ['financialDocumentsAwaitingCompletion','artistBookingsInProgress','submittedRosterProposals','submittedTimesheets']){
  assert.match(route,new RegExp(key+':'))
 }
 assert.match(route,/Counts marked complete=true are exact for their explicitly listed statuses only/)
})
test('count errors and impossible totals are represented as unavailable, not zero',()=>{
 assert.match(evidence,/!Number\.isSafeInteger\(count\)\|\|count<0/)
 assert.match(evidence,/available:false/)
 for(const variable of ['financialDocumentCount','openArtistBookingCount','pendingRosterCount']){
  assert.ok(route.includes('assistantExactCount('+variable))
 }
})

test('partial database replies cannot supply authoritative lists or exact counts',async()=>{
 const {assistantSample,assistantExactCount,hasAssistantEvidence}=await import('../lib/administration/assistant-evidence.ts')
 for(const value of [undefined,null,{data:[],count:0},{data:[{id:'one'}],count:1,error:false}]){
  const read={status:'fulfilled',value}
  assert.deepEqual(assistantSample(read),{available:false})
  assert.deepEqual(assistantExactCount(read),{available:false})
  assert.equal(hasAssistantEvidence([read]),false)
 }
 const confirmed={status:'fulfilled',value:{data:[],count:0,error:null}}
 assert.deepEqual(assistantSample(confirmed),[])
 assert.deepEqual(assistantExactCount(confirmed),{count:0,complete:true})
 assert.equal(hasAssistantEvidence([confirmed]),true)
})
