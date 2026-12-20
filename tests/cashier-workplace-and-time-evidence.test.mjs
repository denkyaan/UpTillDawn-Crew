import {test} from 'node:test'
import assert from 'node:assert/strict'
import {ownWorkplaceExportRows,scopedOwnWorkplaceExportRows} from '../lib/sales/own-register-workplace-export.ts'
import {salesExportTime,salesInstant} from '../lib/sales/recorded-time.ts'

const drawerId=(n)=>'e7110000-0000-4000-8000-'+String(n).padStart(12,'0')
const sums=(receiptCount,originalCashSalesCents,bookedCashCents,issuedHalfUnits=0,redeemedHalfUnits=0)=>({
 receiptCount,originalCashSalesCents,bookedCashCents,issuedHalfUnits,redeemedHalfUnits,
})
const bar=sums(2,0,0,0,7),tokens=sums(1,1000,1000,10),merch=sums(1,1198,1200)
const all={stations:{tokens,bar,merch}},empty={stations:{tokens:sums(0,0,0),bar:sums(0,0,0),merch:sums(0,0,0)}}
const ids={bar:drawerId(1),tokens:drawerId(2),merch:drawerId(3)}
const row=(station,totals=all.stations[station],id=ids[station])=>({workplaceId:id,station,...totals})
const payload=bookedWorkplaces=>({report:{bookedWorkplaces}})
const roster=new Map([[ids.bar,'Hoofdbar'],[ids.tokens,'Bonnenbalie']])

test('the event cash export separates paper activity, cash rounding and missing workplace names',()=>{
 const rows=ownWorkplaceExportRows(payload([row('bar'),row('tokens'),row('merch')]),all,roster)
 assert.deepEqual(rows.slice(-3),[
  ['Hoofdbar',ids.bar,'Drank',2,0,0,0,0,3.5],
  ['Bonnenbalie',ids.tokens,'Tokens',1,10,10,0,5,0],
  ['Naam niet beschikbaar',ids.merch,'Merch',1,11.98,12,0.02,0,0],
 ])
 assert.match(ownWorkplaceExportRows(payload([]),empty,roster).at(-1)[0],/Geen geboekte bonnen/)
 assert.match(ownWorkplaceExportRows(payload([]),'inactive',roster).at(-1)[0],/Geen actieve eigen kassa/)
 assert.match(scopedOwnWorkplaceExportRows('inactive',{id:ids.bar,name:'Hoofdbar'})[0][0],/deze werkplek/)
 const reassigned=scopedOwnWorkplaceExportRows(all,{id:ids.bar,name:'Hoofdbar'})
 assert.deepEqual(reassigned.slice(-3).map(([name,id,station])=>[name,id,station]),[
  ['Hoofdbar',ids.bar,'Tokens'],['Hoofdbar',ids.bar,'Drank'],['Hoofdbar',ids.bar,'Merch'],
 ])
})

test('the event export withholds an incomplete workplace split instead of publishing a partial cash count',()=>{
 const valid=row('merch')
 const validOthers=[row('bar'),row('tokens')]
 const {bookedCashCents:missing,...missingCash}=valid
 assert.equal(missing,1200)
 for(const rows of [
  null,Array.from({length:501},()=>valid),[...validOthers], [...validOthers,null],
  [...validOthers,{...valid,operatorName:'not included'}],[...validOthers,missingCash],
  [...validOthers,{...valid,workplaceId:null}],[...validOthers,{...valid,workplaceId:'old-workplace-key'}],
  [...validOthers,{...valid,station:'entrance'}],[...validOthers,valid,valid],
  [...validOthers,{...valid,receiptCount:0}],[...validOthers,{...valid,receiptCount:'1'}],
  [...validOthers,{...valid,originalCashSalesCents:-1}],[...validOthers,{...valid,bookedCashCents:12.5}],
  [...validOthers,{...valid,issuedHalfUnits:2}],[...validOthers,{...valid,redeemedHalfUnits:1}],
  [...validOthers,{...valid,bookedCashCents:1201}],
  [row('bar',sums(2,2,2,0,7)),row('tokens'),valid],
  [row('bar'),row('tokens',sums(1,1000,1000,9)),valid],
 ]){
  const actual=ownWorkplaceExportRows(payload(rows),all,roster)
  assert.equal(actual.length,3,JSON.stringify(rows)?.slice(0,300))
  assert.match(actual.at(-1)[0],/Uitsplitsing per werkplek niet bevestigd/)
 }
})

test('the export rejects totals that cannot be represented precisely as currency minor units',()=>{
 const almostMax=Number.MAX_SAFE_INTEGER-1
 const first=row('merch',sums(1,almostMax,almostMax)),second=row('merch',sums(1,4,4),drawerId(4))
 const invalid=ownWorkplaceExportRows(payload([first,second]),empty,roster)
 assert.equal(invalid.length,3)
 assert.match(invalid.at(-1)[0],/Uitsplitsing per werkplek niet bevestigd/)
})

test('cashier exports disambiguate repeated Brussels wall-clock times with their original UTC values',()=>{
 const samples=[
  ['2026-03-29T00:55:00Z','2026-03-29T01:55:00.000Z','2026-03-29T00:55:00.000Z'],
  ['2026-03-29T01:05:00Z','2026-03-29T03:05:00.000Z','2026-03-29T01:05:00.000Z'],
  ['2026-10-25T02:25:00.345012+02:00','2026-10-25T02:25:00.345Z','2026-10-25T00:25:00.345012Z'],
  ['2026-10-25T02:25:00.345012+01:00','2026-10-25T02:25:00.345Z','2026-10-25T01:25:00.345012Z'],
  ['2028-02-29T23:55:00-01:00','2028-03-01T01:55:00.000Z','2028-03-01T00:55:00.000Z'],
 ]
 for(const [stamp,wall,utc] of samples){
  const result=salesExportTime(stamp)
  assert.equal(result?.wallClock.toISOString(),wall)
  assert.equal(result?.utc,utc)
 }
 for(const invalid of [undefined,{},'2026-12-01T12:00:00','2026-02-29T12:00:00Z','2026-04-31T12:00:00Z',
  '2026-00-01T12:00:00Z','2026-13-01T12:00:00Z','2026-04-00T12:00:00Z','2026-03-29T25:30:00+02:00','2026-06-08T21:30:00+00:91']){
  assert.equal(salesInstant(invalid),null)
  assert.equal(salesExportTime(invalid),null)
 }
})
