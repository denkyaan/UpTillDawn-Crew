import test from 'node:test'
import assert from 'node:assert/strict'
import {observeFacebookPreview,facebookPreviewCopy} from '../lib/events/facebook-preview.ts'
import {operationalClock} from '../lib/events/operational-clock.ts'
const base={sourceUrl:'https://www.facebook.com/events/5000',name:'  Synthetic event  ',venue:null,address:null,startAt:null,endAt:null,imageUrl:null}
const source=startAt=>({event:{...base,startAt}})
test('an event preview accepts confirmed partial details and does not invent blanks',()=>{
 assert.deepEqual(observeFacebookPreview({event:base}),{...base,name:'Synthetic event'})
 assert.equal(observeFacebookPreview({event:{...base,name:'   '}}),null)
 assert.equal(observeFacebookPreview({event:{...base,name:null,imageUrl:'https://example.invalid/art'}}),null)
 assert.equal(observeFacebookPreview({event:{...base,name:null,address:'  Location  '}})?.address,'Location')
})
test('unavailable or contradictory preview payloads are not interpreted as data',()=>{
 for(const data of [null,7,{}, {event:null}, {event:[]}, {event:{...base,sourceUrl:'  '}}, {event:{...base,address:{}}}, {event:{...base,endAt:undefined}}]){
  assert.equal(observeFacebookPreview(data),null)
 }
 for(const time of ['bad','2026-07-14','2026-07-14T18:00:00','2026-13-14T18:00:00Z']){
  assert.equal(observeFacebookPreview(source(time)),null)
 }
})
test('Brussels event time is independent of the browser and four locales have their own feedback',()=>{
 const utc='2026-07-14T18:00:00Z', offset='2026-07-14T20:00:00+02:00'
 assert.equal(observeFacebookPreview(source(utc))?.startAt,utc)
 assert.equal(observeFacebookPreview(source(offset))?.startAt,offset)
 for(const locale of ['nl','fr','en','de']){
  assert.match(operationalClock(utc,locale),/20:00:00/)
  assert.match(operationalClock('2026-01-14T18:00:00Z',locale),/19:00:00/)
  assert.equal(operationalClock(utc,locale),operationalClock(offset,locale))
 }
 assert.equal(new Set(Object.values(facebookPreviewCopy).map(row=>row.failed)).size,4)
})
