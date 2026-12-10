import {checkedLegacySale,summarizeSalesRevenue,type SalesRevenueRow,validLegacyRegister} from './revenue-summary.ts'

type SourceRow=Record<string,unknown>
type Desk={workplaceId:string;openingCents:number|null;netCashCents:number;expectedCents:number|null}

export const legacyCashOpeningUnknown='Niet ingesteld'
export const legacyCashExpectedUnknown='Niet bevestigd'

/** One pass over verified records. A cash sale does not require that a float
 * was configured. Without a recorded opening amount, the net sale is still
 * known but the expected physical cash balance is not. No other ledger enters
 * this calculation and a refund keeps its original workplace. */
export function legacySalesCloseout(transactions:readonly SourceRow[],registers:readonly SourceRow[],eventId:string,scopeWorkplaceId:string|null=null){
 const verified:SalesRevenueRow[]=[]
 const desks=new Map<string,Desk>()
 for(const row of registers){
  if(!row||!validLegacyRegister(row,eventId)||(scopeWorkplaceId&&row.workplace_id!==scopeWorkplaceId))return null
  const workplaceId=row.workplace_id as string,openingCents=row.opening_cash_cents as number
  if(desks.has(workplaceId))return null
  desks.set(workplaceId,{workplaceId,openingCents,netCashCents:0,expectedCents:openingCents})
 }
 for(const row of transactions){
  const cents=row?checkedLegacySale(row,eventId,scopeWorkplaceId):null
  if(cents===null)return null
  verified.push({total_cents:cents,transaction_type:String(row.transaction_type),sale_category:String(row.sale_category),payment_method:String(row.payment_method)})
  if(row.payment_method==='card')continue
  const signed=row.transaction_type==='refund'?-cents:cents
  const workplaceId=row.workplace_id as string
  const desk=desks.get(workplaceId)??{workplaceId,openingCents:null,netCashCents:0,expectedCents:null}
  desk.netCashCents+=signed
  if(desk.openingCents!==null)desk.expectedCents=desk.openingCents+desk.netCashCents
  desks.set(workplaceId,desk)
 }
 const tills=[...desks.values()].sort((a,b)=>a.workplaceId.localeCompare(b.workplaceId))
 if(tills.some(d=>!Number.isSafeInteger(d.netCashCents)||
   (d.expectedCents!==null&&!Number.isSafeInteger(d.expectedCents))))return null
 try{return {net:summarizeSalesRevenue(verified),tills}}catch{return null}
}

/** Append after the original summary rows to keep existing workbook references stable. */
export function legacyRefundSummary(net:ReturnType<typeof summarizeSalesRevenue>){
 return [
  ['Bruto verkoop vóór terugbetalingen',net.gross],
  ['Terugbetaald via cash',net.refundedCash],
  ['Terugbetaald via kaart',net.refundedCard],
 ] as const
}
