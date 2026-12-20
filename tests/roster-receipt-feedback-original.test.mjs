import test from 'node:test'
import assert from 'node:assert/strict'
import {confirmRosterAction,readRosterReview,rosterActionUnconfirmedResponse,rosterReviewUnavailableResponse} from '../lib/administration/roster-action-receipt.ts'

const key='71000000-0000-4000-8000-000000000001'
const ok=data=>Promise.resolve({data,error:null})

test('an original roster client without SDK retry hooks can still confirm one exact UUID or void result',async()=>{
 let calls=0
 await confirmRosterAction(()=>{calls++;return ok(key)},'create','Fixture rejected')
 await confirmRosterAction(()=>{calls++;return ok(null)},'transition','Fixture rejected')
 assert.equal(calls,2)
 const missing=await readRosterReview(async()=>({data:null,error:null}))
 assert.deepEqual(missing,{data:null,error:null})
 assert.equal(calls,2)
})

test('roster recovery reports the saved page language and falls back when no locale was chosen',async()=>{
 for(const [headers,expected] of [
  [{},['Controleer het voorstel','Er is niets gewijzigd']],
  [{cookie:'interface=compact; uptilldawn-language=fr','accept-language':'de'},['Vérifiez la proposition','Rien n’a été modifié']],
  [{cookie:'interface=compact','accept-language':'de-DE'},['Prüfe den Vorschlag','Es wurde nichts geändert']],
 ]){
  const request=new Request('https://crew.fixture.invalid/rosters',{headers})
  const uncertain=rosterActionUnconfirmedResponse(request)
  const unavailable=rosterReviewUnavailableResponse(request)
  for(const [response,status,code,copy] of [
   [uncertain,409,'roster_action_unconfirmed',expected[0]],
   [unavailable,503,'roster_review_unavailable',expected[1]],
  ]){
   assert.equal(response.status,status)
   assert.equal(response.headers.get('cache-control'),'private, no-store')
   const body=await response.json()
   assert.equal(body.code,code)
   assert.ok(body.error.includes(copy))
  }
 }
})
