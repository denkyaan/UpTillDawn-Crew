import {withRequestDeadline} from '../request-deadline.ts'
import {compareCorrectionOrder,correctionReasons,parseOwnRegisterAdminReport,parseOwnRegisterReviewPage,type Correction,type OwnRegisterAdminReport} from './own-register-admin-report.ts'
import {salesExportTime,salesLocalTimeColumn,salesUtcTimeColumn} from './recorded-time.ts'

type ExportRow=(string|number)[]
export const ownRegisterExportTitle='Eigen kassa'
export const ownRegisterCorrectionsTitle='Kassacorrecties'
export const ownRegisterCorrectionsWidths=[28,33,16,40,28,40] as const
const reasonLabels={
 wrong_items:'Verkeerde producten',
 wrong_tender:'Verkeerde betaling',
 duplicate_suspected:'Vermoedelijk dubbel geboekt',
 other_discrepancy:'Andere afwijking',
} as const
const stationLabels={tokens:'Tokens',bar:'Drank',merch:'Merch'} as const
export const ownRegisterSourceNote='Bron: bestaande verkoopregistratie. De eigen kassa staat apart; tel beide bronnen niet automatisch samen.'
export const ownRegisterMoneyColumns=[3,4,5] as const
export const ownRegisterExportWidths=[38,16,24,24,22,22,22] as const

function summary(label:string,totals:OwnRegisterAdminReport['totals']):ExportRow{
 return [label,totals.receiptCount,totals.originalCashSalesCents/100,totals.bookedCashCents/100,
  (totals.bookedCashCents-totals.originalCashSalesCents)/100,totals.issuedHalfUnits/2,totals.redeemedHalfUnits/2]
}

/** Keep original detailed sales and immutable cashier receipts in distinct
 * sheets. Cash booked in the ledger is not physical closing cash. */
type ReviewPageReader=(afterCase:string,signal:AbortSignal)=>PromiseLike<{data:unknown;error:unknown}>
export async function ownRegisterExport(input:unknown,eventId:string,readPage?:ReviewPageReader,requestSignal?:AbortSignal,workplaceId:string|null=null):Promise<{ledger:ExportRow[];corrections:ExportRow[];report:Pick<OwnRegisterAdminReport,'stations'>|'inactive'}|null>{
 const report=parseOwnRegisterAdminReport(input,eventId,workplaceId)
 if(report===null)return null
 const intro:ExportRow[]=[
  [workplaceId?'Bron: bevestigde bonnen van de eigen kassa voor alleen de gekozen werkplek.':'Bron: bevestigde bonnen van de eigen kassa voor dit evenement.'],
  ['Geen fysieke kastelling; EventPay, oude verkopen en nog niet verwerkte correcties zitten niet in de bedragen.'],
  [],
 ]
 if(report==='inactive'){
  const inactive=workplaceId?'Geen actieve eigen kassa of geboekte bonnen voor deze werkplek.':'Geen actieve eigen kassa of geboekte bonnen voor dit evenement.'
  return {report,ledger:[...intro,[inactive]],corrections:[[inactive]]}
 }
 const outstanding=report.outstandingHalfUnits
 const corrections=report.correctionSummary
 const correctionRows:ExportRow[]=[
  [],['Open kassacorrecties',corrections?.total??'Niet bevestigd'],
  ['Controleer de correctiestatus vóór je deze cijfers als definitief gebruikt. Open meldingen wijzigen de geboekte bedragen niet.'],
 ]
 if(corrections)correctionRows.push(
  [reasonLabels.wrong_items,corrections.wrong_items],[reasonLabels.wrong_tender,corrections.wrong_tender],
  [reasonLabels.duplicate_suspected,corrections.duplicate_suspected],[reasonLabels.other_discrepancy,corrections.other_discrepancy],
 )
 const paper=report.paperBalance
 const balanceRows:ExportRow[]=workplaceId?[]:outstanding!==null?[['Uitstaande bonnen voor dit evenement',outstanding/2]]:
  paper?.state==='review'?[
   ['Uitstaande bonnen voor dit evenement','Niet bevestigd'],
   ['Bonnenregistratie nakijken vóór afsluiten. De geboekte cash blijft ongewijzigd.'],
   ['Uitgegeven volgens teller',paper.recordedIssuedVouchers],
   ['Ingenomen volgens oude teller',paper.legacyCollectedVouchers],
  ]:[]
 if(!workplaceId&&!balanceRows.length)return null
 return {
  report:{stations:report.stations},ledger:[...intro,['Werkplektype','Kassabonnen','Cash vóór afronding','Geboekte cash','Afrondingsverschil','Bonnen uitgegeven','Bonnen ingeleverd'],
   summary('Tokens',report.stations.tokens),summary('Drank',report.stations.bar),summary('Merch',report.stations.merch),
   summary('Totaal eigen kassa',report.totals),[],...balanceRows,...correctionRows],
  corrections:await correctionDetails(report,eventId,workplaceId,workplaceId?undefined:Reflect.get(input as object,'correctionCaseSetSha256'),readPage,requestSignal),
 }
}

const maxCorrectionRows=200
// SQL sorts the same immutable and limited case evidence in the report's
// original transaction. Count and reason equality alone miss a replaced case.
function snapshotDigest(rows:Correction[]){
 const proof=rows.map(({caseId,receiptId,workplaceId,station,reason,requestedAt})=>{
  const milliseconds=BigInt(Date.parse(requestedAt))
  const fraction=(requestedAt.match(/\.(\d+)/)?.[1]??'').padEnd(6,'0').slice(3)
  const microseconds=milliseconds*BigInt(1000)+BigInt(fraction)
  return [caseId,receiptId,workplaceId,station,reason,microseconds].join(':')
 }).join(',')
 return crypto.subtle.digest('SHA-256',new TextEncoder().encode(proof)).then(bytes=>
  Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join(''))
}
async function correctionDetails(report:OwnRegisterAdminReport,eventId:string,workplaceId:string|null,digest:unknown,readPage?:ReviewPageReader,requestSignal?:AbortSignal):Promise<ExportRow[]>{
 const intro=['Alleen ter controle. Meldingen zijn niet verwerkt en wijzigen geen geboekte bedragen.']
 const unavailable=[intro,['Details niet bevestigd.']]
 const summary=report.correctionSummary
 const recent=report.recentCorrections
 if(!summary||!recent)return unavailable
 if(summary.total===0)return [intro,['Geen open kassacorrecties.']]
 if(summary.total>maxCorrectionRows)return [intro,['Meer dan 200 open meldingen. Bekijk de volledige lijst in de app.'],['Totaal open',summary.total]]
 const paged=summary.total>recent.length
 if(workplaceId&&paged)return [intro,['Meer dan 10 open meldingen. Bekijk de volledige lijst bij deze werkplek in de app.'],['Totaal open',summary.total]]
 if(paged&&(typeof digest!=='string'||!/^[a-f0-9]{64}$/.test(digest)))return unavailable
 const found:Correction[]=[...recent]
 if(found.some((row,i)=>i>0&&compareCorrectionOrder(row,found[i-1])>=0))return unavailable
 try{
  const verified=await withRequestDeadline(8000,async signal=>{
   while(found.length<summary.total){
    if(!readPage)return false
    const anchor=found[found.length-1]
    const {data,error}=await readPage(anchor.caseId,signal)
    signal.throwIfAborted()
    const page=error===null?parseOwnRegisterReviewPage(data,eventId,workplaceId,anchor):null
    const remaining=summary.total-found.length
    if(!page||page.rows.length!==Math.min(remaining,10)||page.hasOlder!==(remaining>10))return false
    found.push(...page.rows)
   }
   if(!paged)return true
   const actual=await snapshotDigest(found)
   signal.throwIfAborted()
   return digest===actual
  },requestSignal)
  if(!verified)return unavailable
 }catch{return unavailable}
 if(new Set(found.map(row=>row.caseId)).size!==summary.total||new Set(found.map(row=>row.receiptId)).size!==summary.total||
  correctionReasons.some(reason=>found.filter(row=>row.reason===reason).length!==summary[reason]))return unavailable
 const rows:ExportRow[]=[]
 for(const detail of found){
  const time=salesExportTime(detail.requestedAt)
  if(!time)return unavailable
  // Brussels wall-clock text and UTC distinguish the repeated DST hour.
  rows.push([time.wallClock.toISOString().slice(0,19).replace('T',' '),time.utc,
   stationLabels[detail.station],detail.workplaceId,reasonLabels[detail.reason],detail.receiptId])
 }
 return [intro,['Geëxporteerde open meldingen',rows.length,'Totaal open',summary.total],
  ['Stand bij de start van de export. Controleer nieuwere wijzigingen in de app.'],
  [salesLocalTimeColumn,salesUtcTimeColumn,'Werkplektype','Werkplek-ID','Reden','Bonreferentie'],...rows]
}
