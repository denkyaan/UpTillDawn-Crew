import {parseOwnRegisterAdminReport,type OwnRegisterAdminReport} from './own-register-admin-report.ts'

type ExportRow=(string|number)[]
export const ownRegisterExportTitle='Eigen kassa'
export const ownRegisterSourceNote='Bron: bestaande verkoopregistratie. De eigen kassa staat apart; tel beide bronnen niet automatisch samen.'
export const ownRegisterMoneyColumns=[3,4,5] as const
export const ownRegisterExportWidths=[38,16,24,24,22,22,22] as const

function summary(label:string,totals:OwnRegisterAdminReport['totals']):ExportRow{
 return [label,totals.receiptCount,totals.originalCashSalesCents/100,totals.bookedCashCents/100,
  (totals.bookedCashCents-totals.originalCashSalesCents)/100,totals.issuedHalfUnits/2,totals.redeemedHalfUnits/2]
}

/** Keep original detailed sales and immutable cashier receipts in distinct
 * sheets. Cash booked in the ledger is not physical closing cash. */
export function ownRegisterExportRows(input:unknown,eventId:string):ExportRow[]|null{
 const report=parseOwnRegisterAdminReport(input,eventId,null)
 if(report===null)return null
 const intro:ExportRow[]=[
  ['Bron: bevestigde bonnen van de eigen kassa voor dit evenement.'],
  ['Geen fysieke kastelling; EventPay, oude verkopen en nog niet verwerkte correcties zitten niet in de bedragen.'],
  [],
 ]
 if(report==='inactive')return [...intro,['Geen actieve eigen kassa of geboekte bonnen voor dit evenement.']]
 const outstanding=report.outstandingHalfUnits
 const corrections=report.correctionSummary
 const correctionRows:ExportRow[]=[
  [],['Open kassacorrecties',corrections?.total??'Niet bevestigd'],
  ['Controleer de correctiestatus vóór je deze cijfers als definitief gebruikt. Open meldingen wijzigen de geboekte bedragen niet.'],
 ]
 if(corrections)correctionRows.push(
  ['Verkeerde producten',corrections.wrong_items],['Verkeerde betaling',corrections.wrong_tender],
  ['Vermoedelijk dubbel geboekt',corrections.duplicate_suspected],['Andere afwijking',corrections.other_discrepancy],
 )
 if(outstanding===null)return null
 return [...intro,['Werkplektype','Kassabonnen','Cash vóór afronding','Geboekte cash','Afrondingsverschil','Bonnen uitgegeven','Bonnen ingeleverd'],
   summary('Tokens',report.stations.tokens),summary('Drank',report.stations.bar),summary('Merch',report.stations.merch),
   summary('Totaal eigen kassa',report.totals),[],['Uitstaande bonnen voor dit evenement',outstanding/2],...correctionRows]
}
