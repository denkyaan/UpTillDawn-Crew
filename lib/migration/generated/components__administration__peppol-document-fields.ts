// Generated from components/administration/peppol-document-fields.tsx by modern/scripts/generate-original-actions.mjs. Do not edit.
import "server-only"
import { peppolWriteStatus } from "@/lib/administration/peppol-write-scope";
import { confirmPlatformRow, PlatformOperationFailure } from "@/lib/administration/platform-operation-receipts";
import { adminFinancePath, canUseAdminFinance, financeWorkspacePath, invoiceWorkspacePath, officeFinancePath, wantsAdminFinance } from "@/lib/administration/finance-workspace";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { SupabaseClient } from "@supabase/supabase-js";
import { administrationPageAccess } from "@/lib/administration/page-access";
import { peppolVatCategories } from "@/lib/administration/peppol";
export async function saveReferences(form: FormData) {
    'use server';
    const access = await administrationPageAccess(), id = String(form.get('document_id') ?? '').toLowerCase();
    const adminTool = wantsAdminFinance(form), path = financeWorkspacePath(adminTool);
    if (adminTool && (!access.ok || !canUseAdminFinance(access.user)))
        redirect("/unauthorized");
    if (!access.ok || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id))
        redirect(path + '?error=1');
    const db = access.db as unknown as SupabaseClient;
    const status = await peppolWriteStatus(id, signal => db.from('admin_financial_documents')
        .select('id,status').eq('id', id).retry(false).abortSignal(signal).maybeSingle());
    if (!status || status === 'void' || (status !== 'draft' && !access.user.isAdmin && !access.user.isOwner))
        redirect(path + '?error=1');
    const buyer = String(form.get('buyer_reference') ?? '').trim(), order = String(form.get('order_reference') ?? '').trim(), date = String(form.get('delivery_date') ?? ''), country = String(form.get('delivery_country') ?? '').trim().toUpperCase();
    if (buyer.length > 200 || order.length > 200 || /[\u0000-\u001f]/.test(buyer + order) || (date && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date)) || (country && !/^[A-Z]{2}$/.test(country)))
        redirect(path + '?error=1');
    try {
        await confirmPlatformRow(id, (rowId, signal) => db.from('admin_financial_documents').update({ buyer_reference: buyer || null, order_reference: order || null, delivery_date: date || null, delivery_country: country || null }).eq('id', rowId).eq('status', status).select('id').retry(false).abortSignal(signal).maybeSingle());
    }
    catch (error) {
        if (error instanceof PlatformOperationFailure && error.kind === 'rejected')
            redirect(path + '?error=1');
        throw error;
    }
    revalidatePath(officeFinancePath);
    revalidatePath(adminFinancePath);
    revalidatePath(`${invoiceWorkspacePath(false)}/${id}/peppol`);
    revalidatePath(`${invoiceWorkspacePath(true)}/${id}/peppol`);
}
export async function saveLine(form: FormData) {
    'use server';
    const access = await administrationPageAccess(), id = String(form.get('line_id') ?? '').toLowerCase(), documentId = String(form.get('document_id') ?? '').toLowerCase();
    const adminTool = wantsAdminFinance(form), path = financeWorkspacePath(adminTool);
    if (adminTool && (!access.ok || !canUseAdminFinance(access.user)))
        redirect("/unauthorized");
    if (!access.ok || ![id, documentId].every(value => /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value)))
        redirect(path + '?error=1');
    const db = access.db as unknown as SupabaseClient, unit = String(form.get('unit_code') ?? 'C62'), category = String(form.get('vat_category') ?? ''), reason = String(form.get('vat_exemption_reason') ?? '').trim();
    if (!/^[A-Z0-9]{1,3}$/.test(unit) || (category && !(peppolVatCategories as readonly string[]).includes(category)) || reason.length > 500 || /[\u0000-\u001f]/.test(reason))
        redirect(path + '?error=1');
    const status = await peppolWriteStatus(documentId, signal => db.from('admin_financial_documents')
        .select('id,status').eq('id', documentId).retry(false).abortSignal(signal).maybeSingle());
    if (status !== 'draft')
        redirect(path + '?error=1');
    try {
        await confirmPlatformRow(id, (rowId, signal) => db.from('admin_financial_lines').update({ unit_code: unit, vat_category: category || null, vat_exemption_reason: reason || null }).eq('id', rowId).eq('document_id', documentId).select('id').retry(false).abortSignal(signal).maybeSingle());
    }
    catch (error) {
        if (error instanceof PlatformOperationFailure && error.kind === 'rejected')
            redirect(path + '?error=1');
        throw error;
    }
    revalidatePath(officeFinancePath);
    revalidatePath(adminFinancePath);
    revalidatePath(`${invoiceWorkspacePath(false)}/${documentId}/peppol`);
    revalidatePath(`${invoiceWorkspacePath(true)}/${documentId}/peppol`);
}
