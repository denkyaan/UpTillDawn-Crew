import {ownRegisterStationPossible,type OwnRegisterAdminReport} from './own-register-admin-report.ts'

const stationLabels={tokens:'Tokens',bar:'Drank',merch:'Merch'} as const
const fields=['receiptCount','originalCashSalesCents','bookedCashCents','issuedHalfUnits','redeemedHalfUnits'] as const
type Station=keyof typeof stationLabels
type Totals=OwnRegisterAdminReport['totals']
const idPattern=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/
const record=(x:unknown):Record<string,unknown>|null=>x!==null&&typeof x==='object'&&!Array.isArray(x)?x as Record<string,unknown>:null
const amount=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0
const zero=():Totals=>({receiptCount:0,originalCashSalesCents:0,bookedCashCents:0,issuedHalfUnits:0,redeemedHalfUnits:0})

export const ownWorkplaceExportTitle='Eigen kassa per werkplek'
export const ownWorkplaceExportWidths=[31,39,19,15,23,20,23,20,20] as const
export const ownWorkplaceHeaderRow=4
export const ownWorkplaceMoneyColumn=(column:number)=>column>=5&&column<=7

/** Validate exact station subtotals before exporting any drawer. A missing,
 * truncated, inconsistent or old payload never yields a partial closeout. */
export function ownWorkplaceExportRows(input:unknown,report:Pick<OwnRegisterAdminReport,'stations'>|'inactive',names:ReadonlyMap<string,string>):(number|string)[][]{
 const intro=[['Bron: geboekte bonnen van de eigen kassa, per werkplek.'],
  ['Dit is geen fysieke kastelling: begininhoud, oude verkopen en nog niet verwerkte correcties zijn niet inbegrepen.']]
 if(report==='inactive')return [...intro,['Geen actieve eigen kassa of geboekte bonnen voor dit evenement.']]
 const desks=record(record(input)?.report)?.bookedWorkplaces
 const unavailable=[...intro,['Uitsplitsing per werkplek niet bevestigd. Zie het afzonderlijke evenementtotaal.']]
 if(!Array.isArray(desks)||desks.length>500)return unavailable
 const sums={tokens:zero(),bar:zero(),merch:zero()}
 const seen=new Set<string>()
 const rows:(number|string)[][]=[]
 for(const raw of desks){
  const desk=record(raw)
  if(!desk||Object.keys(desk).length!==7)return unavailable
  const {workplaceId,station}=desk
  if(typeof workplaceId!=='string'||!idPattern.test(workplaceId)||
   (station!=='tokens'&&station!=='bar'&&station!=='merch'))return unavailable
  const typedStation:Station=station
  const key=workplaceId+'/'+typedStation
  if(seen.has(key))return unavailable
  seen.add(key)
  const {receiptCount,originalCashSalesCents,bookedCashCents,issuedHalfUnits,redeemedHalfUnits}=desk
  if(!amount(receiptCount)||receiptCount===0||!amount(originalCashSalesCents)||!amount(bookedCashCents)||
   !amount(issuedHalfUnits)||!amount(redeemedHalfUnits))return unavailable
  const amounts={receiptCount,originalCashSalesCents,bookedCashCents,issuedHalfUnits,redeemedHalfUnits}
  if(!ownRegisterStationPossible(typedStation,amounts))return unavailable
  for(const field of fields){
   sums[typedStation][field]+=amounts[field]
   if(!Number.isSafeInteger(sums[typedStation][field]))return unavailable
  }
  rows.push([names.get(workplaceId)||'Naam niet beschikbaar',workplaceId,stationLabels[typedStation],receiptCount,
   originalCashSalesCents/100,bookedCashCents/100,(bookedCashCents-originalCashSalesCents)/100,issuedHalfUnits/2,redeemedHalfUnits/2])
 }
 if((Object.keys(sums) as Station[]).some(station=>fields.some(field=>sums[station][field]!==report.stations[station][field])))return unavailable
 if(rows.length===0)return [...intro,['Geen geboekte bonnen.']]
 return [...intro,[],['Werkplek','Werkplek-ID','Werkplektype','Kassabonnen','Cash vóór afronding',
  'Geboekte cash','Afrondingsverschil','Bonnen uitgegeven','Bonnen ingeleverd'],...rows]
}


// The signed, exact workplace report already proves the breakdown by station.
// Construct this sheet from those figures only; never consume event-wide desk rows.
export function scopedOwnWorkplaceExportRows(report:Pick<OwnRegisterAdminReport,'stations'>|'inactive',desk:{id:string;name:string}){
 const names=new Map([[desk.id,desk.name]])
 if(report==='inactive')return [['Geen actieve eigen kassa of geboekte bonnen voor deze werkplek.']]
 const bookedWorkplaces=(Object.keys(stationLabels) as Station[]).flatMap(station=>
  report.stations[station].receiptCount>0?[{workplaceId:desk.id,station,...report.stations[station]}]:[])
 return ownWorkplaceExportRows({report:{bookedWorkplaces}},report,names)
}
