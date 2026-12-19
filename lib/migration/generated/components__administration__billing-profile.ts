// Generated from components/administration/billing-profile.tsx by modern/scripts/generate-original-actions.mjs. Do not edit.
import "server-only"
import { confirmBillingProfile, readBillingRevision } from "@/lib/administration/billing-profile-receipt";
import { PlatformOperationFailure } from "@/lib/administration/platform-operation-receipts";
import { adminBillingPath, billingWorkspacePath, canUseAdminFinance, officeBillingPath, wantsAdminFinance } from "@/lib/administration/finance-workspace";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { SupabaseClient } from "@supabase/supabase-js";
import { administrationPageAccess } from "@/lib/administration/page-access";
import { billingParty, billingFields } from "@/lib/administration/peppol-server";
import { peppolPartyIssues, normalizeEnterprise } from "@/lib/administration/peppol";
export async function save(form: FormData) {
    'use server';
    const access = await administrationPageAccess();
    const adminTool = wantsAdminFinance(form), path = billingWorkspacePath(adminTool);
    if (adminTool && (!access.ok || !canUseAdminFinance(access.user)))
        redirect("/unauthorized");
    if (!access.ok)
        redirect(path + '?billing=error');
    const db = access.db as unknown as SupabaseClient;
    const values = Object.fromEntries(billingFields.map(key => [key, String(form.get(key) ?? '').trim()]));
    if (Object.values(values).some(value => value.length > 300 || /[\u0000-\u001f]/.test(value)))
        redirect(path + '?billing=error');
    values.country_code = values.country_code.toUpperCase();
    values.enterprise_number = normalizeEnterprise(values.enterprise_number, values.country_code);
    values.vat_number = values.vat_number.replace(/[.\s-]/g, '').toUpperCase();
    values.iban = values.iban.replace(/\s/g, '').toUpperCase();
    const existing = await readBillingRevision(signal => db.from('admin_billing_profile')
        .select('singleton,updated_at').eq('singleton', true).abortSignal(signal).maybeSingle().retry(false));
    if ((existing?.updated_at ?? '') !== String(form.get('version') ?? ''))
        redirect(path + '?billing=error');
    try {
        await confirmBillingProfile(signal => (existing ?
            db.from('admin_billing_profile').update(values).eq('singleton', true).eq('updated_at', existing.updated_at) :
            db.from('admin_billing_profile').insert({ ...values, singleton: true }))
            .select('singleton').retry(false).abortSignal(signal));
    }
    catch (error) {
        if (error instanceof PlatformOperationFailure && error.kind === 'unknown')
            throw error;
        redirect(path + '?billing=error');
    }
    revalidatePath(officeBillingPath);
    revalidatePath(adminBillingPath);
}
export async function approve(form: FormData) {
    'use server';
    const access = await administrationPageAccess();
    const adminTool = wantsAdminFinance(form), path = billingWorkspacePath(adminTool);
    if (adminTool && (!access.ok || !canUseAdminFinance(access.user)))
        redirect("/unauthorized");
    if (!access.ok || (!access.user.isAdmin && !access.user.isOwner))
        redirect(path + '?billing=error');
    const db = access.db as unknown as SupabaseClient;
    const profile = await readBillingRevision(signal => db.from('admin_billing_profile')
        .select('*').eq('singleton', true).abortSignal(signal).maybeSingle().retry(false));
    if (!profile || profile.updated_at !== form.get('version') || peppolPartyIssues(billingParty(profile), 'seller').length)
        redirect(path + '?billing=error');
    try {
        await confirmBillingProfile(signal => db.from('admin_billing_profile').update({ approved_by: access.user.id, approved_at: new Date().toISOString() })
            .eq('singleton', true).eq('updated_at', profile.updated_at).select('singleton').retry(false).abortSignal(signal));
    }
    catch (error) {
        if (error instanceof PlatformOperationFailure && error.kind === 'unknown')
            throw error;
        redirect(path + '?billing=error');
    }
    revalidatePath(officeBillingPath);
    revalidatePath(adminBillingPath);
}
