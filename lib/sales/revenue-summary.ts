import {salesInstant} from './recorded-time.ts'

/** Financial totals are shown only when every visible, RLS-scoped row was loaded. */
export const MAX_REVENUE_TRANSACTIONS=20_000

export type SalesRevenueRow={
  transaction_type:string
  total_cents:unknown
  payment_method:string
  sale_category:string
}

export function revenueCoverageComplete(expected:number|null,loaded:number):boolean{
  return expected!==null&&Number.isSafeInteger(expected)&&expected>=0&&
    expected<=MAX_REVENUE_TRANSACTIONS&&loaded===expected
}

// The generated bigint may arrive as a number or a decimal string. Never
// coerce a missing or malformed amount into zero in a financial report.
function whole(value:unknown,max:number):number|null{
  const n=typeof value==='string'&&/^(0|[1-9][0-9]{0,14})$/.test(value)?Number(value):value
  return typeof n==='number'&&Number.isSafeInteger(n)&&n>=0&&n<=max?n:null
}

export function checkedLegacySale(row:Record<string,unknown>,event:string,workplace?:string|null,requireDetails=true):number|null{
  if(row.event_id!==event||typeof row.workplace_id!=='string'||!row.workplace_id||
     workplace&&row.workplace_id!==workplace||typeof row.id!=='string'||!row.id||
     requireDetails&&(!salesInstant(row.created_at)||
     typeof row.product_name!=='string'))return null
  const cents=legacyCents(row)
  const quantity=whole(row.quantity,10_000),price=whole(row.unit_price_cents,10_000_000)
  return cents!==null&&price!==null&&quantity!==null&&quantity>0&&quantity*price===cents?cents:null
}

function legacyCents(row:{total_cents?:unknown;transaction_type?:unknown;sale_category?:unknown;payment_method?:unknown}):number|null{
  return (row.transaction_type==='sale'||row.transaction_type==='refund')&&
    (row.sale_category==='merch'||row.sale_category==='token')&&
    (row.payment_method==='cash'||row.payment_method==='card')?whole(row.total_cents,100_000_000_000):null
}

export function validLegacyRegister(row:Record<string,unknown>,event:string):boolean{
  return row.event_id===event&&typeof row.workplace_id==='string'&&Boolean(row.workplace_id)&&
    typeof row.opening_cash_cents==='number'&&whole(row.opening_cash_cents,100_000_000)!==null
}

export function summarizeSalesRevenue(rows:readonly SalesRevenueRow[]){
  const totals={event:0,merch:0,token:0,cash:0,card:0,gross:0,refundedCash:0,refundedCard:0}
  for(const row of rows){
    const cents=legacyCents(row)
    if(cents===null)throw Error('Invalid recorded sale amount')
    const refund=row.transaction_type==='refund'
    const signed=refund?-cents:cents
    if(refund)totals[row.payment_method==='cash'?'refundedCash':'refundedCard']+=cents
    else totals.gross+=cents
    totals.event+=signed
    if(row.sale_category==='merch')totals.merch+=signed
    if(row.sale_category==='token')totals.token+=signed
    if(row.payment_method==='cash')totals.cash+=signed
    if(row.payment_method==='card')totals.card+=signed
  }
  if(Object.values(totals).some(amount=>!Number.isSafeInteger(amount)))throw Error('Sales total exceeds safe integer precision')
  return totals
}
