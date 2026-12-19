/** Validate database RPC results before displaying or exporting financial totals. */
export type TicketSalesSummary={event_id:string;source:string;sale_rows:string;quantity:string;gross_cents:string}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const nonNegativeInteger=(value:unknown):value is string=>typeof value==='string'&&/^\d+$/.test(value)&&BigInt(value)<=BigInt(Number.MAX_SAFE_INTEGER)
export function validateTicketSalesSummary(value:unknown):value is TicketSalesSummary[]{
 if(!Array.isArray(value)||value.length>10000)return false
 const scopedSources=new Set<string>()
 for(const row of value){
  if(!row||typeof row!=='object')return false
  const r=row as Record<string,unknown>
  if(typeof r.event_id!=='string'||!uuid.test(r.event_id)||
   typeof r.source!=='string'||r.source.length===0||r.source.length>160||
   !nonNegativeInteger(r.sale_rows)||!nonNegativeInteger(r.quantity)||!nonNegativeInteger(r.gross_cents))return false
  // The SQL snapshot groups by (event_id, source). A repeated group is
  // contradictory data, not another sale that can safely be added.
  const key=r.event_id.toLowerCase()+':'+r.source
  if(scopedSources.has(key))return false
  scopedSources.add(key)
 }
 return true
}

/** Aggregate exact integer cents without converting database values to floating point. */
export function ticketSalesTotals(rows:readonly TicketSalesSummary[]):{saleRows:bigint;quantity:bigint;grossCents:bigint}{
 return rows.reduce((sum,row)=>({
  saleRows:sum.saleRows+BigInt(row.sale_rows),
  quantity:sum.quantity+BigInt(row.quantity),
  grossCents:sum.grossCents+BigInt(row.gross_cents),
 }),{saleRows:BigInt(0),quantity:BigInt(0),grossCents:BigInt(0)})
}
export function formatTicketEuro(cents:bigint,locale:string):string{
 const whole=cents/BigInt(100)
 const fraction=String(cents%BigInt(100)).padStart(2,'0')
 return new Intl.NumberFormat(locale).format(whole)+(['nl','fr','de'].includes(locale)?',':'.')+fraction+' EUR'
}

/** Build stable per-event subtotals across sources, without floating-point arithmetic. */
export function ticketSalesByEvent(rows:readonly TicketSalesSummary[]):{eventId:string;sourceCount:number;saleRows:bigint;quantity:bigint;grossCents:bigint}[]{
 const grouped=new Map<string,{eventId:string;sources:Set<string>;saleRows:bigint;quantity:bigint;grossCents:bigint}>()
 for(const row of rows){
  let entry=grouped.get(row.event_id)
  if(!entry){entry={eventId:row.event_id,sources:new Set(),saleRows:BigInt(0),quantity:BigInt(0),grossCents:BigInt(0)};grouped.set(row.event_id,entry)}
  entry.sources.add(row.source)
  entry.saleRows+=BigInt(row.sale_rows)
  entry.quantity+=BigInt(row.quantity)
  entry.grossCents+=BigInt(row.gross_cents)
 }
 return [...grouped.values()].map(({eventId,sources,saleRows,quantity,grossCents})=>({eventId,sourceCount:sources.size,saleRows,quantity,grossCents})).sort((a,b)=>a.eventId.localeCompare(b.eventId))
}
