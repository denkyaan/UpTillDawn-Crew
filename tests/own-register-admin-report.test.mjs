import assert from 'node:assert/strict'
import {test} from 'node:test'
import {parseOwnRegisterAdminReport as parse, parseOwnRegisterReviewPage, ownRegisterStationPossible} from '../lib/sales/own-register-admin-report.ts'

const value=(receiptCount,originalCashSalesCents,bookedCashCents,issuedHalfUnits,redeemedHalfUnits)=>
 ({receiptCount,originalCashSalesCents,bookedCashCents,issuedHalfUnits,redeemedHalfUnits})

test('register revenue never mixes paper vouchers with booked cash or crosses scopes',()=>{
 const record={source:'own-register-receipts',scope:'event',eventId:'one',workplaceId:null,workSessionId:null,
  ...value(3,2238,2240,10,8),outstandingHalfUnits:2,stations:{
   tokens:value(1,1000,1000,10,0),bar:value(1,0,0,0,8),merch:value(1,1238,1240,0,0)
  }}
 const wrapped={status:'confirmed',report:record}
 const workplace='f3500000-0000-4000-8000-000000000001'
 const dto={caseId:'f3500000-0000-4000-8000-000000000002',receiptId:'f3500000-0000-4000-8000-000000000003',
  workplaceId:workplace,station:'merch',requestedAt:'2026-12-06T16:30:12.123456+00:00',reason:'wrong_items'}
 const row={...dto,eventId:'one'}
 assert.equal(parse(wrapped,'one',null)?.outstandingHalfUnits,2)
 const summary={total:1,wrong_items:1,wrong_tender:0,duplicate_suspected:0,other_discrepancy:0}
 assert.equal(parse(wrapped,'one',null)?.correctionSummary,null)
 assert.deepEqual(parse({...wrapped,correctionSummary:summary},'one',null)?.correctionSummary,summary)
 assert.deepEqual(parse({...wrapped,correctionSummary:{...summary,total:0,wrong_items:0}},'one',null)?.correctionSummary,
  {...summary,total:0,wrong_items:0})
 for(const invalid of [{...summary,total:0},{...summary,total:4,wrong_items:4},{...summary,wrong_items:'1'},
  {...summary,operator_id:'unwanted'},{}]){
  const parsed=parse({...wrapped,correctionSummary:invalid},'one',null)
  assert.equal(parsed?.totals.bookedCashCents,2240)
  assert.equal(parsed?.correctionSummary,null)
 }
 assert.deepEqual(parse({...wrapped,correctionSummary:summary,recentCorrections:[row]},'one',null)?.recentCorrections,[dto])
 const byDesk={...wrapped,report:{...record,scope:'workplace',workplaceId:workplace,outstandingHalfUnits:null},correctionSummary:summary}
 assert.deepEqual(parse({...byDesk,recentCorrections:[row]},'one',workplace)?.recentCorrections,[dto])
 assert.deepEqual(parse({...wrapped,correctionSummary:{...summary,total:0,wrong_items:0},recentCorrections:[]},'one',null)?.recentCorrections,[])
 for(const rows of [[],[row,row],[{...row,station:'cash'}],[{...row,reason:'wrong_tender'}],[{...row,requestedAt:'yesterday'}],
  [{...row,requestedAt:'2026-02-29T16:30:12Z'}],[{...row,requestedAt:'2026-12-06T24:00:00Z'}],
  [{...row,receiptId:'invalid'}],[{...row,eventId:'two'}],[{...row,requestedBy:row.caseId}],[{...row,workplaceId:row.receiptId}]]){
  const valid=parse({...byDesk,recentCorrections:rows},'one',workplace)
  assert.equal(valid?.recentCorrections,null)
  assert.equal(valid?.correctionSummary?.total,1)
  assert.equal(valid?.totals.bookedCashCents,2240)
 }
 assert.equal(parse(wrapped,'two',null),null)
 assert.equal(parse(wrapped,'one','workplace'),null)
 assert.equal(parse({status:'not_active'},'one',null),'inactive')
 assert.equal(parse({status:'confirmed',report:{...record,bookedCashCents:2238}},'one',null),null)
 assert.equal(parse({status:'confirmed',report:{...record,outstandingHalfUnits:8}},'one',null),null)
 const barOnly={...record,...record.stations.bar,scope:'workplace',workplaceId:'bar',outstandingHalfUnits:null,
  stations:{tokens:value(0,0,0,0,0),bar:record.stations.bar,merch:value(0,0,0,0,0)}}
 assert.equal(parse({status:'confirmed',report:barOnly},'one','bar')?.totals.redeemedHalfUnits,8)
 assert.equal(parse({status:'confirmed',report:{...barOnly,outstandingHalfUnits:0}},'one','bar'),null)
 assert.equal(parse({status:'not_active',report:record},'one',null),null)
 const reconfigured={...record,scope:'workplace',workplaceId:'bar',outstandingHalfUnits:null}
 assert.equal(parse({status:'confirmed',report:reconfigured},'one','bar')?.totals.receiptCount,3,
  'historical receipts survive station type changes inside the same exact workplace')

})

test('paper mismatch preserves cash, hides unsupported outstanding vouchers and is strictly event-scoped',()=>{
 const report={source:'own-register-receipts',scope:'event',eventId:'one',workplaceId:null,workSessionId:null,
  ...value(3,2238,2240,10,8),outstandingHalfUnits:null,
  stations:{tokens:value(1,1000,1000,10,0),bar:value(1,0,0,0,8),merch:value(1,1238,1240,0,0)}}
 const mismatch={recordedIssuedVouchers:6,legacyCollectedVouchers:1,state:'review'}
 const run=(r)=>parse({status:'confirmed',report:r},'one',null)
 assert.equal(run({...report,paperBalance:mismatch})?.totals.bookedCashCents,2240)
 assert.deepEqual(run({...report,paperBalance:mismatch})?.paperBalance,mismatch)
 assert.equal(run({...report,paperBalance:mismatch})?.outstandingHalfUnits,null)
 assert.equal(run({...report,outstandingHalfUnits:2,paperBalance:mismatch}),null)
 const clear={recordedIssuedVouchers:5,legacyCollectedVouchers:0,state:'verified'}
 assert.equal(run({...report,outstandingHalfUnits:2,paperBalance:clear})?.outstandingHalfUnits,2)
 for(const paperBalance of [{...clear,state:'review'},{...mismatch,state:'verified'},
  {...mismatch,legacyCollectedVouchers:9},{...mismatch,recordedIssuedVouchers:-1},{...mismatch,actorId:'private'}])
  assert.equal(run({...report,paperBalance}),null)
 assert.equal(parse({status:'confirmed',report:{...report,scope:'workplace',workplaceId:'desk',paperBalance:mismatch}},'one','desk'),null)
})

test('review pages require the scoped cursor, bounded rows and newer-to-older order',()=>{
 const id=n=>'f3500000-0000-4000-8000-'+String(n).padStart(12,'0')
 const row=(n,requestedAt='2026-12-06T16:30:12.123456+00:00')=>({
  eventId:id(100),workplaceId:id(101),caseId:id(n),receiptId:id(n+20),station:'merch',requestedAt,reason:'wrong_items',
 })
 const anchor=row(10),older=row(9),tail=row(8,'2026-12-06T16:30:11.123456+00:00')
 const data={eventId:anchor.eventId,workplaceId:anchor.workplaceId,afterCase:anchor.caseId,cases:[older,tail],hasOlder:false}
 const page=(input)=>parseOwnRegisterReviewPage(input,anchor.eventId,anchor.workplaceId,anchor)
 assert.deepEqual(page(data)?.rows.map(x=>x.caseId),[older.caseId,tail.caseId])
 for(const invalid of [{...data,eventId:id(99)},{...data,workplaceId:null},{...data,afterCase:id(77)},
  {...data,hasOlder:true},{...data,cases:[tail,older]},{...data,cases:[anchor]},{...data,cases:[row(11)]},
  {...data,cases:[older,{...tail,receiptId:older.receiptId}]},{...data,cases:[{...older,requestedBy:id(1)}]},
  {...data,cases:[{...older,workplaceId:id(999)}]},
  {...data,cases:[row(7,'2026-11-31T02:25:00+01:00')]},
  {...data,cases:[row(7,'0000-11-30T00:00:00Z')]}]){
  assert.equal(page(invalid),null)
 }
 assert.deepEqual(page({...data,cases:[]}),{rows:[],hasOlder:false})
 const leap=row(7,'2024-02-29T02:25:00.123456+01:00')
 assert.equal(page({...data,cases:[leap]})?.rows[0].requestedAt,leap.requestedAt)
})

test('cash rounding stays within two cents per bon, including small amounts and downward rounding',()=>{
 assert.equal(ownRegisterStationPossible('merch',value(3,105,103,0,0)),true)
 assert.equal(ownRegisterStationPossible('merch',value(1,103,105,0,0)),true)
 assert.equal(ownRegisterStationPossible('merch',value(1,102,100,0,0)),true)
 assert.equal(ownRegisterStationPossible('merch',value(1,1,1,0,0)),true)
 assert.equal(ownRegisterStationPossible('merch',value(3,105,98,0,0)),false)
 assert.equal(ownRegisterStationPossible('bar',value(3,0,0,0,2)),false)
 assert.equal(ownRegisterStationPossible('tokens',value(2,200,200,2,0)),false)
 assert.equal(ownRegisterStationPossible('tokens',value(2,200,200,4,0)),true)
 const payload={status:'confirmed',report:{source:'own-register-receipts',scope:'event',eventId:'one',workplaceId:null,workSessionId:null,
  ...value(1,102,100,0,0),outstandingHalfUnits:0,stations:{tokens:value(0,0,0,0,0),bar:value(0,0,0,0,0),merch:value(1,102,100,0,0)}}}
 assert.equal(parse({...payload,report:{...payload.report,cashRoundingDeltaCents:2}},'one',null),null)
 assert.equal(parse({...payload,report:{...payload.report,cashRoundingDeltaCents:-2}},'one',null)?.totals.bookedCashCents,100)
})

test('the first correction page only accepts the database order, keeping confirmed totals on uncertainty',()=>{
 const id=n=>'f3500000-0000-4000-8000-'+String(n).padStart(12,'0')
 const event=id(500),workplace=id(501)
 const zero=value(0,0,0,0,0),merch=value(12,1200,1200,0,0)
 const report={source:'own-register-receipts',scope:'workplace',eventId:event,workplaceId:workplace,workSessionId:null,
  ...merch,outstandingHalfUnits:null,stations:{tokens:zero,bar:zero,merch}}
 const correctionSummary={total:12,wrong_items:12,wrong_tender:0,duplicate_suspected:0,other_discrepancy:0}
 const rows=Array.from({length:10},(_,i)=>({
  eventId:event,workplaceId:workplace,caseId:id(i+1),receiptId:id(i+20),station:'merch',reason:'wrong_items',
  requestedAt:'2026-12-06T16:30:12.12345'+(9-i)+'+00:00',
 }))
 const read=recentCorrections=>parse({status:'confirmed',report,correctionSummary,recentCorrections},event,workplace)
 assert.deepEqual(read(rows)?.recentCorrections.map(x=>x.caseId),rows.map(x=>x.caseId))
 const sameTime=rows.map(row=>({...row,requestedAt:rows[0].requestedAt})).reverse()
 assert.deepEqual(read(sameTime)?.recentCorrections.map(x=>x.caseId),sameTime.map(x=>x.caseId))
 for(const wrong of [[rows[1],rows[0],...rows.slice(2)], [...sameTime].reverse()]){
  const rejected=read(wrong)
  assert.equal(rejected?.recentCorrections,null)
  assert.equal(rejected?.correctionSummary.total,12)
  assert.equal(rejected?.totals.bookedCashCents,1200)
 }
})

test('cash receipts cannot be booked at the bar, and tokens cannot issue a loose half',()=>{
 const empty=value(0,0,0,0,0)
 const base={source:'own-register-receipts',scope:'event',eventId:'one',workplaceId:null,workSessionId:null}
 for(const [station,receipt,reason] of [
  ['bar',value(1,100,100,0,2),'bar accepts paper, not cash'],
  ['bar',value(1,0,0,2,2),'bar cannot issue tokens'],
  ['merch',value(2,1,1,0,0),'cash below recorded receipt count'],
  ['merch',value(2,3,1,0,0),'booked amount below receipt count'],
  ['merch',value(1,100,100,0,1),'merch cannot redeem bar tokens'],
  ['merch',value(0,100,100,0,0),'cash without a receipt'],
  ['tokens',value(1,100,100,3,0),'one and a half issued tokens'],
 ]){
  assert.equal(ownRegisterStationPossible(station,receipt),false,reason)
  const report={...base,...receipt,outstandingHalfUnits:Math.max(0,receipt.issuedHalfUnits-receipt.redeemedHalfUnits),
   stations:{tokens:empty,bar:empty,merch:empty,[station]:receipt}}
  assert.equal(parse({status:'confirmed',report},'one',null),null,reason)
 }
 const tokens=value(1,1000,1000,10,0),bar=value(1,0,0,0,3)
 const good={...base,...value(2,1000,1000,10,3),outstandingHalfUnits:7,
  stations:{tokens,bar,merch:empty}}
 const visible=parse({status:'confirmed',report:good},'one',null)
 assert.equal(visible.outstandingHalfUnits,7,'paper issued in whole units can still be spent in half units')
 assert.equal(visible.totals.bookedCashCents,1000,'bar paper movements never add cash revenue')
})
