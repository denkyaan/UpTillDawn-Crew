// Generated from app/(app)/portals/administration/finance/page.tsx by modern/scripts/generate-original-actions.mjs. Do not edit.
import "server-only"
import { confirmFinanceDraftAttempt, financeDraftAttemptField, validFinanceDraftAttempt } from "@/lib/administration/finance-draft-attempt";
import { financePaymentReceipt, confirmFinancePayment, financePaymentReceiptFields } from "@/lib/administration/finance-payment-receipt";
import { confirmFinanceWrite, readFinanceStatus } from "@/lib/administration/finance-contact-write";
import { confirmFinancialAttachment, inspectFinancialAttachmentDuplicate, type FinancialAttachmentDb } from "@/lib/administration/financial-attachment-confirmation";
import { canUseAdminFinance, financeWorkspaceField, financeWorkspacePath, officeFinancePath, adminFinancePath } from "@/lib/administration/finance-workspace";
import { parseInvoiceLineForm } from "@/lib/administration/invoice-line-form";
import { confirmPaymentReminder, eligiblePaymentReminder, readNextPaymentReminder, overdueCustomerInvoice, validReminderRecipient } from "@/lib/administration/payment-reminder-draft";
import { financialAmountCents, totalFinancialCents, reconcileFinanceInvoice } from "@/lib/administration/finance-reconciliation";
import type { SupabaseClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import { validateUploadSecurity, safeUploadName } from "@/lib/upload-security";
import { financialAttachmentPayload } from "@/lib/administration/financial-attachment-integrity";
import { creditNoteDraftCurrency } from "@/lib/administration/credit-note-source";
import { withRequestDeadline } from "@/lib/request-deadline";
import { readFinanceDraftLinks } from "@/lib/administration/finance-draft-links";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/actions/auth";
import { createClient } from "@/lib/supabase/crew-server";
import { canOpenPortal, type PortalAssignment } from "@/lib/portal-access";
import { currentPortalAssignments } from "@/lib/portal-access-server";
async function financeAccess(adminTool = false) {
    const current = await getCurrentUser();
    if (!current)
        redirect('/login');
    if (adminTool && !canUseAdminFinance(current))
        redirect('/unauthorized');
    if ((!current.approved || Boolean(current.account_blocked)) && !current.isOwner)
        redirect('/portals');
    const supabase = await createClient();
    // The parent layout and PortalSwitcher reuse this verified read per request.
    // Privileged accounts skip it; all other users remain fail-closed.
    if (!current.realIsAdmin && !current.isOwner) {
        const { data, error } = await currentPortalAssignments();
        if (error)
            return null;
        if (!canOpenPortal('administration', (data ?? []) as PortalAssignment[], {
            approved: current.approved, blocked: current.account_blocked === true,
        }))
            redirect('/portals');
    }
    return { supabase, actorId: current.id, isAdmin: current.realIsAdmin || current.isOwner };
}
async function requireAdministration(formData: FormData) {
    const adminTool = formData.get(financeWorkspaceField) === "admin";
    const access = await financeAccess(adminTool);
    if (!access)
        throw Error('Administration access temporarily unavailable');
    return { ...access, location: financeWorkspacePath(adminTool) };
}
export async function createCounterparty(formData: FormData) {
    'use server';
    const { supabase, location } = await requireAdministration(formData);
    const name = String(formData.get('name') ?? '').trim();
    const kind = String(formData.get('kind') ?? '');
    const email = String(formData.get('email') ?? '').trim();
    const streetAddress = String(formData.get('street_address') ?? '').trim();
    const postalCode = String(formData.get('postal_code') ?? '').trim();
    const city = String(formData.get('city') ?? '').trim();
    const countryCode = String(formData.get('country_code') ?? '').trim().toUpperCase();
    const iban = String(formData.get('iban') ?? '').replace(/\s+/g, '').toUpperCase();
    const bic = String(formData.get('bic') ?? '').replace(/\s+/g, '').toUpperCase();
    const paymentTermsRaw = String(formData.get('payment_terms_days') ?? '').trim();
    const paymentTermsDays = paymentTermsRaw === '' ? null : Number(paymentTermsRaw);
    if (streetAddress.length > 300 || postalCode.length > 32 || city.length > 120 || (countryCode && !/^[A-Z]{2}$/.test(countryCode)) || (iban && !/^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$/.test(iban)) || (bic && !/^[A-Z0-9]{8}([A-Z0-9]{3})?$/.test(bic)) || (paymentTermsDays !== null && (!Number.isInteger(paymentTermsDays) || paymentTermsDays < 0 || paymentTermsDays > 365)))
        redirect(location + '?error=1');
    const billingDetails = { street_address: streetAddress || null, postal_code: postalCode || null, city: city || null, country_code: countryCode || null, iban: iban || null, bic: bic || null, payment_terms_days: paymentTermsDays };
    const vatNumber = String(formData.get('vat_number') ?? '').trim();
    const enterpriseNumber = String(formData.get('enterprise_number') ?? '').trim();
    const peppolEndpoint = String(formData.get('peppol_endpoint') ?? '').trim();
    if (peppolEndpoint.length > 200 || /[\u0000-\u001f]/.test(peppolEndpoint))
        redirect(location + '?error=1');
    if (!name || name.length > 200 || !['customer', 'supplier', 'both'].includes(kind) || email.length > 320 || (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) || vatNumber.length > 32 || enterpriseNumber.length > 32)
        redirect(location + '?error=1');
    const id = randomUUID();
    const result = await confirmFinanceWrite(id, () => (supabase as unknown as SupabaseClient).from('admin_counterparties').insert({ id, name, kind, email: email || null, vat_number: vatNumber || null, enterprise_number: enterpriseNumber || null, peppol_endpoint: peppolEndpoint || null, ...billingDetails }).select('id'));
    if (result === 'rejected')
        redirect(location + '?error=1');
    if (result === 'unconfirmed')
        redirect(location + '?contactUnconfirmed=1');
    revalidatePath(officeFinancePath);
    revalidatePath(adminFinancePath);
    redirect(location);
}
export async function updateCounterparty(formData: FormData) {
    'use server';
    const { supabase, location } = await requireAdministration(formData);
    const id = String(formData.get('counterparty_id') ?? '');
    const name = String(formData.get('name') ?? '').trim();
    const kind = String(formData.get('kind') ?? '');
    const email = String(formData.get('email') ?? '').trim();
    const streetAddress = String(formData.get('street_address') ?? '').trim();
    const postalCode = String(formData.get('postal_code') ?? '').trim();
    const city = String(formData.get('city') ?? '').trim();
    const countryCode = String(formData.get('country_code') ?? '').trim().toUpperCase();
    const iban = String(formData.get('iban') ?? '').replace(/\s+/g, '').toUpperCase();
    const bic = String(formData.get('bic') ?? '').replace(/\s+/g, '').toUpperCase();
    const paymentTermsRaw = String(formData.get('payment_terms_days') ?? '').trim();
    const paymentTermsDays = paymentTermsRaw === '' ? null : Number(paymentTermsRaw);
    if (streetAddress.length > 300 || postalCode.length > 32 || city.length > 120 || (countryCode && !/^[A-Z]{2}$/.test(countryCode)) || (iban && !/^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$/.test(iban)) || (bic && !/^[A-Z0-9]{8}([A-Z0-9]{3})?$/.test(bic)) || (paymentTermsDays !== null && (!Number.isInteger(paymentTermsDays) || paymentTermsDays < 0 || paymentTermsDays > 365)))
        redirect(location + '?error=1');
    const billingDetails = { street_address: streetAddress || null, postal_code: postalCode || null, city: city || null, country_code: countryCode || null, iban: iban || null, bic: bic || null, payment_terms_days: paymentTermsDays };
    const vatNumber = String(formData.get('vat_number') ?? '').trim();
    const enterpriseNumber = String(formData.get('enterprise_number') ?? '').trim();
    const peppolEndpoint = String(formData.get('peppol_endpoint') ?? '').trim();
    if (peppolEndpoint.length > 200 || /[\u0000-\u001f]/.test(peppolEndpoint))
        redirect(location + '?error=1');
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!uuid.test(id) || !name || name.length > 200 || !['customer', 'supplier', 'both'].includes(kind) || email.length > 320 || (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) || vatNumber.length > 32 || enterpriseNumber.length > 32)
        redirect(location + '?error=1');
    const result = await confirmFinanceWrite(id, () => (supabase as unknown as SupabaseClient).from('admin_counterparties').update({ name, kind, email: email || null, vat_number: vatNumber || null, enterprise_number: enterpriseNumber || null, peppol_endpoint: peppolEndpoint || null, ...billingDetails }).eq('id', id).select('id'));
    if (result === 'rejected')
        redirect(location + '?error=1');
    if (result === 'unconfirmed')
        redirect(location + '?contactUnconfirmed=1');
    revalidatePath(officeFinancePath);
    revalidatePath(adminFinancePath);
    redirect(location);
}
export async function createDraft(formData: FormData) {
    'use server';
    const { supabase, location, actorId } = await requireAdministration(formData);
    const attempt = formData.get(financeDraftAttemptField);
    const invalid = () => attempt === null ? redirect(location + '?error=1') : 'rejected' as const;
    if (attempt !== null && !validFinanceDraftAttempt(attempt))
        return invalid();
    const kind = String(formData.get('kind') ?? '');
    const allowed = ['sales_invoice', 'purchase_invoice', 'credit_note', 'expense', 'quote'];
    if (!allowed.includes(kind))
        return invalid();
    const netRaw = String(formData.get('net_amount') ?? '').trim();
    const taxRaw = String(formData.get('tax_amount') ?? '').trim();
    // Reject empty and over-precise amounts server-side, even when browser validation is bypassed.
    const validAmount = (value: string) => /^(?:0|[1-9]\d{0,8})(?:\.\d{1,2})?$/.test(value);
    if (!validAmount(netRaw) || !validAmount(taxRaw))
        return invalid();
    const net = Number(netRaw);
    const tax = Number(taxRaw);
    const documentNumber = String(formData.get('document_number') ?? '').trim().slice(0, 100);
    const issueDate = String(formData.get('issue_date') ?? '');
    let dueDate = String(formData.get('due_date') ?? '');
    const datePattern = /^\d{4}-\d{2}-\d{2}$/;
    const validDate = (value: string) => !value || (datePattern.test(value) && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value);
    if (!validDate(issueDate) || !validDate(dueDate) || (dueDate && (!issueDate || dueDate < issueDate)))
        return invalid();
    const notes = String(formData.get('notes') ?? '').trim().slice(0, 2000);
    const eventId = String(formData.get('event_id') ?? '');
    const counterpartyId = String(formData.get('counterparty_id') ?? '');
    const originalInvoiceId = String(formData.get('original_invoice_id') ?? '');
    const links = await readFinanceDraftLinks({ kind, eventId, partyId: counterpartyId, originalId: originalInvoiceId }, {
        event: (id, signal) => supabase.from('events').select('id').eq('id', id).retry(false).abortSignal(signal).maybeSingle(),
        party: (id, signal) => (supabase as unknown as SupabaseClient).from('admin_counterparties').select('id,kind,payment_terms_days').eq('id', id).retry(false).abortSignal(signal).maybeSingle(),
        original: (id, signal) => supabase.from('admin_financial_documents').select('id,kind,status,currency').eq('id', id).retry(false).abortSignal(signal).maybeSingle(),
    });
    if (links.status === 'invalid')
        return invalid();
    if (links.status !== 'ready')
        return attempt === null ? redirect(location + '?draftUnconfirmed=1') : 'unconfirmed' as const;
    if (links.terms !== null && !dueDate && issueDate && ['sales_invoice', 'purchase_invoice'].includes(kind)) {
        const due = new Date(issueDate + 'T12:00:00Z');
        due.setUTCDate(due.getUTCDate() + links.terms);
        dueDate = due.toISOString().slice(0, 10);
    }
    const id = attempt ?? crypto.randomUUID();
    const payload = {
        id, kind, document_number: documentNumber || null, net_amount: net, tax_amount: tax, event_id: eventId || null,
        notes: notes || null, status: 'draft', currency: creditNoteDraftCurrency, counterparty_id: counterpartyId || null, issue_date: issueDate || null, due_date: dueDate || null,
        original_invoice_id: kind === 'credit_note' ? originalInvoiceId : null,
    };
    if (attempt !== null) {
        const result = await confirmFinanceDraftAttempt(payload, actorId, signal => supabase.from('admin_financial_documents').insert(payload).select('id').retry(false).abortSignal(signal), signal => supabase.from('admin_financial_documents').select('id,created_by,kind,document_number,net_amount,tax_amount,event_id,notes,status,currency,counterparty_id,issue_date,due_date,original_invoice_id')
            .eq('id', id).eq('created_by', actorId).retry(false).abortSignal(signal).maybeSingle());
        if (result === 'saved') {
            revalidatePath(officeFinancePath);
            revalidatePath(adminFinancePath);
        }
        return result;
    }
    const result = await confirmFinanceWrite(id, () => supabase.from('admin_financial_documents').insert(payload).select('id'));
    if (result === 'rejected')
        redirect(location + '?error=1');
    if (result !== 'saved')
        redirect(location + '?draftUnconfirmed=1');
    revalidatePath(officeFinancePath);
    revalidatePath(adminFinancePath);
    redirect(location);
}
export async function addInvoiceLine(formData: FormData) {
    'use server';
    const { supabase, location } = await requireAdministration(formData);
    const documentId = String(formData.get('document_id') ?? '');
    const line = parseInvoiceLineForm(formData);
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!uuid.test(documentId) || !line)
        redirect(location + '?error=1');
    const { data: document, error: lookupError } = await supabase.from('admin_financial_documents').select('id,status').eq('id', documentId).single();
    if (lookupError || document?.id !== documentId || document.status !== 'draft')
        redirect(location + '?error=1');
    const lineId = crypto.randomUUID();
    const result = await confirmFinanceWrite(lineId, () => supabase.from('admin_financial_lines').insert({ id: lineId, document_id: documentId, ...line }).select('id'));
    if (result === 'rejected')
        redirect(location + '?error=1');
    if (result !== 'saved')
        redirect(location + '?draftUnconfirmed=1');
    revalidatePath(officeFinancePath);
    revalidatePath(adminFinancePath);
    redirect(location);
}
export async function updateInvoiceLine(formData: FormData) {
    'use server';
    const { supabase, location } = await requireAdministration(formData);
    const documentId = String(formData.get('document_id') ?? '');
    const lineId = String(formData.get('line_id') ?? '');
    const line = parseInvoiceLineForm(formData);
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!uuid.test(documentId) || !uuid.test(lineId) || !line)
        redirect(location + '?error=1');
    const { data: document, error: lookupError } = await supabase.from('admin_financial_documents').select('id,status').eq('id', documentId).maybeSingle();
    if (lookupError || document?.id !== documentId || document.status !== 'draft')
        redirect(location + '?error=1');
    const result = await confirmFinanceWrite(lineId, () => supabase.from('admin_financial_lines').update(line).eq('id', lineId).eq('document_id', documentId).select('id'));
    if (result === 'rejected')
        redirect(location + '?error=1');
    if (result !== 'saved')
        redirect(location + '?draftUnconfirmed=1');
    revalidatePath(officeFinancePath);
    revalidatePath(adminFinancePath);
    redirect(location);
}
export async function removeInvoiceLine(formData: FormData) {
    'use server';
    const { supabase, location } = await requireAdministration(formData);
    const documentId = String(formData.get('document_id') ?? '');
    const lineId = String(formData.get('line_id') ?? '');
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!uuid.test(documentId) || !uuid.test(lineId))
        redirect(location + '?error=1');
    const { data: document, error: lookupError } = await supabase.from('admin_financial_documents').select('id,status').eq('id', documentId).single();
    if (lookupError || document?.id !== documentId || document.status !== 'draft')
        redirect(location + '?error=1');
    const result = await confirmFinanceWrite(lineId, () => supabase.from('admin_financial_lines').delete().eq('id', lineId).eq('document_id', documentId).select('id'));
    if (result === 'rejected')
        redirect(location + '?error=1');
    if (result !== 'saved')
        redirect(location + '?draftUnconfirmed=1');
    revalidatePath(officeFinancePath);
    revalidatePath(adminFinancePath);
    redirect(location);
}
export async function updateDraftCounterparty(formData: FormData) {
    'use server';
    const { supabase, location } = await requireAdministration(formData);
    const id = String(formData.get('document_id') ?? '');
    const counterpartyId = String(formData.get('counterparty_id') ?? '');
    const useTerms = formData.get('use_payment_terms') === 'on';
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!uuid.test(id) || (counterpartyId && !uuid.test(counterpartyId)))
        redirect(location + '?error=1');
    const { data: document, error: documentError } = await supabase.from('admin_financial_documents').select('id,kind,status,issue_date').eq('id', id).maybeSingle();
    if (documentError || document?.id !== id || document.status !== 'draft')
        redirect(location + '?error=1');
    let calculatedDueDate: string | null = null;
    if (useTerms && (!counterpartyId || !document.issue_date || !['sales_invoice', 'purchase_invoice'].includes(document.kind)))
        redirect(location + '?error=1');
    if (useTerms) {
        const issueDate = document.issue_date as string;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(issueDate) || Number.isNaN(Date.parse(issueDate)) || new Date(issueDate).toISOString().slice(0, 10) !== issueDate)
            redirect(location + '?error=1');
    }
    if (counterpartyId) {
        const { data: party, error: partyError } = await (supabase as unknown as SupabaseClient).from('admin_counterparties').select('id,kind,payment_terms_days').eq('id', counterpartyId).maybeSingle();
        if (partyError || party?.id !== counterpartyId || (document.kind === 'sales_invoice' && !['customer', 'both'].includes(party.kind)) || (document.kind === 'purchase_invoice' && !['supplier', 'both'].includes(party.kind)))
            redirect(location + '?error=1');
        if (useTerms) {
            if (!Number.isInteger(party.payment_terms_days) || party.payment_terms_days < 0 || party.payment_terms_days > 365)
                redirect(location + '?error=1');
            const due = new Date(document.issue_date + 'T12:00:00Z');
            due.setUTCDate(due.getUTCDate() + party.payment_terms_days);
            calculatedDueDate = due.toISOString().slice(0, 10);
        }
    }
    const patch = useTerms ? { counterparty_id: counterpartyId || null, due_date: calculatedDueDate } : { counterparty_id: counterpartyId || null };
    const result = await confirmFinanceWrite(id, () => supabase.from('admin_financial_documents').update(patch).eq('id', id).eq('status', 'draft').select('id'));
    if (result === 'rejected')
        redirect(location + '?error=1');
    if (result !== 'saved')
        redirect(location + '?draftUnconfirmed=1');
    revalidatePath(officeFinancePath);
    revalidatePath(adminFinancePath);
    redirect(location);
}
export async function updateDraftNotes(formData: FormData) {
    'use server';
    const { supabase, location } = await requireAdministration(formData);
    const id = String(formData.get('document_id') ?? '');
    const notes = String(formData.get('notes') ?? '').trim();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) || notes.length > 2000)
        redirect(location + '?error=1');
    const result = await confirmFinanceWrite(id, signal => supabase.from('admin_financial_documents').update({ notes: notes || null }).eq('id', id).eq('status', 'draft').select('id').retry(false).abortSignal(signal));
    if (result === 'rejected')
        redirect(location + '?error=1');
    if (result !== 'saved')
        redirect(location + '?draftUnconfirmed=1');
    revalidatePath(officeFinancePath);
    revalidatePath(adminFinancePath);
    redirect(location);
}
export async function updateDraftDocumentNumber(formData: FormData) {
    'use server';
    const { supabase, location } = await requireAdministration(formData);
    const id = String(formData.get('document_id') ?? '');
    const documentNumber = String(formData.get('document_number') ?? '').trim();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) || documentNumber.length > 100)
        redirect(location + '?error=1');
    const result = await confirmFinanceWrite(id, signal => supabase.from('admin_financial_documents').update({ document_number: documentNumber || null }).eq('id', id).eq('status', 'draft').select('id').retry(false).abortSignal(signal));
    if (result === 'rejected')
        redirect(location + '?error=1');
    if (result !== 'saved')
        redirect(location + '?draftUnconfirmed=1');
    revalidatePath(officeFinancePath);
    revalidatePath(adminFinancePath);
    redirect(location);
}
export async function updateInvoiceDates(formData: FormData) {
    'use server';
    const { supabase, location } = await requireAdministration(formData);
    const id = String(formData.get('document_id') ?? '');
    const issueDate = String(formData.get('issue_date') ?? '');
    let dueDate = String(formData.get('due_date') ?? '');
    const useTerms = formData.get('use_payment_terms') === 'on';
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const datePattern = /^\d{4}-\d{2}-\d{2}$/;
    const validDate = (value: string) => !value || (datePattern.test(value) && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value);
    if (!uuid.test(id) || !validDate(issueDate) || !validDate(dueDate) || (dueDate && (!issueDate || dueDate < issueDate)))
        redirect(location + '?error=1');
    if (useTerms) {
        if (!issueDate)
            redirect(location + '?error=1');
        const { data: document, error: documentError } = await supabase.from('admin_financial_documents').select('id,kind,counterparty_id').eq('id', id).eq('status', 'draft').maybeSingle();
        if (documentError || document?.id !== id || !['sales_invoice', 'purchase_invoice'].includes(document.kind) || !document.counterparty_id)
            redirect(location + '?error=1');
        const { data: party, error: partyError } = await (supabase as unknown as SupabaseClient).from('admin_counterparties').select('id,kind,payment_terms_days').eq('id', document.counterparty_id).maybeSingle();
        if (partyError || party?.id !== document.counterparty_id || (document.kind === 'sales_invoice' && !['customer', 'both'].includes(party.kind)) || (document.kind === 'purchase_invoice' && !['supplier', 'both'].includes(party.kind)) || !Number.isInteger(party.payment_terms_days) || party.payment_terms_days < 0 || party.payment_terms_days > 365)
            redirect(location + '?error=1');
        const due = new Date(issueDate + 'T12:00:00Z');
        due.setUTCDate(due.getUTCDate() + party.payment_terms_days);
        dueDate = due.toISOString().slice(0, 10);
    }
    const result = await confirmFinanceWrite(id, () => supabase.from('admin_financial_documents').update({ issue_date: issueDate || null, due_date: dueDate || null }).eq('id', id).eq('status', 'draft').select('id'));
    if (result === 'rejected')
        redirect(location + '?error=1');
    if (result !== 'saved')
        redirect(location + '?draftUnconfirmed=1');
    revalidatePath(officeFinancePath);
    revalidatePath(adminFinancePath);
    redirect(location);
}
async function reminderOutstanding(supabase: SupabaseClient, documentId: string): Promise<number | null> {
    // Reuse the same exact-cent settlement calculation used for recording payments.
    const settlement = await loadFinancialSettlement(supabase, documentId);
    if (!settlement || settlement.kind !== 'sales_invoice' || settlement.grossCents <= 0 || settlement.overpaymentCents !== 0)
        return null;
    return settlement.outstandingCents / 100;
}
function belgianToday(): string {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Brussels', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}
export async function createPaymentReminder(formData: FormData) {
    'use server';
    const { supabase, location } = await requireAdministration(formData);
    const documentId = String(formData.get('document_id') ?? '');
    const recipient = String(formData.get('recipient_email') ?? '').trim();
    const subject = String(formData.get('subject') ?? '').trim();
    const body = String(formData.get('body') ?? '').trim();
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!uuid.test(documentId) || !validReminderRecipient(recipient) || subject.length < 1 || subject.length > 200 || body.length < 1 || body.length > 10000)
        redirect(location + '?error=1');
    const invoiceRead = await withRequestDeadline(5000, signal => supabase.from('admin_financial_documents')
        .select('id,kind,status,gross_amount,due_date').eq('id', documentId).retry(false).abortSignal(signal).maybeSingle()).catch(() => null);
    if (!invoiceRead || invoiceRead.error)
        redirect(location + '?reminderUnconfirmed=1');
    const invoice = invoiceRead.data;
    const today = belgianToday();
    if (invoice?.id !== documentId || !overdueCustomerInvoice(invoice, today))
        redirect(location + '?error=1');
    const outstanding = await reminderOutstanding(supabase as unknown as SupabaseClient, documentId);
    if (!eligiblePaymentReminder(invoice, today, outstanding ?? 0))
        redirect(location + '?error=1');
    const next = await readNextPaymentReminder(signal => (supabase as unknown as SupabaseClient).from('admin_payment_reminders')
        .select('reminder_number').eq('document_id', documentId).order('reminder_number', { ascending: false }).limit(1).retry(false).abortSignal(signal));
    if (next === null)
        redirect(location + '?reminderUnconfirmed=1');
    if (next === undefined)
        redirect(location + '?error=1');
    const id = crypto.randomUUID();
    const written = await confirmPaymentReminder(id, false, signal => (supabase as unknown as SupabaseClient).from('admin_payment_reminders').insert({ id, document_id: documentId, reminder_number: next, recipient_email: recipient, subject, body, status: 'draft' }).select('id').retry(false).abortSignal(signal));
    if (written === 'rejected')
        redirect(location + '?error=1');
    if (written !== 'saved')
        redirect(location + '?reminderUnconfirmed=1');
    revalidatePath(officeFinancePath);
    revalidatePath(adminFinancePath);
    redirect(location);
}
export async function editPaymentReminderDraft(formData: FormData) {
    'use server';
    const { supabase, location } = await requireAdministration(formData);
    const id = String(formData.get('reminder_id') ?? '');
    const revisionRaw = String(formData.get('expected_revision') ?? '');
    const revision = Number(revisionRaw);
    if (!/^[1-9]\d{0,9}$/.test(revisionRaw) || !Number.isSafeInteger(revision) || revision > 2147483647)
        redirect(location + '?error=1');
    const recipient = String(formData.get('recipient_email') ?? '').trim();
    const subject = String(formData.get('subject') ?? '').trim();
    const body = String(formData.get('body') ?? '').trim();
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!uuid.test(id) || recipient.length > 320 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient) || !subject || subject.length > 200 || !body || body.length > 10000)
        redirect(location + '?error=1');
    const written = await confirmPaymentReminder(id, true, signal => (supabase as unknown as SupabaseClient).from('admin_payment_reminders').update({ recipient_email: recipient, subject, body }).eq('id', id).eq('status', 'draft').eq('revision', revision).select('id').retry(false).abortSignal(signal));
    if (written === 'rejected')
        redirect(location + '?error=1');
    if (written === 'conflict')
        redirect(location + '?conflict=1');
    if (written !== 'saved')
        redirect(location + '?reminderUnconfirmed=1');
    revalidatePath(officeFinancePath);
    revalidatePath(adminFinancePath);
    redirect(location);
}
export async function updatePaymentReminder(formData: FormData) {
    'use server';
    const { supabase, isAdmin, location } = await requireAdministration(formData);
    const id = String(formData.get('reminder_id') ?? '');
    const revisionRaw = String(formData.get('expected_revision') ?? '');
    const revision = Number(revisionRaw);
    if (!/^[1-9]\d{0,9}$/.test(revisionRaw) || !Number.isSafeInteger(revision) || revision > 2147483647)
        redirect(location + '?error=1');
    const status = String(formData.get('status') ?? '');
    if (!isAdmin || !['approved', 'cancelled'].includes(status) || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))
        redirect(location + '?error=1');
    if (status === 'approved') {
        const lookup = await withRequestDeadline(6000, signal => (supabase as unknown as SupabaseClient).from('admin_payment_reminders').select('document_id').eq('id', id).eq('status', 'draft').retry(false).abortSignal(signal).maybeSingle()).catch(() => null);
        if (!lookup || lookup.error)
            redirect(location + '?error=1');
        const reminder = lookup.data;
        if (!reminder)
            redirect(location + '?conflict=1');
        const invoiceRead = await withRequestDeadline(6000, signal => supabase.from('admin_financial_documents').select('kind,status,due_date,gross_amount').eq('id', reminder.document_id).retry(false).abortSignal(signal).maybeSingle()).catch(() => null);
        const invoice = invoiceRead?.data;
        if (!invoiceRead || invoiceRead.error || !invoice || invoice.kind !== 'sales_invoice' || !['approved', 'issued'].includes(invoice.status) || !invoice.due_date || invoice.due_date >= belgianToday())
            redirect(location + '?error=1');
        const outstanding = await reminderOutstanding(supabase as unknown as SupabaseClient, reminder.document_id);
        if (outstanding === null || outstanding <= 0.005)
            redirect(location + '?error=1');
    }
    const { data: { user } } = await supabase.auth.getUser();
    if (!user)
        redirect('/login');
    const patch = status === 'approved' ? { status, approved_by: user.id, approved_at: new Date().toISOString() } : { status };
    const written = await confirmPaymentReminder(id, true, signal => (supabase as unknown as SupabaseClient).from('admin_payment_reminders').update(patch).eq('id', id).eq('status', 'draft').eq('revision', revision).select('id').retry(false).abortSignal(signal));
    if (written === 'rejected')
        redirect(location + '?error=1');
    if (written === 'conflict')
        redirect(location + '?conflict=1');
    if (written !== 'saved')
        redirect(location + '?reminderUnconfirmed=1');
    revalidatePath(officeFinancePath);
    revalidatePath(adminFinancePath);
    redirect(location);
}
/** Query every relevant ledger entry, never assuming the first PostgREST page is complete.
 * Database triggers remain the authoritative protection against concurrent settlements. */
async function loadFinancialSettlement(db: SupabaseClient, documentId: string) {
    try {
        const [{ data: document, error: documentError }, { data: payments, error: paymentsError, count: paymentCount }, { data: credits, error: creditsError, count: creditCount }] = await withRequestDeadline(6000, signal => Promise.all([
            db.from('admin_financial_documents').select('id,kind,status,gross_amount').eq('id', documentId).retry(false).abortSignal(signal).maybeSingle(),
            db.from('admin_financial_payments').select('amount', { count: 'exact' }).eq('document_id', documentId).limit(1000).retry(false).abortSignal(signal),
            db.from('admin_financial_documents').select('gross_amount', { count: 'exact' }).eq('kind', 'credit_note').eq('original_invoice_id', documentId).in('status', ['approved', 'issued', 'paid']).limit(1000).retry(false).abortSignal(signal)
        ]));
        if (documentError !== null || document?.id !== documentId || paymentsError !== null || creditsError !== null ||
            !Array.isArray(payments) || !Array.isArray(credits) || paymentCount === null || creditCount === null ||
            paymentCount > 1000 || creditCount > 1000 || payments?.length !== paymentCount || credits?.length !== creditCount)
            return null;
        const grossCents = financialAmountCents(document.gross_amount);
        const paidCents = totalFinancialCents((payments ?? []).map(payment => payment.amount));
        const creditedCents = totalFinancialCents((credits ?? []).map(credit => credit.gross_amount));
        const reconciliation = reconcileFinanceInvoice(grossCents, paidCents, creditedCents, document.status);
        return { ...document, grossCents, paidCents, creditedCents, ...reconciliation };
    }
    catch {
        return null;
    }
}
export async function recordFinancialPayment(formData: FormData) {
    'use server';
    const { supabase, location } = await requireAdministration(formData);
    const documentId = String(formData.get('document_id') ?? '');
    // Repeated submissions of this rendered form share a ledger primary key.
    // This also prevents duplicates when no bank reference was entered.
    const paymentId = String(formData.get('payment_id') ?? '');
    const amountRaw = String(formData.get('amount') ?? '').trim();
    // Financial payments must be entered as exact decimal cents, never rounded from excess precision.
    if (!/^(?:0|[1-9]\d{0,8})(?:\.\d{1,2})?$/.test(amountRaw))
        redirect(location + '?error=1');
    const amount = Number(amountRaw);
    const paidOn = String(formData.get('paid_on') ?? '');
    const bankReference = String(formData.get('bank_reference') ?? '').trim();
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!uuid.test(documentId) || !uuid.test(paymentId) || !Number.isFinite(amount) || amount <= 0 || amount > 999999999 || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(paidOn) || bankReference.length > 200)
        redirect(location + '?error=1');
    const validDate = !Number.isNaN(Date.parse(paidOn)) && new Date(paidOn).toISOString().slice(0, 10) === paidOn;
    if (!validDate)
        redirect(location + '?error=1');
    let amountCents: number;
    try {
        amountCents = financialAmountCents(amount);
    }
    catch {
        redirect(location + '?error=1');
    }
    if (amountCents <= 0)
        redirect(location + '?error=1');
    const db = supabase as unknown as SupabaseClient;
    const key = { id: paymentId, documentId, cents: amountCents, paidOn, reference: bankReference || null };
    const read = (signal: AbortSignal) => db.from('admin_financial_payments').select(financePaymentReceiptFields)
        .eq('id', paymentId).retry(false).abortSignal(signal).maybeSingle();
    const previous = await financePaymentReceipt(key, read);
    if (previous === 'conflict')
        redirect(location + '?error=1');
    if (previous === 'unconfirmed')
        redirect(location + '?paymentUnconfirmed=1');
    if (previous !== 'saved') {
        const settlement = await loadFinancialSettlement(db, documentId);
        if (!settlement || !['approved', 'issued', 'paid'].includes(settlement.status) || amountCents > settlement.outstandingCents) {
            const replay = await financePaymentReceipt(key, read);
            if (replay === 'unconfirmed' || !settlement && replay === 'missing')
                redirect(location + '?paymentUnconfirmed=1');
            if (replay !== 'saved')
                redirect(location + '?error=1');
        }
        else {
            const result = await confirmFinancePayment(key, signal => db.from('admin_financial_payments').insert({
                id: paymentId, document_id: documentId, amount, paid_on: paidOn, bank_reference: key.reference,
            }).retry(false).abortSignal(signal), read);
            if (result === 'unconfirmed')
                redirect(location + '?paymentUnconfirmed=1');
            if (result !== 'saved')
                redirect(location + '?error=1');
        }
    }
    revalidatePath(officeFinancePath);
    revalidatePath(adminFinancePath);
    redirect(location);
}
export async function updateFinancialStatus(formData: FormData) {
    'use server';
    const { supabase, isAdmin, location } = await requireAdministration(formData);
    const id = String(formData.get('document_id') ?? '');
    const status = String(formData.get('status') ?? '');
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))
        redirect(location + '?error=1');
    const allowed = isAdmin ? ['review', 'approved', 'issued', 'paid', 'void'] : ['review'];
    if (!allowed.includes(status))
        redirect(location + '?error=1');
    const current = await readFinanceStatus(id, signal => supabase.from('admin_financial_documents')
        .select('id,status').eq('id', id).abortSignal(signal).maybeSingle());
    if (!current)
        redirect(location + '?error=1');
    const transitions: Record<string, string[]> = {
        draft: ['review'], review: ['approved'], approved: ['issued', 'paid', 'void'], issued: ['paid', 'void']
    };
    if (!transitions[current]?.includes(status))
        redirect(location + '?conflict=1');
    if (status === 'paid') {
        const settlement = await loadFinancialSettlement(supabase as unknown as SupabaseClient, id);
        if (!settlement || settlement.grossCents <= 0 || settlement.outstandingCents !== 0 || settlement.overpaymentCents !== 0)
            redirect(location + '?error=1');
    }
    const { data: { user } } = await supabase.auth.getUser();
    if (!user)
        redirect(location + '?error=1');
    const patch: {
        status: string;
        approved_by?: string;
        approved_at?: string;
    } = { status };
    if (status === 'approved') {
        patch.approved_by = user.id;
        patch.approved_at = new Date().toISOString();
    }
    const result = await confirmFinanceWrite(id, signal => supabase.from('admin_financial_documents')
        .update(patch).eq('id', id).eq('status', current).select('id,status').retry(false).abortSignal(signal), status);
    if (result === 'rejected')
        redirect(location + '?error=1');
    if (result !== 'saved')
        redirect(location + '?draftUnconfirmed=1');
    revalidatePath(officeFinancePath);
    revalidatePath(adminFinancePath);
    redirect(location);
}
export async function uploadFinancialAttachment(formData: FormData) {
    'use server';
    const { supabase, location } = await requireAdministration(formData);
    const documentId = String(formData.get('document_id') ?? '');
    const file = formData.get('file');
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(documentId) || !(file instanceof File))
        redirect(location + '?error=1');
    const target = await withRequestDeadline(6000, signal => supabase.from('admin_financial_documents')
        .select('id,status').eq('id', documentId).retry(false).abortSignal(signal).maybeSingle()).catch(() => null);
    if (target?.error !== null || target.data?.id !== documentId || !['draft', 'review'].includes(target.data.status))
        redirect(location + '?error=1');
    let validation;
    try {
        validation = await validateUploadSecurity(file);
    }
    catch {
        redirect(location + '?error=1');
    }
    if (!['application/pdf', 'image/jpeg', 'image/png', 'image/webp'].includes(validation.mime))
        redirect(location + '?error=1');
    const session = await withRequestDeadline(3500, () => supabase.auth.getUser()).catch(() => null);
    const user = session?.data?.user;
    if (session?.error !== null || !user)
        redirect(location + '?error=1');
    let payload;
    try {
        payload = await financialAttachmentPayload(file);
    }
    catch {
        redirect(location + '?error=1');
    }
    if (payload.bytes.byteLength !== validation.size)
        redirect(location + '?error=1');
    // Check before uploading, then rely on the unique database index for
    // concurrent requests. Historical objects with unknown hashes remain
    // visible without claiming that their integrity has been established.
    const metadata = supabase as unknown as SupabaseClient;
    const preflight = await inspectFinancialAttachmentDuplicate(metadata as unknown as FinancialAttachmentDb, documentId, payload.sha256);
    if (preflight === 'unconfirmed')
        redirect(location + '?attachmentUnconfirmed=1');
    if (preflight === 'duplicate')
        redirect(location + '?duplicate=1');
    const path = user.id + '/' + randomUUID() + '.' + validation.extension;
    const storage = supabase.storage.from('admin-financial-attachments');
    // The storage SDK does not expose cancellation for this upload. A stalled or
    // lost reply must not publish the link, delete the object or replay the upload.
    const uploaded = await withRequestDeadline(20000, () => storage.upload(path, payload.bytes, { contentType: validation.mime, upsert: false })).catch(() => null);
    if (uploaded?.error === undefined)
        redirect(location + '?attachmentUnconfirmed=1');
    if (uploaded.error !== null)
        redirect(location + '?error=1');
    const attachment = {
        document_id: documentId, storage_path: path, original_name: safeUploadName(file.name),
        mime_type: validation.mime, size_bytes: validation.size, uploaded_by: user.id,
        sha256: payload.sha256,
    };
    const outcome = await confirmFinancialAttachment(metadata as unknown as FinancialAttachmentDb, attachment, () => metadata.from('admin_financial_attachments').insert(attachment));
    if (outcome === 'duplicate') {
        try {
            await withRequestDeadline(3500, () => storage.remove([path]));
        }
        catch { /* Earlier file remains intact. */ }
        redirect(location + '?duplicate=1');
    }
    if (outcome === 'unconfirmed')
        redirect(location + '?attachmentUnconfirmed=1');
    revalidatePath(officeFinancePath);
    revalidatePath(adminFinancePath);
    redirect(location);
}
