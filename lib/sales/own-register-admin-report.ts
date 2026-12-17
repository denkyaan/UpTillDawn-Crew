type Totals={receiptCount:number;originalCashSalesCents:number;bookedCashCents:number;issuedHalfUnits:number;redeemedHalfUnits:number}
export const correctionReasons=['wrong_items','wrong_tender','duplicate_suspected','other_discrepancy'] as const
export type CorrectionSummary={total:number}&Record<typeof correctionReasons[number],number>
type CorrectionReason=typeof correctionReasons[number]
type Station='tokens'|'bar'|'merch'
export type Correction={caseId:string;receiptId:string;workplaceId:string;station:Station;reason:CorrectionReason;requestedAt:string}
export type PaperBalance={state:'verified'|'review';recordedIssuedVouchers:number;legacyCollectedVouchers:number}
export type OwnRegisterAdminReport={paperBalance?:PaperBalance;recentCorrections:Correction[]|null;correctionSummary:CorrectionSummary|null;totals:Totals;outstandingHalfUnits:number|null;stations:Record<'tokens'|'bar'|'merch',Totals>}
const record=(x:unknown):Record<string,unknown>|null=>x!==null&&typeof x==='object'&&!Array.isArray(x)?x as Record<string,unknown>:null
const amount=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0
function totals(x:unknown):Totals|null{
 const r=record(x)
 if(!r)return null
 const {receiptCount,originalCashSalesCents,bookedCashCents,issuedHalfUnits,redeemedHalfUnits}=r
 return amount(receiptCount)&&amount(originalCashSalesCents)&&amount(bookedCashCents)&&amount(issuedHalfUnits)&&amount(redeemedHalfUnits)
  ?{receiptCount,originalCashSalesCents,bookedCashCents,issuedHalfUnits,redeemedHalfUnits}:null
}
// These are necessary consequences of the immutable receipt constraints.
// Matching subtotals alone cannot establish that the amounts came from receipts.
export function ownRegisterStationPossible(station:Station,row:Totals):boolean{
 const {receiptCount,originalCashSalesCents,bookedCashCents,issuedHalfUnits,redeemedHalfUnits}=row
 if(receiptCount===0)return originalCashSalesCents===0&&bookedCashCents===0&&issuedHalfUnits===0&&redeemedHalfUnits===0
 if(station==='bar')return originalCashSalesCents===0&&bookedCashCents===0&&issuedHalfUnits===0&&redeemedHalfUnits>=receiptCount
 if(originalCashSalesCents<receiptCount||bookedCashCents<receiptCount||redeemedHalfUnits!==0||
   Math.ceil(Math.abs(bookedCashCents-originalCashSalesCents)/2)>receiptCount)return false
 return station==='tokens'?issuedHalfUnits%2===0&&issuedHalfUnits/2>=receiptCount:issuedHalfUnits===0
}
function correctionSummary(value:unknown,receiptCount:number):CorrectionSummary|null{
 const r=record(value)
 if(!r||Object.keys(r).length!==5||!amount(r.total)||r.total>receiptCount)return null
 const {total,wrong_items,wrong_tender,duplicate_suspected,other_discrepancy}=r
 return amount(wrong_items)&&amount(wrong_tender)&&amount(duplicate_suspected)&&amount(other_discrepancy)&&
  total===wrong_items+wrong_tender+duplicate_suspected+other_discrepancy
  ?{total,wrong_items,wrong_tender,duplicate_suspected,other_discrepancy}:null
}
const isId=(value:unknown):value is string=>typeof value==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value)
function parseRecentCorrections(value:unknown,summary:CorrectionSummary|null,event:string,workplace:string|null):Correction[]|null{
 if(!summary||!Array.isArray(value)||value.length!==Math.min(summary.total,10))return null
 const rows=parseCorrections(value,event,workplace,summary)
 // The last row is the next page's cursor. Trust it only when the ordered slice is confirmed.
 if(!rows||rows.some((row,index)=>index>0&&compareCorrectionOrder(row,rows[index-1])>=0))return null
 return rows
}
function parseCorrections(value:unknown[],event:string,workplace:string|null,summary?:CorrectionSummary):Correction[]|null{
 const seenCases=new Set<string>(),seenReceipts=new Set<string>()
 const counts:Record<CorrectionReason,number>={wrong_items:0,wrong_tender:0,duplicate_suspected:0,other_discrepancy:0}
 const rows:Correction[]=[]
 for(const item of value){
  const row=record(item)
  if(!row||Object.keys(row).length!==7||row.eventId!==event)return null
  const {caseId,receiptId,workplaceId,station,requestedAt}=row
  const reason=correctionReasons.find(reason=>reason===row.reason)
  if(!isId(caseId)||!isId(receiptId)||!isId(workplaceId)||workplace&&workplaceId!==workplace||
    (station!=='tokens'&&station!=='bar'&&station!=='merch')||!reason||
    typeof requestedAt!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(requestedAt)||!Number.isFinite(Date.parse(requestedAt))||
    seenCases.has(caseId)||seenReceipts.has(receiptId)||summary&&++counts[reason]>summary[reason])return null
  seenCases.add(caseId);seenReceipts.add(receiptId)
  rows.push({caseId,receiptId,workplaceId,station,reason,requestedAt})
 }
 return rows
}
// PostgreSQL orders timestamptz to microseconds; Date.parse truncates to
// milliseconds. Keep the remaining digits when comparing keyset boundaries.
export function compareCorrectionOrder(a:Correction,b:Correction):number{
 const subMilliseconds=(time:string)=>Number((time.match(/\.(\d+)/)?.[1]??'').padEnd(6,'0').slice(3))
 return Date.parse(a.requestedAt)-Date.parse(b.requestedAt)||
  subMilliseconds(a.requestedAt)-subMilliseconds(b.requestedAt)||
  (a.caseId<b.caseId?-1:a.caseId>b.caseId?1:0)
}
export function parseOwnRegisterReviewPage(x:unknown,event:string,workplace:string|null,anchor:Correction){
 const r=record(x)
 if(!r||Object.keys(r).length!==5||r.eventId!==event||r.workplaceId!==workplace||r.afterCase!==anchor.caseId||
  typeof r.hasOlder!=='boolean'||!Array.isArray(r.cases)||r.cases.length>10||r.hasOlder&&r.cases.length!==10)return null
 const rows=parseCorrections(r.cases,event,workplace)
 let previous=anchor
 for(const row of rows??[]){
  if(row.caseId===anchor.caseId||row.receiptId===anchor.receiptId||
   compareCorrectionOrder(row,previous)>=0)return null
  previous=row
 }
 return rows?{rows,hasOlder:r.hasOlder}:null
}
export function parseOwnRegisterAdminReport(x:unknown,event:string,workplace:string|null):OwnRegisterAdminReport|'inactive'|null{
 const envelope=record(x)
 if(envelope?.status==='not_active'&&Object.keys(envelope).length===1)return 'inactive'
 const r=record(envelope?.report)
 if(envelope?.status!=='confirmed'||!r||r.source!=='own-register-receipts'||r.scope!==(workplace?'workplace':'event')||
    r.eventId!==event||r.workplaceId!==workplace||r.workSessionId!==null)return null
 const t=totals(r)
 const stations=record(r.stations)
 const tokens=totals(stations?.tokens),bar=totals(stations?.bar),merch=totals(stations?.merch)
 if(!t||!tokens||!bar||!merch||
   !ownRegisterStationPossible('tokens',tokens)||!ownRegisterStationPossible('bar',bar)||!ownRegisterStationPossible('merch',merch)||
   (Object.keys(t) as (keyof Totals)[]).some(k=>t[k]!==tokens[k]+bar[k]+merch[k])||
   (Object.hasOwn(r,'cashRoundingDeltaCents')&&r.cashRoundingDeltaCents!==t.bookedCashCents-t.originalCashSalesCents))return null
 const outstanding=r.outstandingHalfUnits
 const paper=record(r.paperBalance)
 let paperBalance:PaperBalance|undefined
 if(Object.hasOwn(r,'paperBalance')){
  if(workplace||!paper||Object.keys(paper).length!==3||
   (paper.state!=='verified'&&paper.state!=='review')||
   !amount(paper.recordedIssuedVouchers)||paper.recordedIssuedVouchers>2147483647||
   !amount(paper.legacyCollectedVouchers)||paper.legacyCollectedVouchers>paper.recordedIssuedVouchers)return null
  const consistent=paper.legacyCollectedVouchers===0&&paper.recordedIssuedVouchers*2===t.issuedHalfUnits&&t.redeemedHalfUnits<=t.issuedHalfUnits
  if(consistent!==(paper.state==='verified'))return null
  paperBalance={state:paper.state,recordedIssuedVouchers:paper.recordedIssuedVouchers,legacyCollectedVouchers:paper.legacyCollectedVouchers}
 }
 if(workplace||paperBalance?.state==='review'){
  if(outstanding!==null)return null
 }else if(!amount(outstanding)||outstanding!==t.issuedHalfUnits-t.redeemedHalfUnits)return null
 const summary=correctionSummary(envelope.correctionSummary,t.receiptCount)
 return {...(paperBalance?{paperBalance}:{}),correctionSummary:summary,recentCorrections:parseRecentCorrections(envelope.recentCorrections,summary,event,workplace),totals:t,outstandingHalfUnits:typeof outstanding==='number'?outstanding:null,stations:{tokens,bar,merch}}
}
