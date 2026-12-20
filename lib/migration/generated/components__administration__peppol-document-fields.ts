// Generated from components/administration/peppol-document-fields.tsx by modern/scripts/generate-original-actions.mjs. Do not edit.
import "server-only"
import { peppolLineFields, peppolReferenceFields, peppolWriteStatus } from "@/lib/administration/peppol-write-scope";
import { confirmPlatformRow, PlatformOperationFailure } from "@/lib/administration/platform-operation-receipts";
import { adminFinancePath, canUseAdminFinance, financeWorkspacePath, invoiceWorkspacePath, officeFinancePath, wantsAdminFinance } from "@/lib/administration/finance-workspace";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { SupabaseClient } from "@supabase/supabase-js";
import { administrationPageAccess } from "@/lib/administration/page-access";
export async function saveReferences(form: FormData) {
    'use server';
    const access = await administrationPageAccess(), id = String(form.get('document_id') ?? '').toLowerCase();
    const adminTool = wantsAdminFinance(form), path = financeWorkspacePath(adminTool);
    if (adminTool && (!access.ok || !canUseAdminFinance(access.user)))
        redirect("/unauthorized");
    if (!access.ok || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id))
        redirect(path + '?error=1');
    const fields = peppolReferenceFields(form);
    if (!fields)
        redirect(path + '?error=1');
    const db = access.db as unknown as SupabaseClient;
    const status = await peppolWriteStatus(id, signal => db.from('admin_financial_documents')
        .select('id,status').eq('id', id).retry(false).abortSignal(signal).maybeSingle());
    if (!status || status === 'void' || (status !== 'draft' && !access.user.isAdmin && !access.user.isOwner))
        redirect(path + '?error=1');
    try {
        await confirmPlatformRow(id, (rowId, signal) => db.from('admin_financial_documents').update(fields).eq('id', rowId).eq('status', status).select('id').retry(false).abortSignal(signal).maybeSingle());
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
    const fields = peppolLineFields(form);
    if (!fields)
        redirect(path + '?error=1');
    const db = access.db as unknown as SupabaseClient;
    const status = await peppolWriteStatus(documentId, signal => db.from('admin_financial_documents')
        .select('id,status').eq('id', documentId).retry(false).abortSignal(signal).maybeSingle());
    if (status !== 'draft')
        redirect(path + '?error=1');
    try {
        await confirmPlatformRow(id, (rowId, signal) => db.from('admin_financial_lines').update(fields).eq('id', rowId).eq('document_id', documentId).select('id').retry(false).abortSignal(signal).maybeSingle());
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
