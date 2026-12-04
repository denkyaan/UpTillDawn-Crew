type ReminderLocale = "nl" | "fr" | "en" | "de"

const recipientPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
export function validReminderRecipient(email: string): boolean {
  return email.length <= 320 && recipientPattern.test(email)
}

type ReminderInvoice = { kind: string; status: string; due_date: string | null }

export function overdueCustomerInvoice(invoice: ReminderInvoice, today: string): boolean {
  return invoice.kind === "sales_invoice"
    && (invoice.status === "approved" || invoice.status === "issued")
    && !!invoice.due_date && invoice.due_date < today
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
