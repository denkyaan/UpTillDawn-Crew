import {financeDraftAttemptField} from './finance-draft-attempt.ts'

const draftControls=[
 financeDraftAttemptField,'kind','net_amount','tax_amount','document_number','issue_date','due_date',
 'notes','event_id','counterparty_id','original_invoice_id',
] as const

/** Reject an ambiguous invoice before reading the event, payment terms, or original invoice. */
export function hasUnambiguousFinanceDraft(form:FormData,controls:readonly string[]=draftControls):boolean{
 return controls.every(name=>{
  const values=form.getAll(name)
  return values.length===0||(values.length===1&&typeof values[0]==='string')
 })
}
