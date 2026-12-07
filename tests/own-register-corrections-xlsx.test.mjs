import {test} from 'node:test'
import assert from 'node:assert/strict'
import {ownRegisterExport} from '../lib/sales/own-register-export.ts'

const id=n=>`f3500000-0000-4000-8000-${String(n).padStart(12,'0')}`
const event=id(100),workplaceId=id(101)
const entries=Array.from({length:10},(_,i)=>({caseId:id(i+1),receiptId:id(i+21),eventId:event,
 workplaceId,station:'merch',requestedAt:i===0?'2026-10-25T02:25:00+01:00':'2026-10-25T02:25:00+02:00',reason:'wrong_tender'}))
const totals={receiptCount:12,originalCashSalesCents:1500,bookedCashCents:1500,issuedHalfUnits:0,redeemedHalfUnits:0}
const zero={...totals,receiptCount:0,originalCashSalesCents:0,bookedCashCents:0}
const report={status:'confirmed',report:{...totals,source:'own-register-receipts',scope:'event',eventId:event,
 workplaceId:null,workSessionId:null,outstandingHalfUnits:0,stations:{tokens:zero,bar:zero,merch:totals}},
 correctionSummary:{total:12,wrong_items:0,wrong_tender:12,duplicate_suspected:0,other_discrepancy:0},recentCorrections:entries}

test('newest ten confirmed corrections are identified as a partial detail list, with exact voucher refs',()=>{
 const exportData=ownRegisterExport(report,event)
 assert.deepEqual(exportData.corrections[1],['Recentste meldingen',10,'Totaal open',12])
 assert.equal(exportData.corrections.length,14)
 assert.deepEqual(exportData.corrections.slice(4,6).map(row=>row.slice(0,2)),[
  ['2026-10-25 02:25:00','2026-10-25T01:25:00.000Z'],
  ['2026-10-25 02:25:00','2026-10-25T00:25:00.000Z'],
 ])
 assert.deepEqual(exportData.corrections.slice(4).map(row=>row[5]),entries.map(row=>row.receiptId))
 assert.doesNotMatch(JSON.stringify(exportData),new RegExp(entries[0].caseId))
 assert.equal(exportData.ledger[7][3],15)
})

test('incomplete or foreign correction detail never leaks a subset or impersonates zero',()=>{
 for(const bad of [entries.slice(1),[...entries.slice(1),{...entries[0],eventId:id(999)}],undefined]){
  const exportData=ownRegisterExport({...report,recentCorrections:bad},event)
  assert.deepEqual(exportData.corrections[1],['Details niet bevestigd.'])
  assert.equal(exportData.corrections.length,2)
  assert.equal(exportData.ledger[11][1],12)
  assert.equal(exportData.ledger[7][3],15)
 }
 const confirmedEmpty={...report,correctionSummary:{...report.correctionSummary,total:0,wrong_tender:0},recentCorrections:[]}
 assert.deepEqual(ownRegisterExport(confirmedEmpty,event).corrections[1],['Geen open kassacorrecties.'])
 assert.equal(ownRegisterExport(report,id(999)),null)
 assert.match(ownRegisterExport({status:'not_active'},event).corrections[0][0],/Geen actieve eigen kassa/)
})
