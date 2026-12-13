export const creditNoteSourceKinds=['sales_invoice','purchase_invoice'] as const
export const creditNoteSourceStatuses=['approved','issued','paid'] as const
export const creditNoteDraftCurrency='EUR'

export function isCreditNoteSource(value:unknown){
 if(!value||typeof value!=='object')return false
 const row=value as Record<string,unknown>
 return row.currency===creditNoteDraftCurrency&&creditNoteSourceKinds.some(kind=>kind===row.kind)&&
  creditNoteSourceStatuses.some(status=>status===row.status)
}

// Only complete, validated options should be presented in a financial form.
export function creditNoteSourceOptionId(value:unknown):string|null{
 if(!isCreditNoteSource(value))return null
 const row=value as Record<string,unknown>
 const amount=row.gross_amount
 return typeof row.id==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(row.id)&&
  (row.document_number===null||typeof row.document_number==='string')&&
  (typeof amount==='number'||typeof amount==='string'&&amount.trim()!=='')&&Number.isFinite(Number(amount))
  ?row.id:null
}
