import {parseOwnRegisterAdminReport,type OwnRegisterAdminReport} from './own-register-admin-report.ts'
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
export function ownRegisterExport(input:unknown,eventId:string):{ledger:ExportRow[];corrections:ExportRow[]}|null{
 const report=parseOwnRegisterAdminReport(input,eventId,null)
 if(report===null)return null
 const intro:ExportRow[]=[
  ['Bron: bevestigde bonnen van de eigen kassa voor dit evenement.'],
  ['Geen fysieke kastelling; EventPay, oude verkopen en nog niet verwerkte correcties zitten niet in de bedragen.'],
  [],
 ]
 if(report==='inactive')return {
  ledger:[...intro,['Geen actieve eigen kassa of geboekte bonnen voor dit evenement.']],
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
 if(outstanding===null)return null
 return {
  ledger:[...intro,['Werkplektype','Kassabonnen','Cash vóór afronding','Geboekte cash','Afrondingsverschil','Bonnen uitgegeven','Bonnen ingeleverd'],
   summary('Tokens',report.stations.tokens),summary('Drank',report.stations.bar),summary('Merch',report.stations.merch),
   summary('Totaal eigen kassa',report.totals),[],['Uitstaande bonnen voor dit evenement',outstanding/2],...correctionRows],
  corrections:correctionDetails(report),
 }
}

function correctionDetails(report:OwnRegisterAdminReport):ExportRow[]{
 const intro=['Alleen ter controle. Meldingen zijn niet verwerkt en wijzigen geen geboekte bedragen.']
 const total=report.correctionSummary?.total
 const rows:ExportRow[]=[]
 for(const detail of report.recentCorrections??[]){
  const time=salesExportTime(detail.requestedAt)
  if(!time)return [intro,['Details niet bevestigd.']]
  // A fixed-width text date preserves the Brussels wall clock in both
  // workbook writers and alongside UTC distinguishes a repeated DST hour.
  rows.push([time.wallClock.toISOString().slice(0,19).replace('T',' '),time.utc,
   stationLabels[detail.station],detail.workplaceId,reasonLabels[detail.reason],detail.receiptId])
 }
 if(total===undefined||!report.recentCorrections)return [intro,['Details niet bevestigd.']]
 if(total===0)return [intro,['Geen open kassacorrecties.']]
 return [intro,['Recentste meldingen',rows.length,'Totaal open',total],
  ['Deze lijst toont maximaal de 10 recentste meldingen.'],
  [salesLocalTimeColumn,salesUtcTimeColumn,'Werkplektype','Werkplek-ID','Reden','Bonreferentie'],...rows]
}
