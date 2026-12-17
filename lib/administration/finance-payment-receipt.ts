import {withRequestDeadline} from '../request-deadline.ts'
import {financialAmountCents} from './finance-reconciliation.ts'

export const financePaymentUnconfirmed={
 nl:'De boeking is niet bevestigd. Controleer het betalingsoverzicht voordat je opnieuw boekt.',
 fr:'L’enregistrement du paiement n’est pas confirmé. Vérifiez l’historique avant de réessayer.',
 en:'The payment record was not confirmed. Check the payment history before trying again.',
 de:'Die Buchung ist nicht bestätigt. Prüfe die Zahlungsliste, bevor du erneut buchst.',
} as const

export const financePaymentReceiptFields='id,document_id,amount,paid_on,bank_reference'
type PaymentKey={id:string;documentId:string;cents:number;paidOn:string;reference:string|null}
type PaymentReply={data:unknown;error:unknown}
type Receipt='saved'|'missing'|'conflict'|'unconfirmed'
type Reader=(signal:AbortSignal)=>PromiseLike<PaymentReply>

export async function financePaymentReceipt(expected:PaymentKey,read:Reader,parent?:AbortSignal):Promise<Receipt>{
 try{
  const result=await withRequestDeadline(3500,read,parent)
  if(result?.error!==null)return 'unconfirmed'
  const value=result.data
  if(value===null)return 'missing'
  if(!value||typeof value!=='object'||Array.isArray(value))return 'unconfirmed'
  const row=value as Record<string,unknown>
  if(typeof row.id!=='string'||row.id.toLowerCase()!==expected.id.toLowerCase()||
   typeof row.document_id!=='string'||typeof row.paid_on!=='string'||
   (row.bank_reference!==null&&typeof row.bank_reference!=='string'))return 'unconfirmed'
  if(typeof row.amount!=='number'&&typeof row.amount!=='string')return 'unconfirmed'
  return row.document_id.toLowerCase()===expected.documentId.toLowerCase()&&
   financialAmountCents(row.amount)===expected.cents&&row.paid_on===expected.paidOn&&
   row.bank_reference===expected.reference?'saved':'conflict'
 }catch{return 'unconfirmed'}
}

/** A response is not a payment receipt. Observe the same ledger key, without replaying the write. */
export async function confirmFinancePayment(
 expected:PaymentKey,write:Reader,read:Reader,parent?:AbortSignal,
):Promise<Exclude<Receipt,'missing'>>{
 let rejected=false
 try{
  const result=await withRequestDeadline(4500,write,parent)
  const code=(result?.error as {code?:unknown}|null)?.code
  rejected=typeof code==='string'&&['23505','23502','23514','42501','22P02'].includes(code)
 }catch{/* The write may have been accepted. */}
 const observed=await financePaymentReceipt(expected,read,parent)
 return observed==='missing'?rejected?'conflict':'unconfirmed':observed
}
