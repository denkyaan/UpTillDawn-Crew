import assert from 'node:assert/strict'
import {test} from 'node:test'
import {parseOwnRegisterAdminReport as parse} from '../lib/sales/own-register-admin-report.ts'

const value=(receiptCount,originalCashSalesCents,bookedCashCents,issuedHalfUnits,redeemedHalfUnits)=>
 ({receiptCount,originalCashSalesCents,bookedCashCents,issuedHalfUnits,redeemedHalfUnits})

test('register revenue never mixes paper vouchers with booked cash or crosses scopes',()=>{
 const record={source:'own-register-receipts',scope:'event',eventId:'one',workplaceId:null,workSessionId:null,
  ...value(3,2238,2240,10,8),outstandingHalfUnits:2,stations:{
   tokens:value(1,1000,1000,10,0),bar:value(1,0,0,0,8),merch:value(1,1238,1240,0,0)
  }}
 const wrapped={status:'confirmed',report:record}
 const workplace='f3500000-0000-4000-8000-000000000001'
 const row={caseId:'f3500000-0000-4000-8000-000000000002',receiptId:'f3500000-0000-4000-8000-000000000003',
  eventId:'one',workplaceId:workplace,station:'merch',requestedAt:'2026-12-06T16:30:12.123456+00:00',reason:'wrong_items'}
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
 const {eventId,...dto}=row
 assert.deepEqual(parse({...wrapped,correctionSummary:summary,recentCorrections:[row]},'one',null)?.recentCorrections,[dto])
 const byDesk={...wrapped,report:{...record,scope:'workplace',workplaceId:workplace,outstandingHalfUnits:null},correctionSummary:summary}
 assert.deepEqual(parse({...byDesk,recentCorrections:[row]},'one',workplace)?.recentCorrections,[dto])
 assert.deepEqual(parse({...wrapped,correctionSummary:{...summary,total:0,wrong_items:0},recentCorrections:[]},'one',null)?.recentCorrections,[])
 for(const rows of [[],[row,row],[{...row,station:'cash'}],[{...row,reason:'wrong_tender'}],[{...row,requestedAt:'yesterday'}],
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
