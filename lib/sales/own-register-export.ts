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
export async function ownRegisterExport(input:unknown,eventId:string,readPage?:ReviewPageReader,requestSignal?:AbortSignal):Promise<{ledger:ExportRow[];corrections:ExportRow[];report:Pick<OwnRegisterAdminReport,'stations'>|'inactive'}|null>{
 const report=parseOwnRegisterAdminReport(input,eventId,null)
 if(report===null)return null
 const intro:ExportRow[]=[
  ['Bron: bevestigde bonnen van de eigen kassa voor dit evenement.'],
  ['Geen fysieke kastelling; EventPay, oude verkopen en nog niet verwerkte correcties zitten niet in de bedragen.'],
  [],
 ]
 if(report==='inactive')return {
  report,ledger:[...intro,['Geen actieve eigen kassa of geboekte bonnen voor dit evenement.']],
  corrections:[['Geen actieve eigen kassa of geboekte bonnen voor dit evenement.']],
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
 const balanceRows:ExportRow[]=outstanding!==null?[['Uitstaande bonnen voor dit evenement',outstanding/2]]:
  paper?.state==='review'?[
   ['Uitstaande bonnen voor dit evenement','Niet bevestigd'],
   ['Bonnenregistratie nakijken vóór afsluiten. De geboekte cash blijft ongewijzigd.'],
   ['Uitgegeven volgens teller',paper.recordedIssuedVouchers],
   ['Ingenomen volgens oude teller',paper.legacyCollectedVouchers],
  ]:[]
 if(!balanceRows.length)return null
 return {
  report:{stations:report.stations},ledger:[...intro,['Werkplektype','Kassabonnen','Cash vóór afronding','Geboekte cash','Afrondingsverschil','Bonnen uitgegeven','Bonnen ingeleverd'],
   summary('Tokens',report.stations.tokens),summary('Drank',report.stations.bar),summary('Merch',report.stations.merch),
   summary('Totaal eigen kassa',report.totals),[],...balanceRows,...correctionRows],
  corrections:await correctionDetails(report,eventId,readPage,requestSignal),
 }
}

const maxCorrectionRows=200
async function correctionDetails(report:OwnRegisterAdminReport,eventId:string,readPage?:ReviewPageReader,requestSignal?:AbortSignal):Promise<ExportRow[]>{
 const intro=['Alleen ter controle. Meldingen zijn niet verwerkt en wijzigen geen geboekte bedragen.']
 const unavailable=[intro,['Details niet bevestigd.']]
 const summary=report.correctionSummary
 const recent=report.recentCorrections
 if(!summary||!recent)return unavailable
 if(summary.total===0)return [intro,['Geen open kassacorrecties.']]
 if(summary.total>maxCorrectionRows)return [intro,['Meer dan 200 open meldingen. Bekijk de volledige lijst in de app.'],['Totaal open',summary.total]]
 const found:Correction[]=[...recent]
 if(found.some((row,i)=>i>0&&compareCorrectionOrder(row,found[i-1])>=0))return unavailable
 const signal=requestSignal?AbortSignal.any([requestSignal,AbortSignal.timeout(8000)]):AbortSignal.timeout(8000)
 try{
  while(found.length<summary.total){
   if(!readPage||signal.aborted)return unavailable
   const anchor=found[found.length-1]
   const {data,error}=await readPage(anchor.caseId,signal)
   const page=error===null&&!signal.aborted?parseOwnRegisterReviewPage(data,eventId,null,anchor):null
   const remaining=summary.total-found.length
   if(!page||page.rows.length!==Math.min(remaining,10)||page.hasOlder!==(remaining>10))return unavailable
   found.push(...page.rows)
  }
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
