import {hasUnambiguousFinanceDraft} from '@/lib/administration/finance-draft-form'
import {FinanceDraftCreateForm} from '@/components/administration/finance-draft-create-form'
import {confirmFinanceDraftAttempt,financeDraftAttemptField,validFinanceDraftAttempt} from '@/lib/administration/finance-draft-attempt'
import {readFinanceLedgerSummary} from '@/lib/administration/finance-summary'
import {financePaymentReceipt,confirmFinancePayment,financePaymentReceiptFields,financePaymentUnconfirmed} from '@/lib/administration/finance-payment-receipt'
import {confirmFinanceWrite,readFinanceStatus,financeContactUnconfirmed,financeDraftUnconfirmed} from '@/lib/administration/finance-contact-write'
import {FinancialAttachmentDownload} from "@/components/administration/financial-attachment-download"
import {FinanceCsvDownload} from "@/components/administration/finance-csv-download"
import {confirmFinancialAttachment,inspectFinancialAttachmentDuplicate,type FinancialAttachmentDb} from '@/lib/administration/financial-attachment-confirmation'
import {canUseAdminFinance,financeWorkspaceField,financeWorkspacePath,officeFinancePath,adminFinancePath} from "@/lib/administration/finance-workspace"
import {AdministrationUnavailable} from "@/components/administration/administration-unavailable"
import {comparePostgresJsonTimestamps,postgresJsonTimestamp} from '@/lib/postgres-json-timestamp'
import {invoiceLineFormText,parseInvoiceLineForm} from '@/lib/administration/invoice-line-form'
import {confirmPaymentReminder,eligiblePaymentReminder,readNextPaymentReminder,overdueCustomerInvoice,paymentReminderDraft,reminderUnconfirmed,validReminderRecipient} from "@/lib/administration/payment-reminder-draft"
import {BillingAddressFields} from "@/components/administration/billing-address-fields"
import InvoiceLineCsvImport from "@/components/administration/invoice-line-csv-import"
import LocalDocumentOcrPreview from "@/components/administration/local-document-ocr-preview"
import PeppolDocumentFields from '@/components/administration/peppol-document-fields'
import {peppolFieldLabels,localeIndex} from '@/lib/administration/peppol-copy'
import {financialAmountCents,financialPaymentCents,totalFinancialCents,reconcileFinanceInvoice} from '@/lib/administration/finance-reconciliation'
import type { SupabaseClient } from '@supabase/supabase-js'
import { randomUUID } from 'node:crypto'
import { validateUploadSecurity, safeUploadName } from '@/lib/upload-security'
import { financialAttachmentPayload } from '@/lib/administration/financial-attachment-integrity'
import Link from 'next/link'
import {parseDocumentBalanceEvidence} from '@/lib/administration/document-balance-evidence'
import {creditNoteDraftCurrency,creditNoteSourceKinds,creditNoteSourceStatuses,creditNoteSourceOptionId} from '@/lib/administration/credit-note-source'
import {requestQueryOnce,withRequestDeadline,type CancellableQuery} from '@/lib/request-deadline'
import {financeContactFields,financeContactId} from '@/lib/administration/finance-contact-form'
import {financeDueDate,isFinanceCalendarDate,readFinanceDraftLinks} from '@/lib/administration/finance-draft-links'
import {confirmedFinancePaymentHistory,confirmedFinanceReminderHistory} from '@/lib/administration/finance-history-rows'
import {boundedQueries} from '@/lib/administration/bounded-queries'
import {readCompleteRowPages} from '@/lib/complete-row-pages'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { getCurrentUser } from '@/lib/actions/auth'
import { createClient } from '@/lib/supabase/crew-server'
import { canOpenPortal, type PortalAssignment } from '@/lib/portal-access'
import {currentPortalAssignments} from '@/lib/portal-access-server'
import { requestUiLocale } from '@/lib/server-locale'

const copy = {
 nl: {title:'Financiële administratie',intro:'Registreer conceptdocumenten. Admin beheert de definitieve goedkeuring. Peppol-bestanden kunnen worden voorbereid; verzending wordt afzonderlijk aangesloten.',new:'Nieuw concept',kind:'Documenttype',number:'Documentnummer',net:'Bedrag excl. btw',tax:'Btw-bedrag',notes:'Notities',save:'Concept opslaan',empty:'Nog geen financiële documenten.',back:'Administratie',error:'Document kon niet worden opgeslagen.',currency:'Valuta', totals:'Financieel overzicht', count:'Documenten', outstanding:'Nog niet betaald', paid:'Betaald', draft:'Concepten'},
 fr: {title:'Administration financière',intro:'Enregistrez des brouillons. Admin gère l’approbation définitive. Les fichiers Peppol peuvent être préparés ; l’envoi sera connecté séparément.',new:'Nouveau brouillon',kind:'Type de document',number:'Numéro du document',net:'Montant hors TVA',tax:'Montant TVA',notes:'Notes',save:'Enregistrer le brouillon',empty:'Aucun document financier.',back:'Administration',error:'Impossible d’enregistrer le document.',currency:'Devise', totals:'Vue financière', count:'Documents', outstanding:'Non payés', paid:'Payés', draft:'Brouillons'},
 en: {title:'Financial administration',intro:'Record draft documents. Admin handles final approval. Peppol files can be prepared; sending is connected separately.',new:'New draft',kind:'Document type',number:'Document number',net:'Net amount',tax:'VAT amount',notes:'Notes',save:'Save draft',empty:'No financial documents yet.',back:'Administration',error:'Document could not be saved.',currency:'Currency', totals:'Financial overview', count:'Documents', outstanding:'Unpaid', paid:'Paid', draft:'Drafts'},
 de: {title:'Finanzverwaltung',intro:'Erfasse Entwürfe. Admin verwaltet die endgültige Freigabe. Peppol-Dateien können vorbereitet werden; der Versand wird separat eingerichtet.',new:'Neuer Entwurf',kind:'Dokumenttyp',number:'Dokumentnummer',net:'Nettobetrag',tax:'MwSt.-Betrag',notes:'Notizen',save:'Entwurf speichern',empty:'Noch keine Finanzdokumente.',back:'Verwaltung',error:'Dokument konnte nicht gespeichert werden.',currency:'Währung', totals:'Finanzübersicht', count:'Dokumente', outstanding:'Unbezahlt', paid:'Bezahlt', draft:'Entwürfe'},
} as const

const documentKinds = {
 nl: ['Aankoopfactuur','Verkoopfactuur','Uitgave','Creditnota','Offerte'],
 fr: ['Facture d’achat','Facture de vente','Dépense','Note de crédit','Devis'],
 en: ['Purchase invoice','Sales invoice','Expense','Credit note','Quote'],
 de: ['Eingangsrechnung','Ausgangsrechnung','Ausgabe','Gutschrift','Angebot'],
} as const
const kindValues = ['purchase_invoice','sales_invoice','expense','credit_note','quote'] as const

const uploadLabels = {
 nl:{upload:'Bijlage toevoegen',file:'Factuur, bestelbon of betalingsbewijs (PDF of afbeelding, max. 20 MB)',attachments:'Bijlagen',failed:'Bijlage kon niet worden opgeslagen.',duplicate:'Dit bestand is al als bijlage bij dit document opgeslagen; er is geen tweede kopie toegevoegd.',unconfirmed:'Opslaan van de bijlage is niet bevestigd. Controleer de bijlagenlijst van dit document voordat je opnieuw uploadt.',fingerprint:'SHA-256',scanPending:'Wacht op veiligheidsscan',scanFailed:'Scan mislukt; contacteer beheerder',scanBlocked:'Bijlage geblokkeerd',scanUnavailable:'Scanstatus niet beschikbaar'},
 fr:{upload:'Ajouter une pièce jointe',file:'Facture, bon de commande ou preuve de paiement (PDF ou image, 20 Mo max.)',attachments:'Pièces jointes',failed:'Impossible d’enregistrer le fichier.',duplicate:'Ce fichier est déjà joint à ce document. Aucune deuxième copie n’a été enregistrée.',unconfirmed:'L’enregistrement de la pièce jointe n’est pas confirmé. Vérifiez la liste des pièces jointes de ce document avant de réessayer.',fingerprint:'SHA-256',scanPending:'En attente du contrôle de sécurité',scanFailed:'Échec du scan ; contactez un administrateur',scanBlocked:'Pièce jointe bloquée',scanUnavailable:'État du scan indisponible'},
 en:{upload:'Attach document',file:'Invoice, purchase order or payment proof (PDF or image, max 20 MB)',attachments:'Attachments',failed:'Attachment could not be saved.',duplicate:'This file is already attached to this document. No duplicate copy was saved.',unconfirmed:'Saving the attachment could not be confirmed. Check this document’s attachment list before uploading again.',fingerprint:'SHA-256',scanPending:'Awaiting security scan',scanFailed:'Scan failed; contact an administrator',scanBlocked:'Attachment blocked',scanUnavailable:'Scan status unavailable'},
 de:{upload:'Beleg hinzufügen',file:'Rechnung, Bestellung oder Zahlungsnachweis (PDF oder Bild, max. 20 MB)',attachments:'Anhänge',failed:'Anhang konnte nicht gespeichert werden.',duplicate:'Diese Datei ist bereits angehängt. Es wurde keine zweite Kopie gespeichert.',unconfirmed:'Das Speichern des Anhangs ist nicht bestätigt. Prüfe die Anhänge dieses Dokuments, bevor du die Datei erneut hochlädst.',fingerprint:'SHA-256',scanPending:'Warten auf Sicherheitsprüfung',scanFailed:'Scan fehlgeschlagen; Admin kontaktieren',scanBlocked:'Anhang gesperrt',scanUnavailable:'Scanstatus nicht verfügbar'},
} as const
const balanceStatus={
 nl:['Documentstanden konden niet volledig worden gecontroleerd.','Opnieuw controleren'],
 en:['Document balances could not be fully verified.','Check again'],
 fr:['Les soldes des documents n’ont pas pu être vérifiés.','Vérifier à nouveau'],
 de:['Die Dokumentensalden konnten nicht vollständig geprüft werden.','Erneut prüfen'],
} as const
const actionLabels = {
 nl: {review:'Ter controle indienen',approved:'Goedkeuren (Admin)',issued:'Als uitgereikt markeren',paid:'Als betaald markeren',void:'Annuleren'},
 fr: {review:'Soumettre à vérification',approved:'Approuver (Admin)',issued:'Marquer comme émis',paid:'Marquer comme payé',void:'Annuler'},
 en: {review:'Submit for review',approved:'Approve (Admin)',issued:'Mark as issued',paid:'Mark as paid',void:'Void'},
 de: {review:'Zur Prüfung einreichen',approved:'Genehmigen (Admin)',issued:'Als ausgestellt markieren',paid:'Als bezahlt markieren',void:'Stornieren'},
} as const
const transitions:Record<string,string[]> = {draft:['review'],review:['approved'],approved:['issued','paid','void'],issued:['paid','void']}
const statusLabels = {
 nl: {draft:'Concept',review:'Ter controle',approved:'Goedgekeurd',issued:'Uitgereikt',paid:'Betaald',void:'Geannuleerd'},
 fr: {draft:'Brouillon',review:'À vérifier',approved:'Approuvé',issued:'Émis',paid:'Payé',void:'Annulé'},
 en: {draft:'Draft',review:'In review',approved:'Approved',issued:'Issued',paid:'Paid',void:'Void'},
 de: {draft:'Entwurf',review:'In Prüfung',approved:'Genehmigt',issued:'Ausgestellt',paid:'Bezahlt',void:'Storniert'},
} as const
const kindLabels = {
 nl: {sales_invoice:'Verkoopfactuur',purchase_invoice:'Aankoopfactuur',credit_note:'Creditnota',expense:'Uitgave',quote:'Offerte'},
 fr: {sales_invoice:'Facture de vente',purchase_invoice:'Facture d’achat',credit_note:'Note de crédit',expense:'Dépense',quote:'Devis'},
 en: {sales_invoice:'Sales invoice',purchase_invoice:'Purchase invoice',credit_note:'Credit note',expense:'Expense',quote:'Quote'},
 de: {sales_invoice:'Ausgangsrechnung',purchase_invoice:'Eingangsrechnung',credit_note:'Gutschrift',expense:'Ausgabe',quote:'Angebot'},
} as const
function translatedLabel<T extends string>(labels:Record<string,T>,value:string):string {
 return labels[value] ?? value
}


async function financeAccess(adminTool=false) {
 const current = await getCurrentUser()
 if (!current) redirect('/login')
 if(adminTool&&!canUseAdminFinance(current))redirect('/unauthorized')
 if ((!current.approved || Boolean(current.account_blocked)) && !current.isOwner) redirect('/portals')
 const supabase = await createClient()
 // The parent layout and PortalSwitcher reuse this verified read per request.
 // Privileged accounts skip it; all other users remain fail-closed.
 if (!current.realIsAdmin && !current.isOwner) {
   const {data,error}=await currentPortalAssignments()
   if(error)return null
   if(!canOpenPortal('administration',(data??[]) as PortalAssignment[],{
     approved:current.approved,blocked:current.account_blocked===true,
   })) redirect('/portals')
 }
 return {supabase,actorId:current.id,isAdmin:current.realIsAdmin || current.isOwner}
}

async function requireAdministration(formData:FormData) {
 const adminTool=formData.get(financeWorkspaceField)==="admin"
 const access=await financeAccess(adminTool)
 if(!access)throw Error('Administration access temporarily unavailable')
 return {...access,location:financeWorkspacePath(adminTool)}
}

async function createCounterparty(formData:FormData) {
 'use server'
 const {supabase,location}=await requireAdministration(formData)
 const fields=financeContactFields(formData)
 if(!fields)redirect(location+'?error=1')
 const id=randomUUID()
 const result=await confirmFinanceWrite(id,signal=>requestQueryOnce((supabase as unknown as SupabaseClient).from('admin_counterparties').insert({id,...fields}).select('id'),signal))
 if(result==='rejected')redirect(location+'?error=1')
 if(result==='unconfirmed')redirect(location+'?contactUnconfirmed=1')
 revalidatePath(officeFinancePath)
 revalidatePath(adminFinancePath)
 redirect(location)
}

async function updateCounterparty(formData:FormData) {
 'use server'
 const {supabase,location}=await requireAdministration(formData)
 const id=financeContactId(formData)
 const fields=financeContactFields(formData)
 if(!fields||!id)redirect(location+'?error=1')
 const result=await confirmFinanceWrite(id,signal=>requestQueryOnce((supabase as unknown as SupabaseClient).from('admin_counterparties').update(fields).eq('id',id).select('id'),signal))
 if(result==='rejected')redirect(location+'?error=1')
 if(result==='unconfirmed')redirect(location+'?contactUnconfirmed=1')
 revalidatePath(officeFinancePath)
 revalidatePath(adminFinancePath)
 redirect(location)
}

async function createDraft(formData:FormData) {
 'use server'
 const {supabase,location,actorId}=await requireAdministration(formData)
 const attempt=formData.get(financeDraftAttemptField)
 const invalid=()=>attempt===null?redirect(location+'?error=1'):'rejected' as const
 if(!hasUnambiguousFinanceDraft(formData)||(attempt!==null&&!validFinanceDraftAttempt(attempt)))return invalid()
 const kind = String(formData.get('kind') ?? '')
 const allowed = ['sales_invoice','purchase_invoice','credit_note','expense','quote']
 if (!allowed.includes(kind)) return invalid()
 const netRaw=String(formData.get('net_amount')??'').trim()
 const taxRaw=String(formData.get('tax_amount')??'').trim()
 // Reject empty and over-precise amounts server-side, even when browser validation is bypassed.
 const validAmount=(value:string)=>/^(?:0|[1-9]\d{0,8})(?:\.\d{1,2})?$/.test(value)
 if(!validAmount(netRaw)||!validAmount(taxRaw))return invalid()
 const net=Number(netRaw)
 const tax=Number(taxRaw)
 const documentNumber = String(formData.get('document_number') ?? '').trim().slice(0,100)
 const issueDate=String(formData.get('issue_date')??'')
 let dueDate=String(formData.get('due_date')??'')
 const validDate=(value:string)=>!value||isFinanceCalendarDate(value)
 if(!validDate(issueDate)||!validDate(dueDate)||(dueDate&&(!issueDate||dueDate<issueDate)))return invalid()
 const notes = String(formData.get('notes') ?? '').trim().slice(0,2000)
 const eventId=String(formData.get('event_id')??'')
 const counterpartyId=String(formData.get('counterparty_id')??'')
 const originalInvoiceId=String(formData.get('original_invoice_id')??'')
 const links=await readFinanceDraftLinks({kind,eventId,partyId:counterpartyId,originalId:originalInvoiceId},{
  event:(id,signal)=>supabase.from('events').select('id').eq('id',id).retry(false).abortSignal(signal).maybeSingle(),
  party:(id,signal)=>(supabase as unknown as SupabaseClient).from('admin_counterparties').select('id,kind,payment_terms_days').eq('id',id).retry(false).abortSignal(signal).maybeSingle(),
  original:(id,signal)=>supabase.from('admin_financial_documents').select('id,kind,status,currency').eq('id',id).retry(false).abortSignal(signal).maybeSingle(),
 })
 if(links.status==='invalid')return invalid()
 if(links.status!=='ready')return attempt===null?redirect(location+'?draftUnconfirmed=1'):'unconfirmed' as const
 if(links.terms!==null&&!dueDate&&issueDate&&['sales_invoice','purchase_invoice'].includes(kind)){
  const due=financeDueDate(issueDate,links.terms)
  if(due===null)return invalid()
  dueDate=due
 }

 const id=attempt??crypto.randomUUID()
 const payload={
   id,kind, document_number:documentNumber || null, net_amount:net, tax_amount:tax, event_id:eventId||null,
   notes:notes || null, status:'draft', currency:creditNoteDraftCurrency, counterparty_id:counterpartyId||null, issue_date:issueDate||null,due_date:dueDate||null,
   original_invoice_id:kind==='credit_note'?originalInvoiceId:null,
 }
 if(attempt!==null){
  const result=await confirmFinanceDraftAttempt(payload,actorId,
   signal=>supabase.from('admin_financial_documents').insert(payload).select('id').retry(false).abortSignal(signal),
   signal=>supabase.from('admin_financial_documents').select('id,created_by,kind,document_number,net_amount,tax_amount,event_id,notes,status,currency,counterparty_id,issue_date,due_date,original_invoice_id')
    .eq('id',id).eq('created_by',actorId).retry(false).abortSignal(signal).maybeSingle())
  if(result==='saved'){revalidatePath(officeFinancePath);revalidatePath(adminFinancePath)}
  return result
 }
 const result=await confirmFinanceWrite(id,signal=>requestQueryOnce(supabase.from('admin_financial_documents').insert(payload).select('id'),signal))
 if(result==='rejected')redirect(location+'?error=1')
 if(result!=='saved')redirect(location+'?draftUnconfirmed=1')
 revalidatePath(officeFinancePath)
 revalidatePath(adminFinancePath)
 redirect(location)
}

async function addInvoiceLine(formData:FormData) {
 'use server'
 const {supabase,location}=await requireAdministration(formData)
 const documentId=invoiceLineFormText(formData,'document_id')
 const line=parseInvoiceLineForm(formData)
 const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
 if(!uuid.test(documentId)||!line)redirect(location+'?error=1')
 const draft=await readFinanceStatus(documentId,signal=>requestQueryOnce(supabase.from('admin_financial_documents').select('id,status').eq('id',documentId).single(),signal))
 if(draft!=='draft')redirect(location+'?error=1')
 const lineId=crypto.randomUUID()
 const result=await confirmFinanceWrite(lineId,signal=>requestQueryOnce(supabase.from('admin_financial_lines').insert({id:lineId,document_id:documentId,...line}).select('id'),signal))
 if(result==='rejected')redirect(location+'?error=1')
 if(result!=='saved')redirect(location+'?draftUnconfirmed=1')
 revalidatePath(officeFinancePath)
 revalidatePath(adminFinancePath)
 redirect(location)
}

async function updateInvoiceLine(formData:FormData) {
 'use server'
 const {supabase,location}=await requireAdministration(formData)
 const documentId=invoiceLineFormText(formData,'document_id')
 const lineId=invoiceLineFormText(formData,'line_id')
 const line=parseInvoiceLineForm(formData)
 const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
 if(!uuid.test(documentId)||!uuid.test(lineId)||!line)redirect(location+'?error=1')
 const draft=await readFinanceStatus(documentId,signal=>requestQueryOnce(supabase.from('admin_financial_documents').select('id,status').eq('id',documentId).maybeSingle(),signal))
 if(draft!=='draft')redirect(location+'?error=1')
 const result=await confirmFinanceWrite(lineId,signal=>requestQueryOnce(supabase.from('admin_financial_lines').update(line).eq('id',lineId).eq('document_id',documentId).select('id'),signal))
 if(result==='rejected')redirect(location+'?error=1')
 if(result!=='saved')redirect(location+'?draftUnconfirmed=1')
 revalidatePath(officeFinancePath)
 revalidatePath(adminFinancePath)
 redirect(location)
}

async function removeInvoiceLine(formData:FormData) {
 'use server'
 const {supabase,location}=await requireAdministration(formData)
 const documentId=invoiceLineFormText(formData,'document_id')
 const lineId=invoiceLineFormText(formData,'line_id')
 const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
 if(!uuid.test(documentId)||!uuid.test(lineId))redirect(location+'?error=1')
 const draft=await readFinanceStatus(documentId,signal=>requestQueryOnce(supabase.from('admin_financial_documents').select('id,status').eq('id',documentId).single(),signal))
 if(draft!=='draft')redirect(location+'?error=1')
 const result=await confirmFinanceWrite(lineId,signal=>requestQueryOnce(supabase.from('admin_financial_lines').delete().eq('id',lineId).eq('document_id',documentId).select('id'),signal))
 if(result==='rejected')redirect(location+'?error=1')
 if(result!=='saved')redirect(location+'?draftUnconfirmed=1')
 revalidatePath(officeFinancePath)
 revalidatePath(adminFinancePath)
 redirect(location)
}

async function updateDraftCounterparty(formData:FormData) {
 'use server'
 const {supabase,location}=await requireAdministration(formData)
 if(!hasUnambiguousFinanceDraft(formData,['document_id','counterparty_id','use_payment_terms']))redirect(location+'?error=1')
 const id=String(formData.get('document_id')??'')
 const counterpartyId=String(formData.get('counterparty_id')??'')
 const useTerms=formData.get('use_payment_terms')==='on'
 const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
 if(!uuid.test(id)||(counterpartyId&&!uuid.test(counterpartyId)))redirect(location+'?error=1')
 const documentRead=await withRequestDeadline(6000,signal=>supabase.from('admin_financial_documents').select('id,kind,status,issue_date').eq('id',id).retry(false).abortSignal(signal).maybeSingle()).catch(()=>null)
 if(documentRead?.error!==null)redirect(location+'?draftUnconfirmed=1')
 const {data:document}=documentRead
 if(document?.id!==id||document.status!=='draft')redirect(location+'?error=1')
 let calculatedDueDate:string|null=null
 if(useTerms&&(!counterpartyId||!document.issue_date||!['sales_invoice','purchase_invoice'].includes(document.kind)))redirect(location+'?error=1')
 if(useTerms&&!isFinanceCalendarDate(document.issue_date))redirect(location+'?error=1')
 if(counterpartyId){
  const partyRead=await withRequestDeadline(6000,signal=>(supabase as unknown as SupabaseClient).from('admin_counterparties').select('id,kind,payment_terms_days').eq('id',counterpartyId).retry(false).abortSignal(signal).maybeSingle()).catch(()=>null)
  if(partyRead?.error!==null)redirect(location+'?draftUnconfirmed=1')
  const {data:party}=partyRead
  if(party?.id!==counterpartyId||(document.kind==='sales_invoice'&&!['customer','both'].includes(party.kind))||(document.kind==='purchase_invoice'&&!['supplier','both'].includes(party.kind)))redirect(location+'?error=1')
  if(useTerms){
   calculatedDueDate=financeDueDate(document.issue_date,party.payment_terms_days)
   if(calculatedDueDate===null)redirect(location+'?error=1')
  }
 }
 const patch=useTerms?{counterparty_id:counterpartyId||null,due_date:calculatedDueDate}:{counterparty_id:counterpartyId||null}
 const result=await confirmFinanceWrite(id,signal=>{
  const draft=supabase.from('admin_financial_documents').update(patch).eq('id',id).eq('status','draft')
  // An amount of days calculated from a stale issue date is not a valid invoice due date.
  return (useTerms?draft.eq('kind',document.kind).eq('issue_date',document.issue_date!):draft).select('id').retry(false).abortSignal(signal)
 })
 if(result==='rejected')redirect(location+'?error=1')
 if(result!=='saved')redirect(location+'?draftUnconfirmed=1')
 revalidatePath(officeFinancePath)
 revalidatePath(adminFinancePath)
 redirect(location)
}

async function updateDraftNotes(formData:FormData) {
 'use server'
 const {supabase,location}=await requireAdministration(formData)
 if(!hasUnambiguousFinanceDraft(formData,['document_id','notes']))redirect(location+'?error=1')
 const id=String(formData.get('document_id')??'')
 const notes=String(formData.get('notes')??'').trim()
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)||notes.length>2000)redirect(location+'?error=1')
 const result=await confirmFinanceWrite(id,signal=>supabase.from('admin_financial_documents').update({notes:notes||null}).eq('id',id).eq('status','draft').select('id').retry(false).abortSignal(signal))
 if(result==='rejected')redirect(location+'?error=1')
 if(result!=='saved')redirect(location+'?draftUnconfirmed=1')
 revalidatePath(officeFinancePath)
 revalidatePath(adminFinancePath)
 redirect(location)
}

async function updateDraftDocumentNumber(formData:FormData) {
 'use server'
 const {supabase,location}=await requireAdministration(formData)
 if(!hasUnambiguousFinanceDraft(formData,['document_id','document_number']))redirect(location+'?error=1')
 const id=String(formData.get('document_id')??'')
 const documentNumber=String(formData.get('document_number')??'').trim()
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)||documentNumber.length>100)redirect(location+'?error=1')
 const result=await confirmFinanceWrite(id,signal=>supabase.from('admin_financial_documents').update({document_number:documentNumber||null}).eq('id',id).eq('status','draft').select('id').retry(false).abortSignal(signal))
 if(result==='rejected')redirect(location+'?error=1')
 if(result!=='saved')redirect(location+'?draftUnconfirmed=1')
 revalidatePath(officeFinancePath)
 revalidatePath(adminFinancePath)
 redirect(location)
}

async function updateInvoiceDates(formData:FormData) {
 'use server'
 const {supabase,location}=await requireAdministration(formData)
 if(!hasUnambiguousFinanceDraft(formData,['document_id','issue_date','due_date','use_payment_terms']))redirect(location+'?error=1')
 const id=String(formData.get('document_id')??'')
 const issueDate=String(formData.get('issue_date')??'')
 let dueDate=String(formData.get('due_date')??'')
 const useTerms=formData.get('use_payment_terms')==='on'
 const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
 const validDate=(value:string)=>!value||isFinanceCalendarDate(value)
 let termsSource:{kind:'sales_invoice'|'purchase_invoice';counterparty:string}|null=null
 if(!uuid.test(id)||!validDate(issueDate)||!validDate(dueDate)||(dueDate&&(!issueDate||dueDate<issueDate)))redirect(location+'?error=1')
 if(useTerms){
  if(!issueDate)redirect(location+'?error=1')
  const documentRead=await withRequestDeadline(6000,signal=>supabase.from('admin_financial_documents').select('id,kind,counterparty_id').eq('id',id).eq('status','draft').retry(false).abortSignal(signal).maybeSingle()).catch(()=>null)
  if(documentRead?.error!==null)redirect(location+'?draftUnconfirmed=1')
  const {data:document}=documentRead
  if(document?.id!==id||!['sales_invoice','purchase_invoice'].includes(document.kind)||!document.counterparty_id)redirect(location+'?error=1')
  const partyRead=await withRequestDeadline(6000,signal=>(supabase as unknown as SupabaseClient).from('admin_counterparties').select('id,kind,payment_terms_days').eq('id',document.counterparty_id).retry(false).abortSignal(signal).maybeSingle()).catch(()=>null)
  if(partyRead?.error!==null)redirect(location+'?draftUnconfirmed=1')
  const {data:party}=partyRead
  if(party?.id!==document.counterparty_id||(document.kind==='sales_invoice'&&!['customer','both'].includes(party.kind))||(document.kind==='purchase_invoice'&&!['supplier','both'].includes(party.kind)))redirect(location+'?error=1')
  const calculated=financeDueDate(issueDate,party.payment_terms_days)
  if(calculated===null)redirect(location+'?error=1')
  dueDate=calculated
  termsSource={kind:document.kind as 'sales_invoice'|'purchase_invoice',counterparty:document.counterparty_id}
 }
 const result=await confirmFinanceWrite(id,signal=>{
  const draft=supabase.from('admin_financial_documents').update({issue_date:issueDate||null,due_date:dueDate||null}).eq('id',id).eq('status','draft')
  return (termsSource?draft.eq('kind',termsSource.kind).eq('counterparty_id',termsSource.counterparty):draft).select('id').retry(false).abortSignal(signal)
 })
 if(result==='rejected')redirect(location+'?error=1')
 if(result!=='saved')redirect(location+'?draftUnconfirmed=1')
 revalidatePath(officeFinancePath)
 revalidatePath(adminFinancePath)
 redirect(location)
}

async function reminderOutstanding(supabase:SupabaseClient,documentId:string):Promise<number|null>{
 // Reuse the same exact-cent settlement calculation used for recording payments.
 const settlement=await loadFinancialSettlement(supabase,documentId)
 if(!settlement)return null
 if(settlement.kind!=='sales_invoice'||settlement.grossCents<=0||settlement.overpaymentCents!==0)return 0
 return settlement.outstandingCents/100
}
function belgianToday():string{
 return new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Brussels',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())
}

async function createPaymentReminder(formData:FormData) {
 'use server'
 const {supabase,location}=await requireAdministration(formData)
 const documentId=String(formData.get('document_id')??'')
 const recipient=String(formData.get('recipient_email')??'').trim()
 const subject=String(formData.get('subject')??'').trim()
 const body=String(formData.get('body')??'').trim()
 const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
 if(!uuid.test(documentId)||!validReminderRecipient(recipient)||subject.length<1||subject.length>200||body.length<1||body.length>10000)redirect(location+'?error=1')
 const invoiceRead=await withRequestDeadline(5000,signal=>supabase.from('admin_financial_documents')
  .select('id,kind,status,gross_amount,due_date').eq('id',documentId).retry(false).abortSignal(signal).maybeSingle()).catch(()=>null)
 if(!invoiceRead||invoiceRead.error!==null)redirect(location+'?reminderUnconfirmed=1')
 const invoice=invoiceRead.data
 const today=belgianToday()
 if(invoice?.id!==documentId||!overdueCustomerInvoice(invoice,today))redirect(location+'?error=1')
 const outstanding=await reminderOutstanding(supabase as unknown as SupabaseClient,documentId)
 if(outstanding===null)redirect(location+'?reminderUnconfirmed=1')
 if(!eligiblePaymentReminder(invoice,today,outstanding))redirect(location+'?error=1')
 const next=await readNextPaymentReminder(signal=>(supabase as unknown as SupabaseClient).from('admin_payment_reminders')
  .select('reminder_number').eq('document_id',documentId).order('reminder_number',{ascending:false}).limit(1).retry(false).abortSignal(signal))
 if(next===null)redirect(location+'?reminderUnconfirmed=1')
 if(next===undefined)redirect(location+'?error=1')
 const id=crypto.randomUUID()
 const written=await confirmPaymentReminder(id,false,signal=> (supabase as unknown as SupabaseClient).from('admin_payment_reminders').insert({id,document_id:documentId,reminder_number:next,recipient_email:recipient,subject,body,status:'draft'}).select('id').retry(false).abortSignal(signal))
 if(written==='rejected')redirect(location+'?error=1')
 if(written!=='saved')redirect(location+'?reminderUnconfirmed=1')
 revalidatePath(officeFinancePath)
 revalidatePath(adminFinancePath)
 redirect(location)
}

async function editPaymentReminderDraft(formData:FormData) {
 'use server'
 const {supabase,location}=await requireAdministration(formData)
 const id=String(formData.get('reminder_id')??'')
 const revisionRaw=String(formData.get('expected_revision')??'')
 const revision=Number(revisionRaw)
 if(!/^[1-9]\d{0,9}$/.test(revisionRaw)||!Number.isSafeInteger(revision)||revision>2147483647)redirect(location+'?error=1')
 const recipient=String(formData.get('recipient_email')??'').trim()
 const subject=String(formData.get('subject')??'').trim()
 const body=String(formData.get('body')??'').trim()
 const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
 if(!uuid.test(id)||recipient.length>320||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)||!subject||subject.length>200||!body||body.length>10000)redirect(location+'?error=1')
 const written=await confirmPaymentReminder(id,true,signal=> (supabase as unknown as SupabaseClient).from('admin_payment_reminders').update({recipient_email:recipient,subject,body}).eq('id',id).eq('status','draft').eq('revision',revision).select('id').retry(false).abortSignal(signal))
 if(written==='rejected')redirect(location+'?error=1')
 if(written==='conflict')redirect(location+'?conflict=1')
 if(written!=='saved')redirect(location+'?reminderUnconfirmed=1')
 revalidatePath(officeFinancePath)
 revalidatePath(adminFinancePath)
 redirect(location)
}

async function updatePaymentReminder(formData:FormData) {
 'use server'
 const {supabase,isAdmin,location}=await requireAdministration(formData)
 const id=String(formData.get('reminder_id')??'')
 const revisionRaw=String(formData.get('expected_revision')??'')
 const revision=Number(revisionRaw)
 if(!/^[1-9]\d{0,9}$/.test(revisionRaw)||!Number.isSafeInteger(revision)||revision>2147483647)redirect(location+'?error=1')
 const status=String(formData.get('status')??'')
 if(!isAdmin||!['approved','cancelled'].includes(status)||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))redirect(location+'?error=1')
 if(status==='approved'){
  const lookup=await withRequestDeadline(6000,signal=>(supabase as unknown as SupabaseClient).from('admin_payment_reminders').select('document_id').eq('id',id).eq('status','draft').retry(false).abortSignal(signal).maybeSingle()).catch(()=>null)
  if(!lookup||lookup.error)redirect(location+'?error=1')
  const reminder=lookup.data
  if(!reminder)redirect(location+'?conflict=1')
  const invoiceRead=await withRequestDeadline(6000,signal=>supabase.from('admin_financial_documents').select('id,kind,status,due_date,gross_amount').eq('id',reminder.document_id).retry(false).abortSignal(signal).maybeSingle()).catch(()=>null)
  const invoice=invoiceRead?.data
  if(!invoiceRead||invoiceRead.error!==null||!invoice||invoice.id!==reminder.document_id||!overdueCustomerInvoice(invoice,belgianToday()))redirect(location+'?error=1')
  const outstanding=await reminderOutstanding(supabase as unknown as SupabaseClient,reminder.document_id)
  if(outstanding===null||outstanding<=0.005)redirect(location+'?error=1')
 }
 const {data:{user}}=await supabase.auth.getUser()
 if(!user)redirect('/login')
 const patch=status==='approved'?{status,approved_by:user.id,approved_at:new Date().toISOString()}:{status}
 const written=await confirmPaymentReminder(id,true,signal=> (supabase as unknown as SupabaseClient).from('admin_payment_reminders').update(patch).eq('id',id).eq('status','draft').eq('revision',revision).select('id').retry(false).abortSignal(signal))
 if(written==='rejected')redirect(location+'?error=1')
 if(written==='conflict')redirect(location+'?conflict=1')
 if(written!=='saved')redirect(location+'?reminderUnconfirmed=1')
 revalidatePath(officeFinancePath)
 revalidatePath(adminFinancePath)
 redirect(location)
}


/** Query every relevant ledger entry, never assuming the first PostgREST page is complete.
 * Database triggers remain the authoritative protection against concurrent settlements. */
async function loadFinancialSettlement(db:SupabaseClient,documentId:string){
 try{
  const [{data:document,error:documentError},{data:payments,error:paymentsError,count:paymentCount},{data:credits,error:creditsError,count:creditCount}]=await withRequestDeadline(6000,signal=>Promise.all([
   db.from('admin_financial_documents').select('id,kind,status,gross_amount').eq('id',documentId).retry(false).abortSignal(signal).maybeSingle(),
   db.from('admin_financial_payments').select('amount',{count:'exact'}).eq('document_id',documentId).limit(1000).retry(false).abortSignal(signal),
   db.from('admin_financial_documents').select('gross_amount',{count:'exact'}).eq('kind','credit_note').eq('original_invoice_id',documentId).in('status',['approved','issued','paid']).limit(1000).retry(false).abortSignal(signal)
  ]))
  if(documentError!==null||document?.id!==documentId||paymentsError!==null||creditsError!==null||
   !Array.isArray(payments)||!Array.isArray(credits)||paymentCount===null||creditCount===null||
   paymentCount>1000||creditCount>1000||payments?.length!==paymentCount||credits?.length!==creditCount)return null
  const grossCents=financialAmountCents(document.gross_amount)
  const paidCents=totalFinancialCents((payments??[]).map(payment=>payment.amount))
  const creditedCents=totalFinancialCents((credits??[]).map(credit=>credit.gross_amount))
  const reconciliation=reconcileFinanceInvoice(grossCents,paidCents,creditedCents,document.status)
  return {...document,grossCents,paidCents,creditedCents,...reconciliation}
 }catch{
  return null
 }
}

async function recordFinancialPayment(formData:FormData) {
 'use server'
 const {supabase,location}=await requireAdministration(formData)
 if(!hasUnambiguousFinanceDraft(formData,[financeWorkspaceField,'document_id','payment_id','amount','paid_on','bank_reference']))redirect(location+'?error=1')
 const documentId=String(formData.get('document_id')??'')
 // Repeated submissions of this rendered form share a ledger primary key.
 // This also prevents duplicates when no bank reference was entered.
 const paymentId=String(formData.get('payment_id')??'')
 const amountRaw=String(formData.get('amount')??'').trim()
 const paidOn=String(formData.get('paid_on')??'')
 const bankReference=String(formData.get('bank_reference')??'').trim()
 const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
 if(!uuid.test(documentId)||!uuid.test(paymentId)||!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(paidOn)||bankReference.length>200)redirect(location+'?error=1')
 const validDate=!Number.isNaN(Date.parse(paidOn))&&new Date(paidOn).toISOString().slice(0,10)===paidOn
 if(!validDate)redirect(location+'?error=1')
 let amountCents:number
 try {amountCents=financialPaymentCents(amountRaw)}catch{redirect(location+'?error=1')}
 const amount=amountCents/100
 const db=supabase as unknown as SupabaseClient
 const key={id:paymentId,documentId,cents:amountCents,paidOn,reference:bankReference||null}
 const read=(signal:AbortSignal)=>db.from('admin_financial_payments').select(financePaymentReceiptFields)
  .eq('id',paymentId).retry(false).abortSignal(signal).maybeSingle()
 const previous=await financePaymentReceipt(key,read)
 if(previous==='conflict')redirect(location+'?error=1')
 if(previous==='unconfirmed')redirect(location+'?paymentUnconfirmed=1')
 if(previous!=='saved'){
  const settlement=await loadFinancialSettlement(db,documentId)
  if(!settlement||!['approved','issued','paid'].includes(settlement.status)||amountCents>settlement.outstandingCents){
   const replay=await financePaymentReceipt(key,read)
   if(replay==='unconfirmed'||!settlement&&replay==='missing')redirect(location+'?paymentUnconfirmed=1')
   if(replay!=='saved')redirect(location+'?error=1')
  }else{
   const result=await confirmFinancePayment(key,signal=>db.from('admin_financial_payments').insert({
    id:paymentId,document_id:documentId,amount,paid_on:paidOn,bank_reference:key.reference,
   }).retry(false).abortSignal(signal),read)
   if(result==='unconfirmed')redirect(location+'?paymentUnconfirmed=1')
   if(result!=='saved')redirect(location+'?error=1')
  }
 }
 revalidatePath(officeFinancePath)
 revalidatePath(adminFinancePath)
 redirect(location)
}

async function updateFinancialStatus(formData:FormData) {
 'use server'
 const {supabase,isAdmin,location}=await requireAdministration(formData)
 const id = String(formData.get('document_id') ?? '')
 const status = String(formData.get('status') ?? '')
 if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) redirect(location+'?error=1')
 const allowed = isAdmin ? ['review','approved','issued','paid','void'] : ['review']
 if (!allowed.includes(status)) redirect(location+'?error=1')
 const current=await readFinanceStatus(id,signal=>supabase.from('admin_financial_documents')
  .select('id,status').eq('id',id).abortSignal(signal).maybeSingle())
 if(!current)redirect(location+'?error=1')
 const transitions:Record<string,string[]> = {
  draft:['review'],review:['approved'],approved:['issued','paid','void'],issued:['paid','void']
 }
 if (!transitions[current]?.includes(status)) redirect(location+'?conflict=1')
 if(status==='paid'){
  const settlement=await loadFinancialSettlement(supabase as unknown as SupabaseClient,id)
  if(!settlement||settlement.grossCents<=0||settlement.outstandingCents!==0||settlement.overpaymentCents!==0)
   redirect(location+'?error=1')
 }
 const {data:{user}} = await supabase.auth.getUser()
 if (!user) redirect(location+'?error=1')
 const patch:{status:string;approved_by?:string;approved_at?:string} = {status}
 if (status==='approved') {patch.approved_by=user.id;patch.approved_at=new Date().toISOString()}
 const result=await confirmFinanceWrite(id,signal=>supabase.from('admin_financial_documents')
  .update(patch).eq('id',id).eq('status',current).select('id,status').retry(false).abortSignal(signal),status)
 if(result==='rejected')redirect(location+'?error=1')
 if(result!=='saved')redirect(location+'?draftUnconfirmed=1')
 revalidatePath(officeFinancePath)
 revalidatePath(adminFinancePath)
 redirect(location)
}

async function uploadFinancialAttachment(formData:FormData) {
 'use server'
 const {supabase,location}=await requireAdministration(formData)
 const documentId=String(formData.get('document_id')??'')
 const file=formData.get('file')
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(documentId) || !(file instanceof File)) redirect(location+'?error=1')
 const target=await withRequestDeadline(6000,signal=>supabase.from('admin_financial_documents')
  .select('id,status').eq('id',documentId).retry(false).abortSignal(signal).maybeSingle()).catch(()=>null)
 if(target?.error!==null||target.data?.id!==documentId||!['draft','review'].includes(target.data.status))
  redirect(location+'?error=1')
 let validation
 try {validation=await validateUploadSecurity(file)} catch {redirect(location+'?error=1')}
 if(!['application/pdf','image/jpeg','image/png','image/webp'].includes(validation.mime)) redirect(location+'?error=1')
 const session=await withRequestDeadline(3500,()=>supabase.auth.getUser()).catch(()=>null)
 const user=session?.data?.user
 if(session?.error!==null||!user)redirect(location+'?error=1')
 let payload
 try {payload=await financialAttachmentPayload(file)}
 catch {redirect(location+'?error=1')}
 if(payload.bytes.byteLength!==validation.size)redirect(location+'?error=1')
 // Check before uploading, then rely on the unique database index for
 // concurrent requests. Historical objects with unknown hashes remain
 // visible without claiming that their integrity has been established.
 const metadata=supabase as unknown as SupabaseClient
 const preflight=await inspectFinancialAttachmentDuplicate(metadata as unknown as FinancialAttachmentDb,documentId,payload.sha256)
 if(preflight==='unconfirmed')redirect(location+'?attachmentUnconfirmed=1')
 if(preflight==='duplicate')redirect(location+'?duplicate=1')
 const path=user.id+'/'+randomUUID()+'.'+validation.extension
 const storage=supabase.storage.from('admin-financial-attachments')
 // The storage SDK does not expose cancellation for this upload. A stalled or
 // lost reply must not publish the link, delete the object or replay the upload.
 const uploaded=await withRequestDeadline(20_000,()=>storage.upload(path,payload.bytes,{contentType:validation.mime,upsert:false})).catch(()=>null)
 if(uploaded?.error===undefined)redirect(location+'?attachmentUnconfirmed=1')
 if(uploaded.error!==null)redirect(location+'?error=1')
 const attachment={
  document_id:documentId,storage_path:path,original_name:safeUploadName(file.name),
  mime_type:validation.mime,size_bytes:validation.size,uploaded_by:user.id,
  sha256:payload.sha256,
 }
 const outcome=await confirmFinancialAttachment(metadata as unknown as FinancialAttachmentDb,attachment,
  ()=>metadata.from('admin_financial_attachments').insert(attachment))
 if(outcome==='duplicate'){
  try{await withRequestDeadline(3500,()=>storage.remove([path]))}catch{/* Earlier file remains intact. */}
  redirect(location+'?duplicate=1')
 }
 if(outcome==='unconfirmed')redirect(location+'?attachmentUnconfirmed=1')
 revalidatePath(officeFinancePath)
 revalidatePath(adminFinancePath)
 redirect(location)
}

export const dynamic = 'force-dynamic'
export default async function FinancePage({searchParams,adminTool=false}:{searchParams:Promise<{error?:string;conflict?:string;duplicate?:string;attachmentUnconfirmed?:string;contactUnconfirmed?:string;reminderUnconfirmed?:string;draftUnconfirmed?:string;paymentUnconfirmed?:string}>;adminTool?:boolean}) {
 const access=await financeAccess(adminTool)
 const workspaceField=adminTool?<input type="hidden" name={financeWorkspaceField} value="admin"/>:null
 const locale = await requestUiLocale()
 if(!access)return <AdministrationUnavailable locale={locale}/>
 const {supabase,isAdmin}=access
 const t = copy[locale]
 const params = await searchParams
 // These independent finance reads use a budget of three simultaneous requests.
 // Avoid both serial skeleton delays and a burst of eight concurrent requests
 // that can exhaust the shared Main Cloudflare Worker under QA load.
 // Always derive the COMPLETE ledger totals from the authoritative RPC.
 // When the ledger contains no documents, payment, reminder, line, attachment
 // and document listings must also be empty: avoid five RLS/PostgREST reads.
 // Counterparty and event lookups remain live so new drafts work normally.
 const ledgerSummary=await withRequestDeadline(7500,signal=>(supabase as unknown as SupabaseClient)
  .rpc('upt_administration_finance_summary').abortSignal(signal)).catch(()=>null)
 const ledger=ledgerSummary?.error===null?readFinanceLedgerSummary(ledgerSummary.data):null
 if(!ledger)return <main className="mx-auto max-w-5xl space-y-3 p-4 pb-28 md:p-8">
  <h1 className="text-3xl font-black">{t.title}</h1>
  <div data-finance-ledger-unavailable data-no-translate className="space-y-2 rounded-lg border p-3">
   <p role="alert">{balanceStatus[locale][0]}</p><a className="underline" href="">{balanceStatus[locale][1]}</a>
  </div>
 </main>
 const noFinancialDocuments=ledger.documents==='0'
 const recentDocumentLimit=100
 const expectedRecentDocuments=Math.min(recentDocumentLimit,Number(ledger.documents))
 // The lists used by forms are complete or unavailable, never a partial
 // choice that can look like an intentional blank. Keep them within the
 // same concurrent read budget as the other lazy query builders.
 const deferred=<T,>(read:()=>Promise<T>):PromiseLike<T>=>({then:(resolve,reject)=>read().then(resolve,reject)})
 const listWithinDeadline=<T,>(read:(from:number,to:number)=>CancellableQuery<{data:T[]|null;error:unknown;count:number|null}>,id:(row:T)=>unknown)=>
  withRequestDeadline(7500,signal=>readCompleteRowPages(async(from,to)=>{
   const response=await requestQueryOnce(read(from,to),signal)
   if(response.error!==null)throw Error('finance_register_pages_unavailable')
   return response
  },id,'finance_register_pages_unavailable',signal)).catch(()=>null)
 const [recentDocuments,counterparties,financeEvents,originalInvoices]=await boundedQueries([
  noFinancialDocuments?Promise.resolve({data:[],error:null}):deferred(()=>withRequestDeadline(7500,signal=>
   requestQueryOnce(supabase.from('admin_financial_documents')
    .select('id,kind,document_number,net_amount,tax_amount,gross_amount,currency,status,created_at,original_invoice_id,due_date,issue_date,counterparty_id,notes,buyer_reference,order_reference,delivery_date,delivery_country')
    .order('created_at',{ascending:false}).order('id',{ascending:false}).limit(recentDocumentLimit),signal)).catch(()=>({data:null,error:true}))),
  deferred(()=>listWithinDeadline((from,to)=>(supabase as unknown as SupabaseClient).from('admin_counterparties')
   .select('id,name,kind,email,vat_number,enterprise_number,street_address,postal_code,city,country_code,iban,bic,payment_terms_days,peppol_endpoint',{count:'exact'})
   .order('name').order('id').range(from,to),party=>party?.id)),
  deferred(()=>listWithinDeadline((from,to)=>supabase.from('events').select('id,name',{count:'exact'})
   .order('start_at',{ascending:false}).order('id').range(from,to),event=>event?.id)),
  // The recent documents panel is not the list of eligible credit-note sources.
  noFinancialDocuments?Promise.resolve([]):deferred(()=>listWithinDeadline((from,to)=>
   supabase.from('admin_financial_documents').select('id,kind,status,document_number,gross_amount,currency',{count:'exact'})
    .in('kind',creditNoteSourceKinds).in('status',creditNoteSourceStatuses).eq('currency',creditNoteDraftCurrency).order('created_at',{ascending:false}).order('id').range(from,to),
   creditNoteSourceOptionId)),
 ],3)
 const documents=recentDocuments.error===null&&Array.isArray(recentDocuments.data)&&recentDocuments.data.length===expectedRecentDocuments&&recentDocuments.data.every(doc=>
  doc&&typeof doc.id==='string'&&doc.id.trim()&&typeof doc.kind==='string'&&typeof doc.status==='string'&&
  typeof doc.currency==='string'&&/^[A-Z]{3}$/.test(doc.currency))&&
  new Set(recentDocuments.data.map(doc=>doc.id)).size===recentDocuments.data.length?recentDocuments.data:null
 const db=supabase as unknown as SupabaseClient
 const documentScope=(documents??[]).map(doc=>doc.id)
 const documentIds=new Set(documentScope)
 // Only query related records for the displayed documents. An organization-wide
 // cap can silently hide one invoice's existing details behind unrelated rows.
 const readRelated=<T extends {id:string;document_id:string}>(table:string,columns:string,valid:(row:T)=>boolean=()=>true)=>deferred(async()=>{
  if(documents===null)return null
  if(!documentScope.length)return []
  return listWithinDeadline<T>((from,to)=>db.from(table).select(columns,{count:'exact'})
   .in('document_id',documentScope).order('created_at',{ascending:false}).order('id').range(from,to).overrideTypes<T[],{merge:false}>(),
   row=>row&&documentIds.has(row.document_id)&&valid(row)?row.id:null)
 })
 type Payment={id:string;document_id:string;amount:number|string;paid_on:string;bank_reference:string|null}
 type Reminder={id:string;document_id:string;reminder_number:number;status:string;recipient_email:string;subject:string;body:string;created_at:string;revision:number}
 type Attachment={id:string;document_id:string;storage_path:string;original_name:string;sha256:string|null}
 const [payments,reminders,attachments]=await boundedQueries([
  readRelated<Payment>('admin_financial_payments','id,document_id,amount,paid_on,bank_reference',confirmedFinancePaymentHistory),
  readRelated<Reminder>('admin_payment_reminders','id,document_id,reminder_number,status,recipient_email,subject,body,created_at,revision',confirmedFinanceReminderHistory),
  readRelated<Attachment>('admin_financial_attachments','id,document_id,storage_path,original_name,sha256',
   row=>typeof row.storage_path==='string'&&row.storage_path.length>0&&row.storage_path.length<=128&&typeof row.original_name==='string'),
 ],3)
 // A failed batch must not expose download links for the paths in that batch.
 // Small batches keep the URL bounded as the number of attachments grows.
 const storedPaths=[...new Set((attachments??[]).map(row=>row.storage_path))]
 const attachmentVerdicts=new Map<string,string>()
 // Leave a bounded number of Worker subrequests for the rest of the page.
 const scanPaths=storedPaths.slice(0,420)
 const unavailableScans=new Set(storedPaths)
 const scanBatches=Array.from({length:Math.ceil(scanPaths.length/35)},(_,index)=>scanPaths.slice(index*35,index*35+35))
 if(scanBatches.length)await withRequestDeadline(7500,signal=>boundedQueries(scanBatches.map(paths=>deferred(async()=>{
  if(signal.aborted)return
  try{
   const {data,error}=await requestQueryOnce(db.from('upload_security_scans').select('storage_path,status')
    .eq('bucket_id','admin-financial-attachments').in('storage_path',paths).limit(paths.length),signal)
   if(signal.aborted||error||!Array.isArray(data))return
   const confirmed=new Map<string,string>()
   for(const row of data){
    if(!row||!paths.includes(row.storage_path)||confirmed.has(row.storage_path)||
       !['pending','scanning','clean','suspicious','infected','scan_failed'].includes(row.status))return
    confirmed.set(row.storage_path,row.status)
   }
   for(const path of paths)unavailableScans.delete(path)
   for(const [path,status] of confirmed)attachmentVerdicts.set(path,status)
  }catch{/* An unconfirmed scan never enables the linked download. */}
 })),3)).catch(()=>null)
 const attachmentScanLabel=(path:string)=>{
  if(unavailableScans.has(path))return uploadLabels[locale].scanUnavailable
  const verdict=attachmentVerdicts.get(path)
  if(verdict==='clean')return null
  if(verdict==='infected'||verdict==='suspicious')return uploadLabels[locale].scanBlocked
  if(verdict==='scan_failed')return uploadLabels[locale].scanFailed
  return uploadLabels[locale].scanPending
 }
 const originalLabels=new Map((originalInvoices??[]).map(invoice=>[invoice.id,invoice.document_number]))
 const originalCopy={
  nl:['Oorspronkelijke facturen konden niet volledig worden geladen.','Facturen opnieuw laden','Er zijn geen geschikte EUR-facturen voor een creditnota.'],
  fr:['Impossible de charger toutes les factures d’origine.','Recharger les factures','Aucune facture en EUR admissible pour un avoir.'],
  en:['Original invoices could not all be loaded.','Reload invoices','There are no eligible EUR invoices for a credit note.'],
  de:['Ursprüngliche Rechnungen konnten nicht vollständig geladen werden.','Rechnungen neu laden','Keine geeigneten EUR-Rechnungen für eine Gutschrift.'],
 }[locale]
 const documentBalances=noFinancialDocuments?{data:[],error:null}:documents===null?null:await withRequestDeadline(7500,signal=>
  requestQueryOnce((supabase as unknown as SupabaseClient).rpc('upt_administration_document_balances',{p_ids:(documents??[]).map(d=>d.id)}),signal)
 ).catch(()=>null)
 const balances=documents!==null&&documentBalances?.error===null?parseDocumentBalanceEvidence(documentScope,documentBalances.data):null
 // Only request invoice lines for the exact document set rendered here. An
 // organization-wide cap could otherwise hide recent invoices behind old lines.
 const lines=balances&&documentScope.length?await listWithinDeadline((from,to)=>supabase.from('admin_financial_lines')
   .select('id,document_id,description,quantity,unit_price,vat_rate,unit_code,vat_category,vat_exemption_reason,created_at',{count:'exact'})
   .in('document_id',documentScope).order('id').range(from,to),row=>row?.id):[]
 const numericLineValue=(value:unknown)=>typeof value==='number'?Number.isFinite(value):
  typeof value==='string'&&/^-?\d+(?:\.\d+)?$/.test(value)&&Number.isFinite(Number(value))
 const lineList=lines?.every(line=>documentIds.has(line.document_id)&&typeof line.description==='string'&&line.description.trim()&&
  postgresJsonTimestamp(line.created_at)!==null&&[line.quantity,line.unit_price,line.vat_rate].every(numericLineValue)&&
  Number(line.vat_rate)>=0&&Number(line.vat_rate)<=100)?
  lines.sort((a,b)=>(comparePostgresJsonTimestamps(a.created_at,b.created_at)??0)||a.id.localeCompare(b.id)):null
 const lineCopy={
  nl:['Factuurregels konden niet volledig worden geladen.','Factuurregels opnieuw laden'],
  fr:['Impossible de charger toutes les lignes de facture.','Recharger les lignes de facture'],
  en:['Invoice lines could not all be loaded.','Reload invoice lines'],
  de:['Nicht alle Rechnungspositionen konnten geladen werden.','Rechnungspositionen erneut laden'],
 }[locale]
 const relatedCopy={
  nl:['Betalingen konden niet volledig worden geladen.','Herinneringen konden niet volledig worden geladen.','Bijlagen konden niet volledig worden geladen.','Opnieuw laden'],
  fr:['Impossible de charger tous les paiements.','Impossible de charger tous les rappels.','Impossible de charger toutes les pièces jointes.','Recharger'],
  en:['Payments could not all be loaded.','Reminders could not all be loaded.','Attachments could not all be loaded.','Reload'],
  de:['Zahlungen konnten nicht vollständig geladen werden.','Erinnerungen konnten nicht vollständig geladen werden.','Anhänge konnten nicht vollständig geladen werden.','Neu laden'],
 }[locale]
 const relatedWarning=(kind:'payments'|'reminders'|'attachments',index:0|1|2)=>
  <div data-finance-related-unavailable={kind}><p role="alert">{relatedCopy[index]}</p><a className="underline" href="">{relatedCopy[3]}</a></div>
 const balance=(id:string)=>balances!.get(id)!
 const retryQuery=new URLSearchParams()
 for(const key of ['error','conflict','duplicate','attachmentUnconfirmed','contactUnconfirmed','reminderUnconfirmed','draftUnconfirmed','paymentUnconfirmed'] as const)if(params[key]==='1')retryQuery.set(key,'1')
 const retryHref=financeWorkspacePath(adminTool)+(retryQuery.size?'?'+retryQuery.toString():'')
 const catalogueCopy={
  nl:['Evenementen of relaties konden niet volledig worden geladen. Laad de keuzelijsten opnieuw vóór je opslaat.','Keuzelijsten opnieuw laden','Huidige relatie niet beschikbaar'],
  fr:['Impossible de charger tous les événements ou contacts. Rechargez les listes avant d’enregistrer.','Recharger les listes','Contact actuel indisponible'],
  en:['Events or counterparties could not all be loaded. Reload the lists before saving.','Reload selection lists','Current counterparty unavailable'],
  de:['Veranstaltungen oder Geschäftspartner konnten nicht vollständig geladen werden. Lade die Listen vor dem Speichern neu.','Auswahllisten neu laden','Aktueller Geschäftspartner nicht verfügbar'],
 }[locale]
 const catalogueReady=counterparties!==null&&financeEvents!==null
 const selectableParties=counterparties??[]
 const eligibleParties=(kind:string)=>selectableParties.filter(p=>kind==='sales_invoice'?['customer','both'].includes(p.kind):kind==='purchase_invoice'?['supplier','both'].includes(p.kind):true)
 const exactMoney=(cents:string)=>{const value=BigInt(cents);return new Intl.NumberFormat(locale).format(value/BigInt(100))+(locale==='en'?'.':',')+String(value%BigInt(100)).padStart(2,'0')+' EUR'}
 const creditedFor=(id:string)=>Number(balance(id).credited_cents)/100
 const outstandingFor=(id:string)=>Number(balance(id).outstanding_cents)/100
 const money = (amount:number) => new Intl.NumberFormat(locale==='nl'?'nl-BE':locale==='fr'?'fr-BE':locale==='de'?'de-BE':'en-BE',{style:'currency',currency:'EUR'}).format(amount)
 const paymentTotalFor=(id:string)=>Number(balance(id).paid_cents)/100
 const registerSettlement=(doc:{id:string;status:string;gross_amount:unknown})=>{
  if(doc.status!=='approved'&&doc.status!=='issued')return null
  const evidence=balance(doc.id)
  try{
   const grossCents=financialAmountCents(doc.gross_amount)
   const result=reconcileFinanceInvoice(grossCents,Number(evidence.paid_cents),Number(evidence.credited_cents),doc.status)
   return String(result.outstandingCents)===evidence.outstanding_cents?{grossCents,...result}:null
  }catch{return null}
 }
 const overpaymentCopy={
  nl:'Geregistreerde betalingen en creditnota’s zijn samen hoger dan het factuurbedrag. Controleer ze voordat je de factuur als betaald markeert.',
  fr:'Les paiements et les avoirs enregistrés dépassent le total de la facture. Vérifiez-les avant de marquer la facture comme payée.',
  en:'Recorded payments and credit notes exceed the invoice total. Review them before marking the invoice as paid.',
  de:'Erfasste Zahlungen und Gutschriften überschreiten den Rechnungsbetrag. Prüfe sie, bevor du die Rechnung als bezahlt markierst.',
 }[locale]
 const paidTotal=ledger.paid_cents
 const unpaidTotal=ledger.outstanding_cents
 const overdueTotal=ledger.overdue_cents
 const agingCounts={overdue_1_30:ledger.overdue_1_30,overdue_31_60:ledger.overdue_31_60,overdue_61_plus:ledger.overdue_61_plus}
 const draftCount=ledger.drafts
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Brussels',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())
 return <main className="mx-auto max-w-5xl space-y-6 p-4 pb-28 md:p-8">
  <Link prefetch={false} className="text-violet-400" href={adminTool?"/admin":"/portals/administration"}>← {adminTool?"Admin":t.back}</Link>
  <header><h1 className="text-3xl font-black">{t.title}</h1><p className="mt-2 text-muted-foreground">{t.intro}</p></header>
  {!catalogueReady&&<div data-finance-catalogue-unavailable className="space-y-2 rounded-lg border p-3">
   <p role="alert">{catalogueCopy[0]}</p><a className="underline" href={retryHref}>{catalogueCopy[1]}</a>
  </div>}
  <section className="rounded-2xl border bg-card p-5"><h2 className="mb-3 font-bold">{t.totals}</h2><div className="grid gap-3 sm:grid-cols-4">{[[t.count,String(ledger.documents)],[t.draft,String(draftCount)],[t.outstanding,exactMoney(unpaidTotal)],[t.paid,exactMoney(paidTotal)]].map(([label,value])=><div key={label} className="rounded-lg border p-3"><p className="text-sm text-muted-foreground">{label}</p><strong>{value}</strong></div>)}</div></section>
  <section className="rounded-2xl border bg-card p-5 space-y-3">
   <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-bold">{({nl:'Vervallen facturen',fr:'Factures échues',en:'Overdue invoices',de:'Überfällige Rechnungen'} as const)[locale]}</h2><FinanceCsvDownload locale={locale} className="rounded-lg border border-violet-500 px-3 py-2 text-sm font-semibold text-violet-400">{({nl:'Financieel CSV-overzicht exporteren',fr:'Exporter le rapport financier CSV',en:'Export finance CSV report',de:'Finanzbericht als CSV exportieren'} as const)[locale]}</FinanceCsvDownload></div>
   <p className="text-sm">{({nl:'Totaal vervallen',fr:'Total échu',en:'Total overdue',de:'Gesamt überfällig'} as const)[locale]}: <strong>{exactMoney(overdueTotal)}</strong></p>
   <div className="grid grid-cols-3 gap-2 text-xs">{([['1–30',agingCounts.overdue_1_30],['31–60',agingCounts.overdue_31_60],['61+',agingCounts.overdue_61_plus]] as const).map(([label,count])=><div key={label} className="rounded-lg border p-3"><p>{label} {({nl:'dagen',fr:'jours',en:'days',de:'Tage'} as const)[locale]}</p><strong>{count}</strong></div>)}</div>
   <p className="text-xs text-muted-foreground">{({nl:'De totalen omvatten alle facturen, betalingen en goedgekeurde creditnota’s. Hieronder staan de recentste 100 documenten.',fr:'Les totaux incluent toutes les factures, tous les paiements et les avoirs approuvés. Les 100 derniers documents sont affichés ci-dessous.',en:'Totals include all invoices, payments and approved credit notes. The latest 100 documents are shown below.',de:'Summen enthalten alle Rechnungen, Zahlungen und genehmigten Gutschriften. Unten stehen die letzten 100 Dokumente.'} as const)[locale]}</p>
  </section>
  <section className="rounded-2xl border bg-card p-5 space-y-3">
   <h2 className="text-lg font-bold">{({nl:'Klanten en leveranciers',fr:'Clients et fournisseurs',en:'Customers and suppliers',de:'Kunden und Lieferanten'} as const)[locale]}</h2>
   <form action={createCounterparty} className="grid gap-2 sm:grid-cols-2">{workspaceField}
    <input name="name" required maxLength={200} aria-label={({nl:'Naam',fr:'Nom',en:'Name',de:'Name'} as const)[locale]} placeholder={({nl:'Naam',fr:'Nom',en:'Name',de:'Name'} as const)[locale]} className="rounded border bg-background p-2"/>
    <select name="kind" required aria-label={({nl:'Type relatie',fr:'Type de relation',en:'Relationship type',de:'Beziehungstyp'} as const)[locale]} className="rounded border bg-background p-2"><option value="customer">{({nl:'Klant',fr:'Client',en:'Customer',de:'Kunde'} as const)[locale]}</option><option value="supplier">{({nl:'Leverancier',fr:'Fournisseur',en:'Supplier',de:'Lieferant'} as const)[locale]}</option><option value="both">{({nl:'Beide',fr:'Les deux',en:'Both',de:'Beides'} as const)[locale]}</option></select>
    <input name="email" type="email" maxLength={320} aria-label={({nl:'E-mailadres',fr:'Adresse e-mail',en:'Email address',de:'E-Mail-Adresse'} as const)[locale]} className="rounded border bg-background p-2"/>
    <input name="vat_number" maxLength={32} aria-label={({nl:'Btw-nummer',fr:'Numéro TVA',en:'VAT number',de:'USt-IdNr.'} as const)[locale]} placeholder={({nl:'Btw-nummer',fr:'Numéro TVA',en:'VAT number',de:'USt-IdNr.'} as const)[locale]} className="rounded border bg-background p-2"/>
    <input name="enterprise_number" maxLength={32} aria-label={({nl:'Ondernemingsnummer',fr:'Numéro d’entreprise',en:'Enterprise number',de:'Unternehmensnummer'} as const)[locale]} placeholder={({nl:'Ondernemingsnummer',fr:'Numéro d’entreprise',en:'Enterprise number',de:'Unternehmensnummer'} as const)[locale]} className="rounded border bg-background p-2"/>

    <BillingAddressFields locale={locale}/>
    <label>IBAN<input name="iban" maxLength={42} className="block w-full rounded border bg-background p-2"/></label>
    <label>{peppolFieldLabels.peppol_endpoint[localeIndex[locale]]}<input name="peppol_endpoint" maxLength={200} className="block w-full rounded border bg-background p-2"/></label>
    <label>BIC<input name="bic" maxLength={11} className="block w-full rounded border bg-background p-2"/></label>
    <label>{({nl:'Betaaltermijn (dagen)',fr:'Délai de paiement (jours)',en:'Payment terms (days)',de:'Zahlungsfrist (Tage)'} as const)[locale]}<input type="number" min={0} max={365} name="payment_terms_days" className="block w-full rounded border bg-background p-2"/></label>
    <button type="submit" className="rounded bg-violet-600 px-3 py-2 font-semibold text-white">{({nl:'Relatie toevoegen',fr:'Ajouter un contact',en:'Add counterparty',de:'Geschäftspartner hinzufügen'} as const)[locale]}</button>
   </form>
   <div className="space-y-3 text-sm">{selectableParties.slice(0,500).map(party=><details key={party.id} className="rounded-lg border p-3"><summary className="cursor-pointer font-semibold">{party.name} · {party.kind} {party.email?'· '+party.email:''}</summary><form action={updateCounterparty} className="mt-3 grid gap-2 sm:grid-cols-2">{workspaceField}
    <input type="hidden" name="counterparty_id" value={party.id}/>
    <label>{({nl:'Naam',fr:'Nom',en:'Name',de:'Name'} as const)[locale]}<input name="name" defaultValue={party.name} required maxLength={200} className="block w-full rounded border bg-background p-2"/></label>
    <label>{({nl:'Type relatie',fr:'Type de relation',en:'Relationship type',de:'Beziehungstyp'} as const)[locale]}<select name="kind" defaultValue={party.kind} className="block w-full rounded border bg-background p-2"><option value="customer">{({nl:'Klant',fr:'Client',en:'Customer',de:'Kunde'} as const)[locale]}</option><option value="supplier">{({nl:'Leverancier',fr:'Fournisseur',en:'Supplier',de:'Lieferant'} as const)[locale]}</option><option value="both">{({nl:'Beide',fr:'Les deux',en:'Both',de:'Beides'} as const)[locale]}</option></select></label>
    <label>{({nl:'E-mailadres',fr:'Adresse e-mail',en:'Email address',de:'E-Mail-Adresse'} as const)[locale]}<input name="email" type="email" defaultValue={party.email??''} maxLength={320} className="block w-full rounded border bg-background p-2"/></label>
    <label>{({nl:'Btw-nummer',fr:'Numéro TVA',en:'VAT number',de:'USt-IdNr.'} as const)[locale]}<input name="vat_number" defaultValue={party.vat_number??''} maxLength={32} className="block w-full rounded border bg-background p-2"/></label>
    <label>{({nl:'Ondernemingsnummer',fr:'Numéro d’entreprise',en:'Enterprise number',de:'Unternehmensnummer'} as const)[locale]}<input name="enterprise_number" defaultValue={party.enterprise_number??''} maxLength={32} className="block w-full rounded border bg-background p-2"/></label>

    <BillingAddressFields locale={locale} defaults={{street_address:party.street_address,postal_code:party.postal_code,city:party.city,country_code:party.country_code}}/>
    <label>IBAN<input name="iban" maxLength={42} defaultValue={party.iban??''} className="block w-full rounded border bg-background p-2"/></label>
    <label>{peppolFieldLabels.peppol_endpoint[localeIndex[locale]]}<input name="peppol_endpoint" defaultValue={party.peppol_endpoint??''} maxLength={200} className="block w-full rounded border bg-background p-2"/></label>
    <label>BIC<input name="bic" maxLength={11} defaultValue={party.bic??''} className="block w-full rounded border bg-background p-2"/></label>
    <label>{({nl:'Betaaltermijn (dagen)',fr:'Délai de paiement (jours)',en:'Payment terms (days)',de:'Zahlungsfrist (Tage)'} as const)[locale]}<input type="number" min={0} max={365} name="payment_terms_days" defaultValue={party.payment_terms_days??''} className="block w-full rounded border bg-background p-2"/></label>
    <button type="submit" className="rounded border border-violet-500 px-3 py-2 text-violet-400">{({nl:'Wijzigingen opslaan',fr:'Enregistrer les modifications',en:'Save changes',de:'Änderungen speichern'} as const)[locale]}</button>
   </form></details>)}</div>
  </section>
  <section className="rounded-2xl border bg-card p-5">
   <h2 className="mb-4 text-lg font-bold">{t.new}</h2>
   <FinanceDraftCreateForm createAction={createDraft} locale={locale} canSave={catalogueReady} saveLabel={t.save} errorLabel={t.error}>{workspaceField}
    <label className="space-y-1 text-sm">{({nl:'Evenement',fr:'Événement',en:'Event',de:'Veranstaltung'} as const)[locale]}<select name="event_id" disabled={financeEvents===null} className="block w-full rounded-lg border bg-background p-3"><option value="">—</option>{(financeEvents??[]).map(event=><option key={event.id} value={event.id}>{event.name}</option>)}</select></label>
    <label className="space-y-1 text-sm">{t.kind}<select name="kind" required className="block w-full rounded-lg border bg-background p-3">{kindValues.map((kind,index)=><option key={kind} value={kind} disabled={kind==='credit_note'&&!originalInvoices?.length}>{documentKinds[locale][index]}</option>)}</select></label>
    <label className="space-y-1 text-sm sm:col-span-2">{({nl:'Klant of leverancier',fr:'Client ou fournisseur',en:'Customer or supplier',de:'Kunde oder Lieferant'} as const)[locale]}<select name="counterparty_id" disabled={counterparties===null} className="block w-full rounded-lg border bg-background p-3"><option value="">—</option>{(counterparties??[]).map(party=><option key={party.id} value={party.id}>{party.name} · {party.kind}</option>)}</select></label>
    <label className="space-y-1 text-sm sm:col-span-2">{({nl:'Oorspronkelijke factuur (verplicht bij creditnota)',fr:'Facture d’origine (obligatoire pour un avoir)',en:'Original invoice (required for credit note)',de:'Ursprüngliche Rechnung (bei Gutschrift erforderlich)'} as const)[locale]}<select name="original_invoice_id" disabled={!originalInvoices?.length} className="block w-full rounded-lg border bg-background p-3"><option value="">—</option>{(originalInvoices??[]).map(invoice=><option key={invoice.id} value={invoice.id}>{invoice.document_number||invoice.id} · {new Intl.NumberFormat(locale,{style:"currency",currency:invoice.currency}).format(Number(invoice.gross_amount))}</option>)}</select></label>
    {originalInvoices===null?<div className="sm:col-span-2 text-sm" data-original-invoices-unavailable><p role="alert">{originalCopy[0]}</p><a className="underline" href="">{originalCopy[1]}</a></div>:
     originalInvoices.length===0&&<p className="sm:col-span-2 text-sm text-muted-foreground" data-original-invoices-empty>{originalCopy[2]}</p>}
    <label className="space-y-1 text-sm">{t.number}<input name="document_number" maxLength={100} className="block w-full rounded-lg border bg-background p-3"/></label>
    <label className="space-y-1 text-sm">{({nl:'Factuurdatum',fr:'Date de facture',en:'Issue date',de:'Rechnungsdatum'} as const)[locale]}<input type="date" name="issue_date" className="block w-full rounded-lg border bg-background p-3"/></label>
    <label className="space-y-1 text-sm">{({nl:'Vervaldatum',fr:'Date d’échéance',en:'Due date',de:'Fälligkeitsdatum'} as const)[locale]}<input type="date" name="due_date" className="block w-full rounded-lg border bg-background p-3"/></label>
    <label className="space-y-1 text-sm">{t.net}<input name="net_amount" type="number" min="0" max="999999999" step="0.01" required className="block w-full rounded-lg border bg-background p-3"/></label>
    <label className="space-y-1 text-sm">{t.tax}<input name="tax_amount" type="number" min="0" max="999999999" step="0.01" required className="block w-full rounded-lg border bg-background p-3"/></label>
    <label className="space-y-1 text-sm sm:col-span-2">{t.notes}<textarea name="notes" maxLength={2000} className="block w-full rounded-lg border bg-background p-3"/></label>
   </FinanceDraftCreateForm>
   {params.error==='1' && <p role="alert" className="mt-3 text-sm text-red-400">{t.error}</p>}
   {params.contactUnconfirmed==='1' && <p role="alert" className="mt-3 text-sm text-amber-500">{financeContactUnconfirmed[locale]}</p>}
   {params.reminderUnconfirmed==='1' && <p role="alert" className="mt-3 text-sm text-amber-500">{reminderUnconfirmed[locale]}</p>}
   {params.paymentUnconfirmed==='1' && <p role="alert" className="mt-3 text-sm text-amber-500">{financePaymentUnconfirmed[locale]}</p>}
   {params.draftUnconfirmed==='1' && <p role="alert" className="mt-3 text-sm text-amber-500">{financeDraftUnconfirmed[locale]}</p>}
   {params.attachmentUnconfirmed==='1' && <p role="alert" className="mt-3 text-sm text-amber-500">{uploadLabels[locale].unconfirmed}</p>}
   {params.duplicate==='1' && <p role="status" className="mt-3 text-sm text-amber-500">{uploadLabels[locale].duplicate}</p>}
   {params.conflict==='1' && <p role="alert" className="mt-3 text-sm text-red-400">{({nl:'Dit concept is intussen gewijzigd. Controleer de nieuwste inhoud voordat je opnieuw opslaat of goedkeurt.',fr:'Ce brouillon a été modifié entre-temps. Vérifiez son contenu actuel avant de l’enregistrer ou de l’approuver.',en:'This draft has changed. Review the latest content before saving or approving it again.',de:'Dieser Entwurf wurde inzwischen geändert. Prüfe den aktuellen Inhalt, bevor du ihn erneut speicherst oder genehmigst.'} as const)[locale]}</p>}
  </section>
  {balances&&<LocalDocumentOcrPreview locale={locale} invoices={(documents??[]).filter(d=>["purchase_invoice","sales_invoice"].includes(d.kind)&&d.status!=="void").map(d=>({id:d.id,reference:d.document_number}))}/>}
  {balances&&lineList!==null&&<InvoiceLineCsvImport locale={locale} drafts={(documents??[]).filter(d=>d.status==='draft'&&d.currency==='EUR'&&['sales_invoice','purchase_invoice'].includes(d.kind)).map(d=>({id:d.id,label:(d.document_number||d.id.slice(0,8))+' · '+translatedLabel(kindLabels[locale],d.kind)}))}/>}
  <section id="finance-document-list" className="scroll-mt-24 rounded-2xl border bg-card p-5">
   {balances&&lineList===null&&<div data-finance-lines-unavailable className="space-y-2 rounded-lg border p-3">
    <p role="alert">{lineCopy[0]}</p><a className="underline" href="">{lineCopy[1]}</a>
   </div>}
   {balances&&scanPaths.some(path=>unavailableScans.has(path))&&<div data-finance-scan-status-unavailable className="space-y-2 rounded-lg border p-3">
    <p role="status">{uploadLabels[locale].scanUnavailable}</p>
    <a className="underline" href={retryHref}>{({nl:'Scanstatus opnieuw controleren',fr:'Vérifier à nouveau le statut du scan',en:'Check scan status again',de:'Scanstatus erneut prüfen'} as const)[locale]}</a>
   </div>}
   {!balances?<div data-finance-document-balance-unavailable className="space-y-2">
    <p role="alert">{balanceStatus[locale][0]}</p>
    <a className="inline-block rounded-lg border px-3 py-2" href={retryHref}>{balanceStatus[locale][1]}</a>
   </div>:!documents?.length ? <p className="text-muted-foreground">{t.empty}</p> :
    <div className="space-y-3">{documents.map(d=>{
     const settlement=registerSettlement(d)
     const canMarkPaid=settlement!==null&&settlement.grossCents>0&&settlement.outstandingCents===0&&settlement.overpaymentCents===0
     const invoiceDraft=d.status==='draft'&&['sales_invoice','purchase_invoice'].includes(d.kind)
     const creditDraft=d.status==='draft'&&d.kind==='credit_note'
     const amount=Number(d.gross_amount)
     const missingReviewFields=invoiceDraft||creditDraft?[
      invoiceDraft&&!d.counterparty_id&&({nl:'Klant of leverancier',fr:'Client ou fournisseur',en:'Customer or supplier',de:'Kunde oder Lieferant'} as const)[locale],
      !d.document_number?.trim()&&(creditDraft?t.number:({nl:'Factuurnummer',fr:'Numéro de facture',en:'Invoice number',de:'Rechnungsnummer'} as const)[locale]),
      invoiceDraft&&!d.issue_date&&({nl:'Factuurdatum',fr:'Date de facture',en:'Issue date',de:'Rechnungsdatum'} as const)[locale],
      invoiceDraft&&!d.due_date&&({nl:'Vervaldatum',fr:'Date d’échéance',en:'Due date',de:'Fälligkeitsdatum'} as const)[locale],
      creditDraft&&!d.original_invoice_id&&({nl:'Oorspronkelijke factuur',fr:'Facture d’origine',en:'Original invoice',de:'Ursprüngliche Rechnung'} as const)[locale],
      (!Number.isFinite(amount)||amount<=0)&&(creditDraft?
       ({nl:'Positief creditnotabedrag',fr:'Montant de l’avoir positif',en:'Positive credit note amount',de:'Positiver Gutschriftsbetrag'} as const)[locale]:
       ({nl:'Positief factuurbedrag',fr:'Montant de facture positif',en:'Positive invoice amount',de:'Positiver Rechnungsbetrag'} as const)[locale]),
     ].filter(Boolean):[]
     const reviewReadsReady=!invoiceDraft||lineList!==null
     const canReview=reviewReadsReady&&missingReviewFields.length===0
     return <article key={d.id} id={"finance-document-"+d.id} className="flex scroll-mt-24 flex-wrap items-center justify-between gap-2 border-b pb-3">
     <div><p className="font-semibold">{d.document_number || translatedLabel(kindLabels[locale],d.kind)}</p><p className="text-xs text-muted-foreground">{translatedLabel(kindLabels[locale],d.kind)} · {translatedLabel(statusLabels[locale],d.status)}{d.original_invoice_id&&<> · {({nl:'Factuur',fr:'Facture',en:'Invoice',de:'Rechnung'} as const)[locale]}: {documents?.find(invoice=>invoice.id===d.original_invoice_id)?.document_number||originalLabels.get(d.original_invoice_id)||d.original_invoice_id}</>}</p></div>
     <div className="w-full space-y-2">
      {(invoiceDraft||creditDraft)&&reviewReadsReady&&<p className="rounded-lg border p-2 text-xs" role="status">{missingReviewFields.length?<> {({nl:'Ontbreekt vóór controle',fr:'Manquant avant vérification',en:'Missing before review',de:'Fehlt vor der Prüfung'} as const)[locale]}: {missingReviewFields.join(' · ')}</>:({nl:'Klaar om ter controle in te dienen',fr:'Prêt pour vérification',en:'Ready for review',de:'Bereit zur Prüfung'} as const)[locale]}</p>}
      {d.status==='draft'&&<form action={updateDraftCounterparty} className="flex flex-wrap items-end gap-2 text-xs">{workspaceField}<input type="hidden" name="document_id" value={d.id}/><label>{({nl:'Klant of leverancier',fr:'Client ou fournisseur',en:'Customer or supplier',de:'Kunde oder Lieferant'} as const)[locale]}<select name="counterparty_id" disabled={counterparties===null} defaultValue={d.counterparty_id??''} className="block max-w-full rounded border bg-background p-2"><option value="">{({nl:'Geen relatie',fr:'Aucun contact',en:'No counterparty',de:'Kein Geschäftspartner'} as const)[locale]}</option>{d.counterparty_id&&!eligibleParties(d.kind).some(p=>p.id===d.counterparty_id)&&<option value={d.counterparty_id}>{catalogueCopy[2]}</option>}{eligibleParties(d.kind).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label><label className="flex items-center gap-2"><input type="checkbox" name="use_payment_terms"/>{({nl:'Vervaldatum herberekenen',fr:'Recalculer l’échéance',en:'Recalculate due date',de:'Fälligkeit neu berechnen'} as const)[locale]}</label><button type="submit" disabled={counterparties===null} className="rounded border border-violet-500 px-3 py-2 text-violet-400 disabled:opacity-50">{({nl:'Relatie opslaan',fr:'Enregistrer le contact',en:'Save counterparty',de:'Geschäftspartner speichern'} as const)[locale]}</button></form>}
      {d.status==='draft'&&<form action={updateDraftNotes} className="grid gap-2 text-xs sm:grid-cols-[1fr_auto] sm:items-end">{workspaceField}<input type="hidden" name="document_id" value={d.id}/><label>{({nl:'Notities bij document',fr:'Notes du document',en:'Document notes',de:'Dokumentnotizen'} as const)[locale]}<textarea name="notes" maxLength={2000} defaultValue={d.notes??''} rows={2} className="block w-full rounded border bg-background p-2"/></label><button type="submit" className="rounded border border-violet-500 px-3 py-2 text-violet-400">{({nl:'Notities opslaan',fr:'Enregistrer les notes',en:'Save notes',de:'Notizen speichern'} as const)[locale]}</button></form>}
      {d.status==='draft'&&<form action={updateDraftDocumentNumber} className="flex flex-wrap items-end gap-2 text-xs">{workspaceField}<input type="hidden" name="document_id" value={d.id}/><label>{t.number}<input name="document_number" maxLength={100} defaultValue={d.document_number??''} className="block rounded border bg-background p-2"/></label><button type="submit" className="rounded border border-violet-500 px-3 py-2 text-violet-400">{({nl:'Nummer opslaan',fr:'Enregistrer le numéro',en:'Save number',de:'Nummer speichern'} as const)[locale]}</button></form>}
      {(d.issue_date||d.due_date)&&<p className="text-xs text-muted-foreground">{({nl:'Factuurdatum',fr:'Date de facture',en:'Issue date',de:'Rechnungsdatum'} as const)[locale]}: {d.issue_date||'—'} · {({nl:'Vervaldatum',fr:'Date d’échéance',en:'Due date',de:'Fälligkeitsdatum'} as const)[locale]}: {d.due_date||'—'}</p>}
      {d.status==='draft'&&<form action={updateInvoiceDates} className="flex flex-wrap items-end gap-2 text-xs">{workspaceField}<input type="hidden" name="document_id" value={d.id}/><label>{({nl:'Factuurdatum',fr:'Date de facture',en:'Issue date',de:'Rechnungsdatum'} as const)[locale]}<input type="date" name="issue_date" defaultValue={d.issue_date??''} className="block rounded border bg-background p-2"/></label><label>{({nl:'Vervaldatum',fr:'Date d’échéance',en:'Due date',de:'Fälligkeitsdatum'} as const)[locale]}<input type="date" name="due_date" defaultValue={d.due_date??''} className="block rounded border bg-background p-2"/></label><label className="flex items-center gap-2"><input type="checkbox" name="use_payment_terms"/>{({nl:'Vervaldatum berekenen via betalingstermijn',fr:'Calculer l’échéance selon les conditions de paiement',en:'Calculate due date from payment terms',de:'Fälligkeit aus Zahlungsziel berechnen'} as const)[locale]}</label><button type="submit" className="rounded border border-violet-500 px-3 py-2 text-violet-400">{({nl:'Datums opslaan',fr:'Enregistrer les dates',en:'Save dates',de:'Daten speichern'} as const)[locale]}</button></form>}
      {d.counterparty_id&&<p className="text-xs text-muted-foreground">{({nl:'Relatie',fr:'Contact',en:'Counterparty',de:'Geschäftspartner'} as const)[locale]}: {counterparties?.find(p=>p.id===d.counterparty_id)?.name??d.counterparty_id}</p>}
      {['sales_invoice','purchase_invoice'].includes(d.kind)&&['approved','issued','paid'].includes(d.status)&&<div className="rounded-lg border p-3 text-xs">
       <p>{({nl:'Geregistreerde betalingen',fr:'Paiements enregistrés',en:'Recorded payments',de:'Erfasste Zahlungen'} as const)[locale]}: {money(paymentTotalFor(d.id))}</p>
       <p>{({nl:'Openstaand saldo',fr:'Solde restant',en:'Outstanding balance',de:'Offener Betrag'} as const)[locale]}: {money(outstandingFor(d.id))}</p>
       {payments===null?relatedWarning('payments',0):payments.filter(p=>p.document_id===d.id).map(p=><p key={p.id}>{p.paid_on} · {money(Number(p.amount))} {p.bank_reference||''}</p>)}
       {payments!==null&&outstandingFor(d.id)>0&&<form action={recordFinancialPayment} className="mt-2 grid gap-2 sm:grid-cols-4">{workspaceField}
        <input type="hidden" name="document_id" value={d.id}/>
        <input type="hidden" name="payment_id" value={randomUUID()}/>
        <input name="amount" aria-label={({nl:'Betalingsbedrag',fr:'Montant du paiement',en:'Payment amount',de:'Zahlungsbetrag'} as const)[locale]} type="number" min="0.01" step="0.01" required className="rounded border bg-background p-2"/>
        <input name="paid_on" aria-label={({nl:'Betaaldatum',fr:'Date du paiement',en:'Payment date',de:'Zahlungsdatum'} as const)[locale]} type="date" required className="rounded border bg-background p-2"/>
        <input name="bank_reference" aria-label={({nl:'Bankreferentie',fr:'Référence bancaire',en:'Bank reference',de:'Bankreferenz'} as const)[locale]} maxLength={200} className="rounded border bg-background p-2"/>
        <button type="submit" className="rounded border border-violet-500 px-3 py-2 text-violet-400">{({nl:'Betaling registreren',fr:'Enregistrer le paiement',en:'Record payment',de:'Zahlung erfassen'} as const)[locale]}</button>
       </form>}
      </div>}
      {eligiblePaymentReminder(d,today,outstandingFor(d.id))&&<div className="space-y-2 rounded-lg border p-3 text-xs">
       <h3 className="font-semibold">{({nl:'Betalingsherinneringen (geen automatische verzending)',fr:'Rappels de paiement (aucun envoi automatique)',en:'Payment reminders (no automatic sending)',de:'Zahlungserinnerungen (kein automatischer Versand)'} as const)[locale]}</h3>
       {reminders===null?relatedWarning('reminders',1):reminders.filter(r=>r.document_id===d.id).map(r=><div key={r.id} className="flex flex-wrap items-center gap-2"><span>#{r.reminder_number} · {r.subject} · {r.recipient_email} · {r.status}</span>{isAdmin&&r.status==='draft'&&(['approved','cancelled'] as const).map(status=><form key={status} action={updatePaymentReminder}>{workspaceField}<input type="hidden" name="reminder_id" value={r.id}/><input type="hidden" name="expected_revision" value={r.revision}/><input type="hidden" name="status" value={status}/><button type="submit" className="rounded border px-2 py-1">{status==='approved'?({nl:'Goedkeuren',fr:'Approuver',en:'Approve',de:'Genehmigen'} as const)[locale]:({nl:'Annuleren',fr:'Annuler',en:'Cancel',de:'Stornieren'} as const)[locale]}</button></form>)}</div>)}
       {(reminders??[]).filter(r=>r.document_id===d.id&&r.status==='draft').map(r=><details key={r.id} className="rounded border p-2"><summary className="cursor-pointer text-xs">{({nl:'Herinneringsconcept bewerken',fr:'Modifier le brouillon de rappel',en:'Edit reminder draft',de:'Erinnerungsentwurf bearbeiten'} as const)[locale]} #{r.reminder_number}</summary><form action={editPaymentReminderDraft} className="mt-2 grid gap-2 sm:grid-cols-2">{workspaceField}<input type="hidden" name="reminder_id" value={r.id}/><input type="hidden" name="expected_revision" value={r.revision}/><input type="email" name="recipient_email" required maxLength={320} defaultValue={r.recipient_email} aria-label={({nl:'Ontvanger',fr:'Destinataire',en:'Recipient',de:'Empfänger'} as const)[locale]} className="rounded border bg-background p-2"/><input name="subject" required maxLength={200} defaultValue={r.subject} aria-label={({nl:'Onderwerp',fr:'Objet',en:'Subject',de:'Betreff'} as const)[locale]} className="rounded border bg-background p-2"/><textarea name="body" required maxLength={10000} defaultValue={r.body} rows={3} aria-label={({nl:'Bericht',fr:'Message',en:'Message',de:'Nachricht'} as const)[locale]} className="rounded border bg-background p-2 sm:col-span-2"/><button type="submit" className="rounded border border-violet-500 px-3 py-2 text-violet-400 sm:col-span-2">{({nl:'Concept opslaan',fr:'Enregistrer le brouillon',en:'Save draft',de:'Entwurf speichern'} as const)[locale]}</button></form></details>)}
       {reminders!==null&&(()=>{
        const draft=paymentReminderDraft(locale,d.document_number,(counterparties??[]).find(p=>p.id===d.counterparty_id))
        return <form action={createPaymentReminder} className="grid gap-2 sm:grid-cols-2">{workspaceField}
        <input type="hidden" name="document_id" value={d.id}/>
        <input type="email" name="recipient_email" defaultValue={draft.recipient} required maxLength={320} aria-label={({nl:'E-mailadres ontvanger',fr:'E-mail du destinataire',en:'Recipient email',de:'Empfänger-E-Mail'} as const)[locale]} placeholder={({nl:"E-mailadres",fr:"Adresse e-mail",en:"Email address",de:"E-Mail-Adresse"} as const)[locale]} className="rounded border bg-background p-2"/>
        <input name="subject" defaultValue={draft.subject} required maxLength={200} aria-label={({nl:'Onderwerp herinnering',fr:'Objet du rappel',en:'Reminder subject',de:'Betreff der Erinnerung'} as const)[locale]} placeholder={({nl:'Betalingsherinnering',fr:'Rappel de paiement',en:'Payment reminder',de:'Zahlungserinnerung'} as const)[locale]} className="rounded border bg-background p-2"/>
        <textarea name="body" defaultValue={draft.body} required maxLength={10000} aria-label={({nl:'Tekst herinnering',fr:'Texte du rappel',en:'Reminder message',de:'Erinnerungstext'} as const)[locale]} className="rounded border bg-background p-2 sm:col-span-2" rows={3}/>
        <button type="submit" className="rounded border border-violet-500 px-3 py-2 text-violet-400 sm:col-span-2">{({nl:'Herinnering als concept bewaren',fr:'Enregistrer le rappel en brouillon',en:'Save reminder draft',de:'Erinnerungsentwurf speichern'} as const)[locale]}</button>
       </form>
       })()}
      </div>}
      {attachments===null?relatedWarning('attachments',2):attachments.filter(a=>a.document_id===d.id).map(a=>{const scanLabel=attachmentScanLabel(a.storage_path);return <p key={a.id} className="text-xs text-muted-foreground">{uploadLabels[locale].attachments}: {scanLabel?<span className="inline-flex min-h-11 items-center break-all" title={scanLabel}>{a.original_name} · {scanLabel}</span>:<FinancialAttachmentDownload id={a.id} name={a.original_name} locale={locale}/>}{a.sha256&&<span className="ml-2 font-mono" title={a.sha256}>{uploadLabels[locale].fingerprint}: {a.sha256.slice(0,12)}…</span>}</p>})}
      {(lineList??[]).filter(line=>line.document_id===d.id).map(line=><div key={line.id} data-finance-line={line.id} className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground"><p>{line.description} · {line.quantity} × {money(Number(line.unit_price))} · {line.vat_rate}%</p>{d.status==='draft'&&<details className="w-full rounded border p-2"><summary className="cursor-pointer">{({nl:'Regel aanpassen',fr:'Modifier la ligne',en:'Edit line',de:'Position bearbeiten'} as const)[locale]}</summary><form action={updateInvoiceLine} className="mt-2 grid gap-2 sm:grid-cols-4">{workspaceField}<input type="hidden" name="document_id" value={d.id}/><input type="hidden" name="line_id" value={line.id}/><label>{({nl:'Omschrijving',fr:'Description',en:'Description',de:'Beschreibung'} as const)[locale]}<input name="description" required maxLength={500} defaultValue={line.description} className="block w-full rounded border bg-background p-2"/></label><label>{({nl:'Aantal',fr:'Quantité',en:'Quantity',de:'Menge'} as const)[locale]}<input name="quantity" type="number" step="0.001" min="0.001" max="100000" required defaultValue={line.quantity} className="block w-full rounded border bg-background p-2"/></label><label>{({nl:'Eenheidsprijs',fr:'Prix unitaire',en:'Unit price',de:'Einzelpreis'} as const)[locale]}<input name="unit_price" type="number" step="0.0001" min="0" max="999999999" required defaultValue={line.unit_price} className="block w-full rounded border bg-background p-2"/></label><label>{({nl:'Btw-percentage',fr:'Taux TVA',en:'VAT rate',de:'MwSt.-Satz'} as const)[locale]}<input name="vat_rate" type="number" step="0.01" min="0" max="100" required defaultValue={line.vat_rate} className="block w-full rounded border bg-background p-2"/></label><button type="submit" className="rounded border border-violet-500 px-3 py-2 text-violet-400 sm:col-span-4">{({nl:'Regel opslaan',fr:'Enregistrer la ligne',en:'Save line',de:'Position speichern'} as const)[locale]}</button></form></details>}{d.status==='draft'&&<form action={removeInvoiceLine}>{workspaceField}<input type="hidden" name="document_id" value={d.id}/><input type="hidden" name="line_id" value={line.id}/><button type="submit" className="rounded border px-2 py-1 text-red-400">{({nl:'Regel verwijderen',fr:'Supprimer la ligne',en:'Remove line',de:'Position entfernen'} as const)[locale]}</button></form>}</div>)}
      {d.status==='draft'&&lineList!==null&&<form action={addInvoiceLine} className="grid gap-2 rounded-lg border p-3 sm:grid-cols-5">{workspaceField}
       <input type="hidden" name="document_id" value={d.id}/>
       <input name="description" aria-label={({nl:"Omschrijving",fr:"Description",en:"Description",de:"Beschreibung"} as const)[locale]} placeholder={({nl:'Omschrijving',fr:'Description',en:'Description',de:'Beschreibung'} as const)[locale]} maxLength={500} required className="rounded border bg-background p-2 text-xs sm:col-span-2"/>
       <input name="quantity" aria-label={({nl:"Aantal",fr:"Quantité",en:"Quantity",de:"Menge"} as const)[locale]} type="number" min="0.001" max="100000" step="0.001" defaultValue="1" required className="rounded border bg-background p-2 text-xs"/>
       <input name="unit_price" aria-label={({nl:"Eenheidsprijs",fr:"Prix unitaire",en:"Unit price",de:"Einzelpreis"} as const)[locale]} type="number" min="0" max="999999999" step="0.0001" placeholder="€" required className="rounded border bg-background p-2 text-xs"/>
       <input name="vat_rate" aria-label={({nl:"Btw-percentage",fr:"Pourcentage TVA",en:"VAT percentage",de:"Mehrwertsteuersatz"} as const)[locale]} type="number" min="0" max="100" step="0.01" defaultValue="21" required className="rounded border bg-background p-2 text-xs"/>
       <button type="submit" className="rounded-lg bg-violet-600 px-3 py-2 text-xs font-semibold text-white sm:col-span-5">{({nl:'Factuurregel toevoegen',fr:'Ajouter une ligne',en:'Add invoice line',de:'Rechnungsposition hinzufügen'} as const)[locale]}</button>
      </form>}
      {['draft','review'].includes(d.status)&&<form action={uploadFinancialAttachment} encType="multipart/form-data" className="flex flex-wrap items-end gap-2">{workspaceField}
       <input type="hidden" name="document_id" value={d.id}/>
       <label className="text-xs">{uploadLabels[locale].file}<input name="file" type="file" required accept=".pdf,.jpg,.jpeg,.png,.webp" className="block max-w-64 text-xs"/></label>
       <button className="rounded-lg border border-violet-500 px-3 py-2 text-xs font-semibold text-violet-400" type="submit">{uploadLabels[locale].upload}</button>
      </form>}
     </div>
     {lineList!==null&&<PeppolDocumentFields document={d} lines={lineList.filter(line=>line.document_id===d.id)} canEnrich={isAdmin} locale={locale} adminTool={adminTool}/>}
     {settlement&&settlement.overpaymentCents>0&&<p role="status" data-finance-overpayment data-no-translate className="w-full text-xs text-amber-700 dark:text-amber-300">{overpaymentCopy}</p>}
     <div className="flex flex-wrap items-center gap-2">
     {(transitions[d.status]??[]).filter(next=>(isAdmin || next==='review') && (next!=='paid' || canMarkPaid) && (next!=='void' || (paymentTotalFor(d.id)===0&&creditedFor(d.id)===0)) && (next!=='review' || canReview)).map(next=><form key={next} action={updateFinancialStatus}>{workspaceField}<input type="hidden" name="document_id" value={d.id}/><input type="hidden" name="status" value={next}/><button type="submit" className="rounded-lg border border-violet-500 px-3 py-2 text-xs font-semibold text-violet-400">{translatedLabel(actionLabels[locale],next)}</button></form>)}
     <strong>{new Intl.NumberFormat(locale==='nl'?'nl-BE':locale==='fr'?'fr-BE':locale==='de'?'de-BE':'en-BE',{style:'currency',currency:d.currency}).format(Number(d.gross_amount))}</strong></div>
    </article>})}</div>}
  </section>
 </main>
}
