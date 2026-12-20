// Generated from components/administration/inventory-receipts.tsx by modern/scripts/generate-original-actions.mjs. Do not edit.
import "server-only"
import type { SupabaseClient } from "@supabase/supabase-js";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { administrationAccess } from "@/lib/administration/access";
import { inventoryPurchaseFields } from "@/lib/administration/inventory-purchase-input";
import { confirmInventoryPurchase } from "@/lib/administration/inventory-purchase-receipt";
export async function receive(form: FormData) {
    'use server';
    const access = await administrationAccess();
    if (!access.ok && access.status === 503)
        throw Error('Administration access temporarily unavailable');
    if (!access.ok || !access.user.realIsAdmin)
        redirect('/portals');
    const fields = inventoryPurchaseFields(form);
    await confirmInventoryPurchase(() => (access.db as unknown as SupabaseClient).rpc('upt_receive_invoice_inventory', fields));
    revalidatePath('/portals/administration/modules/inventory');
    revalidatePath('/admin/management/inventory');
}
