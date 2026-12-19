/** Validate untrusted finance-summary RPC data before display or CSV export. */
export const financeSummaryKeys=['unpaid','partial','settled','overpaid'] as const
export type FinanceSummary=Record<(typeof financeSummaryKeys)[number],string>
export function validateFinanceSummary(value:unknown):value is FinanceSummary{
 if(!value||typeof value!=='object'||Array.isArray(value))return false
 const record=value as Record<string,unknown>
 return financeSummaryKeys.every(key=>typeof record[key]==='string'&&/^\d+$/.test(record[key])&&BigInt(record[key])<=BigInt(Number.MAX_SAFE_INTEGER))
}

const ledgerKeys=['documents','drafts','paid_cents','outstanding_cents','overdue_cents','overdue_1_30','overdue_31_60','overdue_61_plus'] as const
export function readFinanceLedgerSummary(value:unknown){
 if(!value||typeof value!=='object'||Array.isArray(value))return null
 const row=value as Record<(typeof ledgerKeys)[number],string>
 return ledgerKeys.every(k=>/^(?:0|[1-9]\d{0,18})$/.test(typeof row[k]==='string'?row[k]:'')&&
  (row[k].length<19||row[k]<='9223372036854775807'))?row:null
}
