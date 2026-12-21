import {withRequestDeadline} from '../request-deadline.ts'
import {isFinanceCalendarDate} from './finance-draft-links.ts'

export const reminderUnconfirmed={
  nl:'De herinneringswijziging is niet bevestigd. Controleer het factuurdossier voordat je opnieuw probeert.',
  fr:'La modification du rappel n’est pas confirmée. Vérifiez le dossier de la facture avant de réessayer.',
  en:'The reminder change could not be confirmed. Check the invoice before trying again.',
  de:'Die Änderung der Erinnerung ist nicht bestätigt. Prüfe die Rechnung, bevor du es erneut versuchst.',
} as const

/** Undefined means the verified limit was reached; null is an unconfirmed read. */
export function nextPaymentReminderNumber(rows: unknown): number | null | undefined {
  if(!Array.isArray(rows)||rows.length>1)return null
  if(rows.length===0)return 1
  const n=rows[0]?.reminder_number
  if(typeof n!=='number'||!Number.isInteger(n)||n<1||n>9)return null
  return n===9?undefined:n+1
}

/** An incomplete history cannot assign the next sequential draft number. */
export async function readNextPaymentReminder(
 read:(signal:AbortSignal)=>PromiseLike<{data?:unknown;error?:unknown}>,
 parent?:AbortSignal,timeoutMs=5000,
):Promise<number|null|undefined>{
 try{
  return await withRequestDeadline(timeoutMs,async signal=>{
   const reply=await read(signal)
   signal.throwIfAborted()
   return reply?.error===null?nextPaymentReminderNumber(reply.data):null
  },parent)
 }catch{return null}
}

export async function confirmPaymentReminder(
  id:string, revisionChecked:boolean, write:(signal:AbortSignal)=>PromiseLike<{data?:unknown;error?:unknown}>, parent?:AbortSignal
) {
  try {
    const reply=await withRequestDeadline(8000,write,parent)
    if(reply?.error===null&&Array.isArray(reply.data)){
      if(reply.data.length===1&&reply.data[0]?.id===id)return 'saved'
      if(revisionChecked&&reply.data.length===0)return 'conflict'
    }
    const code=(reply?.error as {code?:unknown}|null)?.code
    if(code==='23505'||code==='23502'||code==='23514'||code==='42501'||code==='P0001')return 'rejected'
  } catch { /* No acknowledgement does not mean the transaction failed. */ }
  return 'unconfirmed'
}

type ReminderLocale = "nl" | "fr" | "en" | "de"

const recipientPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
export function validReminderRecipient(email: string): boolean {
  return email.length <= 320 && recipientPattern.test(email)
}

type ReminderInvoice = { kind: string; status: string; due_date: string | null }

export function overdueCustomerInvoice(invoice: ReminderInvoice, today: string): boolean {
  return invoice.kind === "sales_invoice"
    && (invoice.status === "approved" || invoice.status === "issued")
    && isFinanceCalendarDate(invoice.due_date) && isFinanceCalendarDate(today) && invoice.due_date < today
}

export function eligiblePaymentReminder(invoice: ReminderInvoice, today: string, outstanding: number): boolean {
  return overdueCustomerInvoice(invoice, today) && Number.isFinite(outstanding) && outstanding >= 0.01
}

const templates = {
  nl: ["Betalingsherinnering", "Hallo,", "Volgens onze administratie staat deze factuur nog open.", "Kan je de betaling nakijken? Als die ondertussen gebeurd is, mag je dit bericht negeren.", "Alvast bedankt."],
  fr: ["Rappel de paiement", "Bonjour,", "Selon notre comptabilité, cette facture est toujours impayée.", "Pourriez-vous vérifier le paiement ? S’il a déjà été effectué, veuillez ignorer ce message.", "Merci d’avance."],
  en: ["Payment reminder", "Hello,", "Our records show that this invoice remains unpaid.", "Could you check the payment? If you have already paid, please disregard this message.", "Thank you."],
  de: ["Zahlungserinnerung", "Guten Tag,", "Laut unserer Buchhaltung ist diese Rechnung noch offen.", "Bitte prüfen Sie die Zahlung. Falls Sie bereits gezahlt haben, können Sie diese Nachricht ignorieren.", "Vielen Dank."],
} as const

export function paymentReminderDraft(
  locale: ReminderLocale,
  reference: string | null,
  party: { kind: string; email: unknown } | undefined,
) {
  const resolvedEmail = party && (party.kind === "customer" || party.kind === "both") && typeof party.email === "string"
    ? party.email.trim() : ""
  const [title, greeting, reason, request, thanks] = templates[locale]
  const number = reference?.replace(/[\r\n\t]+/g, " ").trim().slice(0, 100)
  return {
    recipient: validReminderRecipient(resolvedEmail) ? resolvedEmail : "",
    subject: number ? title + " · " + number : title,
    body: [greeting, reason, request, thanks].join("\n\n"),
  }
}
