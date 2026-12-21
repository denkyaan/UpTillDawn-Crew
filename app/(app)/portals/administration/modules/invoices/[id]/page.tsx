import {peppolCopy} from "@/lib/administration/peppol-copy"
import {canUseAdminFinance,financeWorkspacePath,invoiceWorkspacePath} from "@/lib/administration/finance-workspace"
import {administrationPageAccess} from "@/lib/administration/page-access"
import {AdministrationUnavailable} from "@/components/administration/administration-unavailable"
import {invoiceStatusLabels,invoiceStatuses,isClosedInvoice,isOverdueInvoice} from "@/lib/administration/invoice-status"
import Link from "next/link"
import {notFound,redirect} from "next/navigation"
import {requestUiLocale} from "@/lib/server-locale"
import {financialAmountCents,invalidFinanceSettlementIssue,reconcileFinanceInvoice,totalFinancialCents} from "@/lib/administration/finance-reconciliation"

import {confirmedFinancePaymentHistory,confirmedFinanceReminderSummary} from "@/lib/administration/finance-history-rows"
import {comparePostgresJsonTimestamps} from "@/lib/postgres-json-timestamp"
import {withRequestDeadline} from "@/lib/request-deadline"

const unreadInvoiceResult={data:null,error:new Error('invoice_read_unconfirmed'),count:null} as const
const emptyInvoicePage={data:[],error:null,count:null} as const
async function invoiceRead<T>(read:(signal:AbortSignal)=>PromiseLike<T>){
 try{return await withRequestDeadline(5_500,read)}
 catch{return unreadInvoiceResult}
}

type DetailRead<Row>={data:Row[]|null;error:unknown;count:number|null}

function validInvoiceRowIds(rows:readonly {id:string}[]){
 const ids=rows.map(row=>row?.id)
 return ids.every(value=>typeof value==="string"&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value))&&new Set(ids).size===ids.length
}

function confirmedInvoiceSample<Row extends {id:string}>(result:DetailRead<Row>){
 return result.error===null&&Array.isArray(result.data)&&result.count!==null&&Number.isSafeInteger(result.count)&&result.count>=0&&
  result.data.length===Math.min(result.count,100)&&validInvoiceRowIds(result.data)?result.data:null
}

async function invoiceHistoryRemainder<Row extends {id:string}>(
 first:readonly {id:string}[]|null,count:number|null,query:(from:number,to:number,signal:AbortSignal)=>PromiseLike<DetailRead<Row>>,
){
 if(!first||count===null||count<=100||count>1000)return emptyInvoicePage
 return invoiceRead(async signal=>{
  const data:Row[]=[]
  for(let offset=100;offset<count;offset+=500){
   if(signal.aborted)return unreadInvoiceResult
   const end=Math.min(offset+499,count-1)
   const page=await query(offset,end,signal)
   if(signal.aborted||page.error!==null||page.count!==count||!Array.isArray(page.data)||page.data.length!==end-offset+1)
    return unreadInvoiceResult
   data.push(...page.data)
  }
  return validInvoiceRowIds([...first,...data])?{data,error:null,count}:unreadInvoiceResult
 })
}

export default async function InvoiceDetails({params,adminTool=false}:{params:Promise<{id:string}>;adminTool?:boolean}){
 const id=(await params).id.toLowerCase()
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))notFound()
 const access=await administrationPageAccess("effective")
 if(!access.ok){
  if(access.status===503)return <AdministrationUnavailable locale={await requestUiLocale()} inAdmin={adminTool}/>
  redirect(adminTool?(access.status===401?"/login":"/unauthorized"):(access.status===401?"/login/administration":"/portals"))
 }
 if(adminTool&&!canUseAdminFinance(access.user))notFound()
 const {db:supabase}=access
 const {data:doc,error}=await invoiceRead(signal=>supabase.from("admin_financial_documents").select("id,kind,status,document_number,issue_date,due_date,currency,net_amount,tax_amount,gross_amount,notes,original_invoice_id").eq("id",id).in("kind",["sales_invoice","purchase_invoice"]).retry(false).abortSignal(signal).maybeSingle())
 const locale=await requestUiLocale()
 if(error!==null)return <AdministrationUnavailable locale={locale} inAdmin={adminTool}/>
 if(doc===null)notFound()
 if(doc?.id!==id)return <AdministrationUnavailable locale={locale} inAdmin={adminTool}/>
 const [paymentFirst,reminderFirst,creditFirst]=await Promise.all([
  invoiceRead(signal=>supabase.from("admin_financial_payments").select("id,amount,paid_on,bank_reference,note",{count:"exact"}).eq("document_id",id).order("paid_on",{ascending:false}).order("id",{ascending:false}).limit(100).retry(false).abortSignal(signal)),
  invoiceRead(signal=>supabase.from("admin_payment_reminders").select("id,reminder_number,subject,recipient_email,status,created_at",{count:"exact"}).eq("document_id",id).order("created_at",{ascending:false}).order("id",{ascending:false}).limit(100).retry(false).abortSignal(signal)),
  invoiceRead(signal=>supabase.from("admin_financial_documents").select("id,document_number,status,issue_date,gross_amount,currency",{count:"exact"}).eq("kind","credit_note").eq("original_invoice_id",id).order("issue_date",{ascending:false}).order("id",{ascending:false}).limit(100).retry(false).abortSignal(signal))
 ])
 const {count:paymentCount}=paymentFirst
 const {count:reminderTotal}=reminderFirst
 const {count:creditNoteCount}=creditFirst
 const paymentSample=confirmedInvoiceSample(paymentFirst)
 const payments=paymentSample?.every(confirmedFinancePaymentHistory)?paymentSample:null
 const reminders=confirmedInvoiceSample(reminderFirst)
 const creditNotes=confirmedInvoiceSample(creditFirst)
 const paymentsError=payments===null
 const remindersError=reminders===null||reminders.some((row,index)=>!confirmedFinanceReminderSummary(row)||
  (index>0&&(comparePostgresJsonTimestamps(reminders[index-1].created_at,row.created_at)??0)<0))
 const creditNotesError=creditNotes===null
 const [paymentTotals,creditTotals]=await Promise.all([
  invoiceHistoryRemainder(payments,paymentCount,(from,to,signal)=>supabase.from("admin_financial_payments").select("id,amount",{count:"exact"}).eq("document_id",id).order("paid_on",{ascending:false}).order("id",{ascending:false}).range(from,to).retry(false).abortSignal(signal)),
  invoiceHistoryRemainder(creditNotes,creditNoteCount,(from,to,signal)=>supabase.from("admin_financial_documents").select("id,gross_amount,status,currency",{count:"exact"}).eq("kind","credit_note").eq("original_invoice_id",id).order("issue_date",{ascending:false}).order("id",{ascending:false}).range(from,to).retry(false).abortSignal(signal)),
 ])
 const labels={
  nl:{back:"Terug naar facturen",title:"Factuurdetails",number:"Factuurnummer",kind:"Type",status:"Status",issue:"Factuurdatum",due:"Vervaldatum",net:"Exclusief btw",tax:"Btw",gross:"Totaal",notes:"Notities",finance:"Open financiële administratie",payments:"Geregistreerde betalingen",reminders:"Betalingsherinneringen",none:"Geen registraties",loadError:"Gegevens konden niet geladen worden",paidOn:"Betaald op",reference:"Bankreferentie",recipient:"Ontvanger",recorded:"Geregistreerd",amount:"Bedrag",paymentSummary:"Betalingsoverzicht",recordedAmount:"Geregistreerd bedrag",outstanding:"Nog te betalen",overpaid:"Te veel betaald",displayed:"Betalingen getoond",tooMany:"Totaal niet beschikbaar bij meer dan 1.000 betalingen",progress:"Betalingsvoortgang",dueStatus:"Vervaldagstatus",overdue:"Vervallen",dueToday:"Vervalt vandaag",notDue:"Nog niet vervallen",noDue:"Geen vervaldatum",daysOverdue:"Dagen vervallen",latestReminder:"Laatste herinnering",noReminder:"Geen herinnering",closed:"Afgesloten",noBalance:"Geen openstaand saldo",discrepancy:"Betalingsverschil",statusMismatch:"Betalingsstatus komt niet overeen met registraties",checks:"Betalingscontrole",negative:"Negatief factuurbedrag",excess:"Betalingen groter dan factuurbedrag",missingTotal:"Factuur zonder totaalbedrag",fullySettled:"Onbetaalde factuur volledig vereffend",reminderCount:"Herinneringen getoond",incomplete:"Historiek onvolledig",creditNotes:"Gekoppelde creditnota's",creditedTotal:"Totaal goedgekeurde creditnota's",netAfterCredit:"Resterend factuurbedrag na creditnota's",creditNote:"Creditnota",originalInvoice:"Originele factuur",documentNumber:"Documentnummer",documentStatus:"Documentstatus",incompleteCredits:"Creditnota-overzicht onvolledig",reconciliation:"Financiële afstemming",finalBalance:"Totaal na creditnota's en betalingen",finalOverpayment:"Overbetaling na creditnota's",creditCount:"Creditnota's getoond",reconciliationUnavailable:"Afstemming niet beschikbaar zolang gegevens ontbreken",excessAfterCredits:"Betalingen overschrijden resterend factuurbedrag",combined:"Betalingen en creditnota's samen",afterCredits:"Betalingen na verrekening",outstandingAfterCredits:"Nog openstaand na verrekening",settlement:"Vereffening",excessCredits:"Creditnota's overschrijden het factuurbedrag"},
  fr:{back:"Retour aux factures",title:"Détails de la facture",number:"Numéro",kind:"Type",status:"Statut",issue:"Date de facture",due:"Échéance",net:"Hors TVA",tax:"TVA",gross:"Total",notes:"Notes",finance:"Ouvrir l'administration financière",payments:"Paiements enregistrés",reminders:"Rappels de paiement",none:"Aucun enregistrement",loadError:"Impossible de charger les données",paidOn:"Payé le",reference:"Référence bancaire",recipient:"Destinataire",recorded:"Enregistré",amount:"Montant",paymentSummary:"Suivi des paiements",recordedAmount:"Montant enregistré",outstanding:"Solde restant",overpaid:"Trop-perçu",displayed:"Paiements affichés",tooMany:"Total indisponible au-delà de 1 000 paiements",progress:"Progression du paiement",dueStatus:"État de l'échéance",overdue:"En retard",dueToday:"Échéance aujourd'hui",notDue:"Pas encore échu",noDue:"Aucune échéance",daysOverdue:"Jours de retard",latestReminder:"Dernier rappel",noReminder:"Aucun rappel",closed:"Clôturé",noBalance:"Aucun solde restant",discrepancy:"Écart de paiement",statusMismatch:"Le statut ne correspond pas aux paiements enregistrés",checks:"Contrôle des paiements",negative:"Montant de facture négatif",excess:"Paiements supérieurs au montant facturé",missingTotal:"Facture sans montant total",fullySettled:"Facture non payée entièrement réglée",reminderCount:"Rappels affichés",incomplete:"Historique incomplet",creditNotes:"Notes de crédit liées",creditedTotal:"Total des notes de crédit approuvées",netAfterCredit:"Solde après notes de crédit",creditNote:"Note de crédit",originalInvoice:"Facture d'origine",documentNumber:"Numéro de document",documentStatus:"Statut du document",incompleteCredits:"Liste des notes de crédit incomplète",reconciliation:"Rapprochement financier",finalBalance:"Solde après crédits et paiements",finalOverpayment:"Trop-perçu après crédits",creditCount:"Notes de crédit affichées",reconciliationUnavailable:"Rapprochement indisponible tant que les données sont incomplètes",excessAfterCredits:"Les paiements dépassent le solde après crédits",combined:"Paiements et notes de crédit combinés",afterCredits:"Paiements après compensation",outstandingAfterCredits:"Solde après compensation",settlement:"Règlement",excessCredits:"Les notes de crédit dépassent le montant de la facture"},
  en:{back:"Back to invoices",title:"Invoice details",number:"Invoice number",kind:"Type",status:"Status",issue:"Invoice date",due:"Due date",net:"Excluding VAT",tax:"VAT",gross:"Total",notes:"Notes",finance:"Open financial administration",payments:"Recorded payments",reminders:"Payment reminders",none:"No records",loadError:"Unable to load data",paidOn:"Paid on",reference:"Bank reference",recipient:"Recipient",recorded:"Recorded",amount:"Amount",paymentSummary:"Payment summary",recordedAmount:"Recorded amount",outstanding:"Outstanding balance",overpaid:"Overpayment",displayed:"Payments displayed",tooMany:"Total unavailable when more than 1,000 payments exist",progress:"Payment progress",dueStatus:"Due date status",overdue:"Overdue",dueToday:"Due today",notDue:"Not yet due",noDue:"No due date",daysOverdue:"Days overdue",latestReminder:"Latest reminder",noReminder:"No reminder",closed:"Closed",noBalance:"No outstanding balance",discrepancy:"Payment discrepancy",statusMismatch:"Payment status does not match recorded payments",checks:"Payment checks",negative:"Negative invoice amount",excess:"Payments exceed invoice amount",missingTotal:"Invoice has no total amount",fullySettled:"Unpaid invoice fully settled",reminderCount:"Reminders displayed",incomplete:"Incomplete history",creditNotes:"Linked credit notes",creditedTotal:"Total approved credit notes",netAfterCredit:"Invoice balance after credit notes",creditNote:"Credit note",originalInvoice:"Original invoice",documentNumber:"Document number",documentStatus:"Document status",incompleteCredits:"Incomplete credit note list",reconciliation:"Financial reconciliation",finalBalance:"Balance after credits and payments",finalOverpayment:"Overpayment after credits",creditCount:"Credit notes displayed",reconciliationUnavailable:"Reconciliation unavailable until all records are loaded",excessAfterCredits:"Payments exceed the balance after credits",combined:"Payments and credit notes combined",afterCredits:"Payments after credits",outstandingAfterCredits:"Outstanding after credits",settlement:"Settlement",excessCredits:"Credit notes exceed the invoice amount"},
  de:{back:"Zurück zu Rechnungen",title:"Rechnungsdetails",number:"Rechnungsnummer",kind:"Typ",status:"Status",issue:"Rechnungsdatum",due:"Fälligkeit",net:"Ohne MwSt.",tax:"MwSt.",gross:"Gesamt",notes:"Notizen",finance:"Finanzverwaltung öffnen",payments:"Erfasste Zahlungen",reminders:"Zahlungserinnerungen",none:"Keine Einträge",loadError:"Daten konnten nicht geladen werden",paidOn:"Bezahlt am",reference:"Bankreferenz",recipient:"Empfänger",recorded:"Erfasst",amount:"Betrag",paymentSummary:"Zahlungsübersicht",recordedAmount:"Erfasster Betrag",outstanding:"Offener Betrag",overpaid:"Überzahlung",displayed:"Angezeigte Zahlungen",tooMany:"Gesamtbetrag bei mehr als 1.000 Zahlungen nicht verfügbar",progress:"Zahlungsfortschritt",dueStatus:"Fälligkeitsstatus",overdue:"Überfällig",dueToday:"Heute fällig",notDue:"Noch nicht fällig",noDue:"Kein Fälligkeitsdatum",daysOverdue:"Tage überfällig",latestReminder:"Letzte Erinnerung",noReminder:"Keine Erinnerung",closed:"Abgeschlossen",noBalance:"Kein offener Saldo",discrepancy:"Zahlungsabweichung",statusMismatch:"Zahlungsstatus stimmt nicht mit den erfassten Zahlungen überein",checks:"Zahlungsprüfung",negative:"Negativer Rechnungsbetrag",excess:"Zahlungen übersteigen den Rechnungsbetrag",missingTotal:"Rechnung ohne Gesamtbetrag",fullySettled:"Unbezahlte Rechnung vollständig beglichen",reminderCount:"Angezeigte Erinnerungen",incomplete:"Unvollständiger Verlauf",creditNotes:"Verknüpfte Gutschriften",creditedTotal:"Summe genehmigter Gutschriften",netAfterCredit:"Rechnungsbetrag nach Gutschriften",creditNote:"Gutschrift",originalInvoice:"Ursprüngliche Rechnung",documentNumber:"Belegnummer",documentStatus:"Belegstatus",incompleteCredits:"Unvollständige Gutschriftenliste",reconciliation:"Finanzabgleich",finalBalance:"Saldo nach Gutschriften und Zahlungen",finalOverpayment:"Überzahlung nach Gutschriften",creditCount:"Angezeigte Gutschriften",reconciliationUnavailable:"Abgleich erst bei vollständigen Daten verfügbar",excessAfterCredits:"Zahlungen übersteigen den Saldo nach Gutschriften",combined:"Zahlungen und Gutschriften zusammen",afterCredits:"Zahlungen nach Verrechnung",outstandingAfterCredits:"Offen nach Verrechnung",settlement:"Ausgleich",excessCredits:"Gutschriften übersteigen den Rechnungsbetrag"}
 }[locale]
 const money=(value:number|null,currency=doc.currency??"EUR")=>value==null?"—":new Intl.NumberFormat(locale==="nl"?"nl-BE":locale==="fr"?"fr-BE":locale==="de"?"de-DE":"en-GB",{minimumFractionDigits:2,maximumFractionDigits:2}).format(value)+" "+currency
 const invalidSettlementCopy={
  nl:'Er is een betaling of creditnota geboekt terwijl de factuurstatus dit niet toelaat.',
  fr:'Un paiement ou une note de crédit a été enregistré alors que le statut de la facture ne le permet pas.',
  en:'A payment or credit note was recorded while the invoice status does not allow it.',
  de:'Eine Zahlung oder Gutschrift wurde erfasst, obwohl der Rechnungsstatus dies nicht zulässt.',
 }[locale]
 const complete=(rows:readonly {id:string}[]|null,more:readonly {id:string}[]|null,count:number|null,nextCount:number|null)=>
  rows!==null&&more!==null&&count!==null&&count<=1000&&rows.length+more.length===count&&(count<=100||nextCount===count)
 const centsOrNull=(value:unknown)=>{try{return financialAmountCents(value)}catch{return null}}
 const sumOrNull=(values:readonly unknown[])=>{try{return totalFinancialCents(values)}catch{return null}}
 const invoiceCents=centsOrNull(doc.gross_amount)
 const paidCents=!paymentsError&&paymentTotals.error===null&&complete(payments,paymentTotals.data,paymentCount,paymentTotals.count)&&
  paymentTotals.data?.every(payment=>(centsOrNull(payment.amount)??0)>0)?
  sumOrNull([...(payments??[]),...(paymentTotals.data??[])].map(payment=>payment.amount)):null
 const completePaymentHistory=paidCents!==null
 const paymentOnly=invoiceCents!==null&&paidCents!==null?reconcileFinanceInvoice(invoiceCents,paidCents,0,doc.status):null
 const recordedAmount=paidCents===null?null:paidCents/100
 const outstanding=paymentOnly===null?null:paymentOnly.outstandingCents/100
 const overpaid=paymentOnly===null?null:paymentOnly.overpaymentCents/100
 const today=new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Brussels",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date())
 const closed=isClosedInvoice(doc.status)
 const dueDate=doc.due_date??null
 const daysOverdue=dueDate&&isOverdueInvoice(doc.status,dueDate,today)?Math.floor((Date.parse(today+"T00:00:00Z")-Date.parse(dueDate+"T00:00:00Z"))/86400000):0
 const creditsComplete=!creditNotesError&&creditTotals.error===null&&complete(creditNotes,creditTotals.data,creditNoteCount,creditTotals.count)
 const allCredits=[...(creditNotes??[]),...(creditTotals.data??[])]
 const approvedCredits=allCredits.filter(note=>["approved","issued","paid"].includes(note.status))
 const creditCents=creditsComplete&&allCredits.every(note=>invoiceStatuses.some(status=>status===note.status))&&approvedCredits.every(note=>typeof doc.currency==="string"&&note.currency===doc.currency)?
  sumOrNull(approvedCredits.map(note=>note.gross_amount)):null
 const creditTotal=creditCents===null?null:creditCents/100
 const remainingAfterCredits=invoiceCents===null||creditCents===null?null:Math.max(0,invoiceCents-creditCents)/100
 const reconciliation=invoiceCents!==null&&paidCents!==null&&creditCents!==null&&Number.isSafeInteger(paidCents+creditCents)?
  reconcileFinanceInvoice(invoiceCents,paidCents,creditCents,doc.status):null
 const finalBalance=reconciliation?reconciliation.outstandingCents/100:0
 // Credit excess is a separate issue. The cash overpayment is limited to
 // recorded cash paid above the unpaid amount left after credit notes.
 const finalOverpayment=reconciliation&&invoiceCents!==null&&creditCents!==null&&paidCents!==null?
  Math.max(0,paidCents-Math.max(0,invoiceCents-creditCents))/100:0
 const fullReconciliation=reconciliation!==null
 const confirmedSettled=reconciliation?.issues.includes("settled_but_not_marked_paid")===true
 // The date on an unapproved draft is only a proposal, not a payment deadline.
 const invoiceStatus=doc.status
 const awaitingApproval=invoiceStatus==='draft'||invoiceStatus==='review'
 const dueState=closed?labels.closed:awaitingApproval?invoiceStatusLabels[locale][invoiceStatus]:
  confirmedSettled?labels.noBalance:!dueDate?labels.noDue:daysOverdue>0?labels.overdue:dueDate===today?labels.dueToday:labels.notDue
 const statusIssue=invalidFinanceSettlementIssue(doc.status)
 const statusInvalid=statusIssue!==null&&Boolean(reconciliation?.issues.includes(statusIssue)||paymentOnly?.issues.includes(statusIssue))
 const checks:string[]=[]
 if(completePaymentHistory){
  if(creditCents!==null&&invoiceCents!==null&&creditCents>invoiceCents)checks.push(labels.excessCredits)
  if(doc.gross_amount===null)checks.push(labels.missingTotal)
  if(doc.gross_amount!==null&&doc.gross_amount<0)checks.push(labels.negative)
  if(fullReconciliation&&finalOverpayment>0)checks.push(labels.excessAfterCredits)
  else if(creditCents===null&&overpaid!==null&&overpaid>0)checks.push(labels.excess)
  if(confirmedSettled)checks.push(labels.fullySettled)
  if(statusInvalid)checks.push(invalidSettlementCopy)
 }
 const progress=fullReconciliation&&invoiceCents!==null&&invoiceCents>0?Math.min(100,Math.max(0,Math.round(((paidCents??0)+(creditCents??0))/invoiceCents*100))):0
 const latestReminder=reminders?.[0]
 const statusMismatch=fullReconciliation&&doc.status==="paid"&&finalBalance>0
 const canRetryDetails=paymentsError||paymentTotals.error!==null||creditNotesError||creditTotals.error!==null||remindersError||
  (paymentCount!==null&&paymentCount<=1000&&!completePaymentHistory)||(creditNoteCount!==null&&creditNoteCount<=1000&&creditCents===null)
 const retryLabel={nl:"Opnieuw proberen",fr:"Réessayer",en:"Try again",de:"Erneut versuchen"}[locale]
 const fields=[[labels.number,doc.document_number],[labels.kind,doc.kind],[labels.status,doc.status],[labels.issue,doc.issue_date],[labels.due,doc.due_date],[labels.net,money(doc.net_amount)],[labels.tax,money(doc.tax_amount)],[labels.gross,money(doc.gross_amount)],[labels.notes,doc.notes]] as const
 return <main className="mx-auto max-w-3xl space-y-5 p-5"><Link href={invoiceWorkspacePath(adminTool)} className="text-sm underline">{labels.back}</Link><h1 className="text-2xl font-bold">{labels.title}</h1>{canRetryDetails&&<div className="space-y-2 rounded-xl border p-4" data-no-translate><p role="status">{labels.loadError}</p><a href="" className="inline-flex rounded-lg border px-3 py-2 text-sm font-semibold">{retryLabel}</a></div>}<dl className="grid gap-4 rounded-xl border p-5 sm:grid-cols-2">{fields.map(([label,value])=><div key={label}><dt className="text-sm text-muted-foreground">{label}</dt><dd className="break-words font-medium">{value??"—"}</dd></div>)}</dl><section className="space-y-3 rounded-xl border p-5" data-invoice-payment-summary><h2 className="text-lg font-semibold">{labels.paymentSummary}</h2>{!paymentsError&&<p className="text-sm text-muted-foreground">{labels.displayed}: {payments?.length??0}{paymentCount!==null?` / ${paymentCount}`:""}</p>}{completePaymentHistory?<dl className="grid gap-3 sm:grid-cols-3"><div><dt className="text-sm text-muted-foreground">{labels.recordedAmount}</dt><dd className="font-semibold">{money(recordedAmount)}</dd></div>{paymentOnly&&<><div><dt className="text-sm text-muted-foreground">{labels.outstanding}</dt><dd className="font-semibold">{money(outstanding)}</dd></div><div><dt className="text-sm text-muted-foreground">{labels.overpaid}</dt><dd className="font-semibold">{money(overpaid)}</dd></div></>}</dl>:<p role="status" className="text-sm">{paymentCount!==null&&paymentCount>1000?labels.tooMany:labels.incomplete}</p>}</section><section className="space-y-4 rounded-xl border p-5"><h2 className="text-lg font-semibold">{labels.dueStatus}</h2><dl className="grid gap-3 sm:grid-cols-2"><div><dt className="text-sm text-muted-foreground">{labels.dueStatus}</dt><dd className="font-semibold">{dueState}{dueState===labels.overdue?` · ${daysOverdue} ${labels.daysOverdue}`:""}</dd></div><div><dt className="text-sm text-muted-foreground">{labels.latestReminder}</dt><dd className="font-semibold">{remindersError?labels.loadError:latestReminder?`#${latestReminder.reminder_number} · ${latestReminder.created_at?.slice(0,10)??"—"}`:labels.noReminder}</dd></div></dl>{fullReconciliation&&!statusInvalid&&invoiceCents!==null&&invoiceCents>0&&<div><div className="mb-2 flex justify-between text-sm"><span>{labels.progress}</span><span>{progress}%</span></div><div className="h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label={labels.progress} aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}><div className="h-full rounded-full bg-violet-600" style={{width:`${progress}%`}} /></div></div>}{statusMismatch&&<p role="alert" className="text-sm font-medium text-amber-700 dark:text-amber-300">{labels.discrepancy}: {labels.statusMismatch}</p>}</section><section className="space-y-3 rounded-xl border p-5"><h2 className="text-lg font-semibold">{labels.payments}</h2>{paymentsError?<p role="alert">{labels.loadError}</p>:!payments?.length?<p className="text-sm text-muted-foreground">{labels.none}</p>:<ul className="divide-y">{payments.map(payment=><li key={payment.id} className="grid gap-1 py-3 text-sm sm:grid-cols-3"><span>{labels.paidOn}: {payment.paid_on??"—"}</span><span>{labels.amount}: {money(payment.amount)}</span><span>{labels.reference}: {payment.bank_reference??"—"}</span>{payment.note&&<span className="sm:col-span-3">{payment.note}</span>}</li>)}</ul>}</section><section className="space-y-3 rounded-xl border p-5"><h2 className="text-lg font-semibold">{labels.creditNotes}</h2>{!creditNotesError&&<p className="text-sm text-muted-foreground">{labels.creditCount}: {creditNotes?.length??0}{creditNoteCount!==null?` / ${creditNoteCount}`:""}</p>}{creditNotesError?<p role="alert">{labels.loadError}</p>:!creditNotes?.length?<p className="text-sm text-muted-foreground">{labels.none}</p>:<ul className="divide-y">{creditNotes.map(note=><li key={note.id} className="grid gap-1 py-3 text-sm sm:grid-cols-3"><span>{labels.documentNumber}: {note.document_number??"—"}</span><span>{labels.documentStatus}: {invoiceStatusLabels[locale][note.status as keyof typeof invoiceStatusLabels.nl]??note.status}</span><span>{money(note.gross_amount,note.currency)}</span></li>)}</ul>}{creditCents!==null&&invoiceCents!==null?<dl className="grid gap-3 border-t pt-3 sm:grid-cols-2"><div><dt className="text-sm text-muted-foreground">{labels.creditedTotal}</dt><dd className="font-semibold">{money(creditTotal)}</dd></div><div><dt className="text-sm text-muted-foreground">{labels.netAfterCredit}</dt><dd className="font-semibold">{money(remainingAfterCredits)}</dd></div></dl>:<p role="status" className="text-sm">{labels.incompleteCredits}</p>}</section><section className="space-y-3 rounded-xl border p-5" data-invoice-combined><h2 className="text-lg font-semibold">{labels.combined}</h2>{fullReconciliation?<dl className="grid gap-3 sm:grid-cols-3"><div><dt className="text-sm text-muted-foreground">{labels.creditedTotal}</dt><dd className="font-semibold">{money(creditTotal)}</dd></div><div><dt className="text-sm text-muted-foreground">{labels.afterCredits}</dt><dd className="font-semibold">{money(recordedAmount)}</dd></div><div><dt className="text-sm text-muted-foreground">{labels.outstandingAfterCredits}</dt><dd className="font-semibold">{money(finalBalance)}</dd></div></dl>:<p role="status" className="text-sm">{labels.reconciliationUnavailable}</p>}</section><section className="space-y-3 rounded-xl border p-5"><h2 className="text-lg font-semibold">{labels.reconciliation}</h2>{fullReconciliation?<dl className="grid gap-3 sm:grid-cols-2"><div><dt className="text-sm text-muted-foreground">{labels.finalBalance}</dt><dd className="font-semibold">{money(finalBalance)}</dd></div><div><dt className="text-sm text-muted-foreground">{labels.finalOverpayment}</dt><dd className="font-semibold">{money(finalOverpayment)}</dd></div></dl>:<p role="status" className="text-sm">{labels.reconciliationUnavailable}</p>}</section><section className="space-y-3 rounded-xl border p-5"><h2 className="text-lg font-semibold">{labels.checks}</h2>{!completePaymentHistory?<p role="status" className="text-sm">{labels.incomplete}</p>:checks.length?<ul className="list-disc space-y-1 pl-5 text-sm">{checks.map(check=><li key={check}>{check}</li>)}</ul>:<p className="text-sm text-muted-foreground">{labels.none}</p>}</section><section className="space-y-3 rounded-xl border p-5"><h2 className="text-lg font-semibold">{labels.reminders}</h2>{!remindersError&&<p className="text-sm text-muted-foreground">{labels.reminderCount}: {reminders?.length??0}{reminderTotal!==null?` / ${reminderTotal}`:""}</p>}{reminderTotal!==null&&reminderTotal>100&&<p role="status" className="text-sm">{labels.incomplete}</p>}{remindersError?<p role="alert">{labels.loadError}</p>:!reminders?.length?<p className="text-sm text-muted-foreground">{labels.none}</p>:<ul className="divide-y">{reminders.map(reminder=><li key={reminder.id} className="grid gap-1 py-3 text-sm sm:grid-cols-2"><span>#{reminder.reminder_number} · {reminder.status}</span><span>{labels.recorded}: {reminder.created_at?.slice(0,10)??"—"}</span><span>{reminder.subject}</span><span>{labels.recipient}: {reminder.recipient_email??"—"}</span></li>)}</ul>}</section><Link href={financeWorkspacePath(adminTool)} className="inline-block rounded-lg border px-4 py-2 text-sm">{labels.finance}</Link>{adminTool&&doc.kind==="sales_invoice"&&<Link href={`${invoiceWorkspacePath(true)}/${id}/peppol`} className="inline-block rounded-lg border px-4 py-2 text-sm">{peppolCopy[locale].title}</Link>}</main>
}
