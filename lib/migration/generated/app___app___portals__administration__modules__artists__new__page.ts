// Generated from app/(app)/portals/administration/modules/artists/new/page.tsx by modern/scripts/generate-original-actions.mjs. Do not edit.
import "server-only"
import { withRequestDeadline } from "@/lib/request-deadline";
import { administrationPageAccess } from "@/lib/administration/page-access";
import { adminArtistRegisterPath, adminContractRegisterPath, eventArtistFormEvent, eventArtistId, eventArtistWorkspacePath, wantsAdminArtistRegister } from "@/lib/events/event-artist-workspace";
import { confirmPlatformInsert, PlatformOperationFailure } from "@/lib/administration/platform-operation-receipts";
import { bookingPerformanceTime } from "@/lib/administration/booking-performance-time";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
const path = "/portals/administration/modules/artists";
async function authorizedDb(adminEvent: string | null, adminTool = false) {
    const access = await administrationPageAccess("effective");
    if (!access.ok) {
        if (access.status === 503)
            throw Error("Administration access temporarily unavailable");
        redirect(adminTool ? (access.status === 401 ? "/login" : "/unauthorized") : (access.status === 401 ? "/login/administration" : "/portals"));
    }
    if (adminTool && (access.user.role !== "admin" || access.user.account_blocked || (!access.user.isOwner && (!access.user.realIsAdmin || !access.user.approved))))
        redirect("/unauthorized");
    if (adminEvent && !access.user.realIsAdmin && !access.user.isOwner)
        throw new Error("Admin event workspace required");
    return access.db;
}
export async function createBooking(form: FormData) {
    "use server";
    const adminEvent = eventArtistFormEvent(form);
    const adminTool = wantsAdminArtistRegister(form);
    const db = await authorizedDb(adminEvent, adminTool);
    const artist_name = String(form.get("artist_name") ?? "").trim();
    const event_id = eventArtistId(form.get("event_id"));
    if (!event_id || adminEvent && adminEvent !== event_id)
        throw new Error("Event unavailable");
    const agencyInput = form.get("agency_contact_id");
    const agency_contact_id = eventArtistId(agencyInput);
    const rider_notes = String(form.get("rider_notes") ?? "").trim();
    const internal_notes = String(form.get("internal_notes") ?? "").trim();
    const rawFee = String(form.get("fee_amount") ?? "").trim();
    const fee_amount = rawFee === "" ? null : Number(rawFee);
    const performance = String(form.get("performance_at") ?? "");
    const performanceDate = bookingPerformanceTime(performance);
    if (!artist_name || artist_name.length > 180 || rider_notes.length > 5000 || internal_notes.length > 5000 || (agencyInput !== null && agencyInput !== "" && !agency_contact_id) || fee_amount !== null && (!Number.isFinite(fee_amount) || fee_amount < 0 || fee_amount > 999999999) || performanceDate === undefined)
        throw new Error("Invalid booking details");
    const { data: event, error: eventError } = await withRequestDeadline(3500, signal => db.from("events").select("id").eq("id", event_id).retry(false).abortSignal(signal).maybeSingle());
    if (eventError || event?.id !== event_id)
        throw new Error("Event unavailable");
    if (agency_contact_id) {
        const { data: agency, error: agencyError } = await withRequestDeadline(3500, signal => db.from("admin_counterparties").select("id,kind").eq("id", agency_contact_id).retry(false).abortSignal(signal).maybeSingle());
        if (agencyError || agency?.id !== agency_contact_id || !["supplier", "both"].includes(agency.kind))
            throw new Error("Agency unavailable");
    }
    let booking: string;
    try {
        booking = await confirmPlatformInsert((id, signal) => db.from("admin_artist_bookings").insert({
            id, artist_name, event_id, agency_contact_id,
            fee_amount, performance_at: performanceDate,
            rider_notes: rider_notes || null, internal_notes: internal_notes || null,
            status: "enquiry", currency: "EUR"
        }).select("id").retry(false).abortSignal(signal).maybeSingle());
    }
    catch (error) {
        if (error instanceof PlatformOperationFailure && error.kind === "unknown")
            throw error;
        throw new Error("Booking could not be saved");
    }
    revalidatePath(path);
    revalidatePath("/portals/administration/modules/contracts");
    revalidatePath(adminArtistRegisterPath);
    revalidatePath(adminContractRegisterPath);
    if (adminEvent)
        redirect(eventArtistWorkspacePath(adminEvent, { view: "agreement", bookingId: booking }));
    if (adminTool)
        redirect(form.get("contract_context") === "1" ? eventArtistWorkspacePath(event_id, { view: "agreement", bookingId: booking }) : adminArtistRegisterPath);
    if (form.get("contract_context") === "1")
        redirect(path + "/" + booking + "/agreement");
    redirect(path);
}
