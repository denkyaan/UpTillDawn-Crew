import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {ownRegisterExport} from '../lib/sales/own-register-export.ts'

const digest=rows=>createHash('sha256').update(rows.map(row=>{
 const extra=(row.requestedAt.match(/\.\d{3}(\d{0,3})/)?.[1]??'').padEnd(3,'0')
 return [row.caseId,row.receiptId,row.workplaceId,row.station,row.reason,
  BigInt(Date.parse(row.requestedAt))*1000n+BigInt(extra)].join(':')
}).join(',')).digest('hex')

const id=n=>`f3500000-0000-4000-8000-${String(n).padStart(12,'0')}`
const event=id(100),workplaceId=id(101)
const all=Array.from({length:12},(_,i)=>({caseId:id(12-i),receiptId:id(i+21),eventId:event,
 workplaceId,station:'merch',requestedAt:i===0?'2026-10-25T02:25:00+01:00':'2026-10-25T02:25:00+02:00',reason:'wrong_tender'}))
const entries=all.slice(0,10)
const page={eventId:event,workplaceId:null,afterCase:entries.at(-1).caseId,cases:all.slice(10),hasOlder:false}
const totals={receiptCount:12,originalCashSalesCents:1500,bookedCashCents:1500,issuedHalfUnits:0,redeemedHalfUnits:0}
const zero={...totals,receiptCount:0,originalCashSalesCents:0,bookedCashCents:0}
const report={status:'confirmed',report:{...totals,source:'own-register-receipts',scope:'event',eventId:event,
 workplaceId:null,workSessionId:null,outstandingHalfUnits:0,stations:{tokens:zero,bar:zero,merch:totals}},
 correctionSummary:{total:12,wrong_items:0,wrong_tender:12,duplicate_suspected:0,other_discrepancy:0},recentCorrections:entries,correctionCaseSetSha256:digest(all)}

test('all twelve confirmed corrections are exported, with exact voucher refs and the Brussels DST repeated hour',async()=>{
 const exportData=await ownRegisterExport(report,event,async(after,signal)=>{
  assert.equal(after,page.afterCase);assert.ok(signal instanceof AbortSignal)
  return {data:page,error:null}
 })
 assert.deepEqual(exportData.corrections[1],['Geëxporteerde open meldingen',12,'Totaal open',12])
 assert.equal(exportData.corrections.length,16)
 assert.deepEqual(exportData.corrections.slice(4,6).map(row=>row.slice(0,2)),[
  ['2026-10-25 02:25:00','2026-10-25T01:25:00.000Z'],
  ['2026-10-25 02:25:00','2026-10-25T00:25:00.000Z'],
 ])
 assert.deepEqual(exportData.corrections.slice(4).map(row=>row[5]),all.map(row=>row.receiptId))
 assert.doesNotMatch(JSON.stringify(exportData),new RegExp(entries[0].caseId))
 assert.equal(exportData.ledger[7][3],15)
})

test('incomplete or foreign correction detail never leaks a subset or impersonates zero',async()=>{
 for(const bad of [entries.slice(1),[...entries.slice(1),{...entries[0],eventId:id(999)}],undefined]){
  const exportData=await ownRegisterExport({...report,recentCorrections:bad},event)
  assert.deepEqual(exportData.corrections[1],['Details niet bevestigd.'])
  assert.equal(exportData.corrections.length,2)
  assert.equal(exportData.ledger[11][1],12)
  assert.equal(exportData.ledger[7][3],15)
 }
 const confirmedEmpty={...report,correctionSummary:{...report.correctionSummary,total:0,wrong_tender:0},recentCorrections:[]}
 assert.deepEqual((await ownRegisterExport(confirmedEmpty,event)).corrections[1],['Geen open kassacorrecties.'])
 assert.equal(await ownRegisterExport(report,id(999)),null)
 assert.match((await ownRegisterExport({status:'not_active'},event)).corrections[0][0],/Geen actieve eigen kassa/)
})

test('a changing scope, closed case, duplicate receipt, inconsistent reason or timeout cannot produce a partial worksheet',async()=>{
 for(const bad of [
  {data:null,error:{code:'timeout'}},
  {data:{...page,hasOlder:true},error:null},
  {data:{...page,afterCase:id(999)},error:null},
  {data:{...page,cases:page.cases.slice(0,1)},error:null},
  {data:{...page,cases:[page.cases[0],{...page.cases[1],receiptId:entries[0].receiptId}]},error:null},
  {data:{...page,cases:[page.cases[0],{...page.cases[1],reason:'other_discrepancy'}]},error:null},
  {data:{...page,cases:[page.cases[0],{...page.cases[1],eventId:id(999)}]},error:null},
 ]){
  const result=await ownRegisterExport(report,event,async()=>bad)
  assert.deepEqual(result.corrections[1],['Details niet bevestigd.'])
  assert.equal(result.corrections.length,2)
  assert.equal(result.ledger[7][3],15)
 }
 const controller=new AbortController()
 const cancelled=await ownRegisterExport(report,event,async()=>{controller.abort();return {data:page,error:null}},controller.signal)
 assert.deepEqual(cancelled.corrections[1],['Details niet bevestigd.'])
 const big={...report,report:{...report.report,receiptCount:201,stations:{...report.report.stations,merch:{...totals,receiptCount:201}}},
  correctionSummary:{...report.correctionSummary,total:201,wrong_tender:201}}
 const bounded=await ownRegisterExport(big,event,()=>assert.fail('200-row bound'))
 assert.match(bounded.corrections[1][0],/Meer dan 200/)
})

test('keyset ordering uses PostgreSQL microseconds and equivalent timezone offsets',async()=>{
 const last={...entries.at(-1),requestedAt:'2026-10-25T02:25:00.000099+02:00'}
 const older={...page.cases[0],caseId:id(60),requestedAt:'2026-10-25T00:25:00.000098Z'}
 const current={...report,recentCorrections:[...entries.slice(0,-1).map((v,i)=>i===0?v:{...v,requestedAt:'2026-10-25T00:25:00.000101Z'}),last]}
 current.correctionCaseSetSha256=digest([...current.recentCorrections,older,page.cases[1]])
 const valid=await ownRegisterExport(current,event,async()=>({data:{...page,cases:[older,page.cases[1]]},error:null}))
 assert.equal(valid.corrections.length,16)
 const invalid=await ownRegisterExport(current,event,async()=>({data:{...page,cases:[{...older,requestedAt:'2026-10-25T00:25:00.000100Z'},page.cases[1]]},error:null}))
 assert.equal(invalid.corrections.length,2)
})

test('a same-count same-reason case swap between pages is not an export snapshot',async()=>{
 const replacement={...page.cases[1],caseId:id(0),receiptId:id(777)}
 const switched=await ownRegisterExport(report,event,async()=>({data:{...page,cases:[page.cases[0],replacement]},error:null}))
 assert.deepEqual(switched.corrections[1],['Details niet bevestigd.'])
 assert.equal(switched.corrections.length,2)
 assert.equal(switched.ledger[7][3],15,'own booked cash remains usable independently')
})

test('multi-page case detail without exact snapshot proof does not fetch or export a partial report',async()=>{
 for(const bad of [undefined,null,'broken',digest(all.slice().reverse())]){
  let calls=0
  const result=await ownRegisterExport({...report,correctionCaseSetSha256:bad},event,async()=>{
   ++calls;return {data:page,error:null}
  })
  assert.equal(calls,typeof bad==='string'&&bad.length===64?1:0)
  assert.deepEqual(result.corrections[1],['Details niet bevestigd.'])
  assert.equal(result.ledger[7][3],15)
 }
})
