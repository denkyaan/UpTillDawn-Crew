// Generated from app/(app)/portals/administration/modules/artists/[id]/page.tsx by modern/scripts/generate-original-actions.mjs. Do not edit.
import "server-only"
import { confirmPlatformInsert, confirmPlatformRow } from "@/lib/administration/platform-operation-receipts";
import { withRequestDeadline } from "@/lib/request-deadline";
import { eventArtistFormEvent, eventArtistId, eventArtistWorkspacePath } from "@/lib/events/event-artist-workspace";
import { administrationPageAccess } from "@/lib/administration/page-access";
import { bookingDraftDetails, bookingFollowUpUpdate } from "@/lib/administration/booking-performance-time";
import { revalidatePath } from "next/cache";
import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/actions/auth";
const base = "/portals/administration/modules/artists";
async function access(adminEvent: string | null) {
    const pageAccess = await administrationPageAccess("effective");
    if (!pageAccess.ok) {
        if (pageAccess.status === 503)
            throw Error("Administration access temporarily unavailable");
        redirect(pageAccess.status === 401 ? "/login/administration" : "/portals");
    }
    if (adminEvent && !pageAccess.user.realIsAdmin && !pageAccess.user.isOwner)
        throw new Error("Admin event workspace required");
    return pageAccess.db;
}
export async function recordCommunication(form: FormData) {
    "use server";
    const adminEvent = eventArtistFormEvent(form);
    const db = await access(adminEvent);
    const id = eventArtistId(form.get("id"));
    const kind = String(form.get("kind") ?? "");
    const details = String(form.get("details") ?? "").trim();
    if (!id || !["email_sent", "reply_received", "follow_up"].includes(kind) || details.length < 3 || details.length > 1500)
        throw new Error("Invalid communication record");
    const bookingQuery = db.from("admin_artist_bookings").select("id,event_id,status,follow_up_at").eq("id", id);
    const { data: booking, error } = await withRequestDeadline(3500, signal => (adminEvent ? bookingQuery.eq("event_id", adminEvent) : bookingQuery).retry(false).abortSignal(signal).maybeSingle());
    if (error !== null)
        throw new Error("Booking could not be loaded");
    if (booking?.id !== id || adminEvent && booking.event_id !== adminEvent)
        notFound();
    const receipt = await confirmPlatformInsert((noteId, signal) => db.from("admin_artist_booking_communications").insert({
        id: noteId, booking_id: id, kind, details
    }).select("id").retry(false).abortSignal(signal).maybeSingle());
    const returnTo = adminEvent ? eventArtistWorkspacePath(adminEvent, { view: "booking", bookingId: id }) : `${base}/${id}`;
    let reminderUnconfirmed = false;
    // Do not clear a newly scheduled reminder from another editor.
    if (kind === "follow_up" && booking.follow_up_at && ["enquiry", "negotiating"].includes(booking.status)) {
        const clear = db.from("admin_artist_bookings").update({ follow_up_at: null, updated_at: new Date().toISOString() })
            .eq("id", id).eq("follow_up_at", booking.follow_up_at).in("status", ["enquiry", "negotiating"]);
        const clearReply = await withRequestDeadline(3500, signal => (adminEvent ? clear.eq("event_id", adminEvent) : clear).retry(false).abortSignal(signal).select("id,follow_up_at").maybeSingle()).catch(() => null);
        reminderUnconfirmed = clearReply?.error !== null || clearReply.data?.id !== id || clearReply.data.follow_up_at !== null;
    }
    revalidatePath(base);
    revalidatePath(`${base}/${id}`);
    redirect(returnTo + (adminEvent ? "&" : "?") + "communicationSaved=" + receipt + (reminderUnconfirmed ? "&reminderUnconfirmed=1" : ""));
}
export async function updateBooking(form: FormData) {
    "use server";
    const adminEvent = eventArtistFormEvent(form);
    const db = await access(adminEvent);
    const operator = await getCurrentUser();
    const id = eventArtistId(form.get("id"));
    const status = String(form.get("status") ?? "");
    const rider_notes = String(form.get("rider_notes") ?? "").trim();
    const internal_notes = String(form.get("internal_notes") ?? "").trim();
    if (!id || !["enquiry", "negotiating", "confirmed", "cancelled"].includes(status) || rider_notes.length > 5000 || internal_notes.length > 5000)
        throw new Error("Invalid booking update");
    const edit = bookingDraftDetails(form);
    if (edit === undefined)
        throw new Error("Invalid booking details");
    const bookingQuery = db.from("admin_artist_bookings").select("id,event_id,status,internal_notes,agency_contact_id,performance_at,fee_amount,updated_at,follow_up_at").eq("id", id);
    const { data: booking, error: readError } = await withRequestDeadline(3500, signal => (adminEvent ? bookingQuery.eq("event_id", adminEvent) : bookingQuery).abortSignal(signal).maybeSingle());
    if (readError)
        throw new Error("Booking could not be loaded");
    if (booking?.id !== id || adminEvent && booking.event_id !== adminEvent)
        notFound();
    const transitions: Record<string, string[]> = { enquiry: ["enquiry", "negotiating", "cancelled"], negotiating: ["negotiating", "confirmed", "cancelled"], confirmed: ["confirmed", "cancelled"], cancelled: ["cancelled"] };
    if (status !== booking.status && (["confirmed", "cancelled"].includes(status) || ["confirmed", "cancelled"].includes(booking.status)) && !operator?.realIsAdmin && !operator?.isOwner)
        throw new Error("Admin required");
    if (!transitions[booking.status]?.includes(status))
        throw new Error("Invalid booking status transition");
    if (edit && (!["enquiry", "negotiating"].includes(booking.status) || edit.revision !== booking.updated_at))
        throw new Error("Booking was already finalized or edited");
    const followUp = bookingFollowUpUpdate(form.get("follow_up_at"), booking.follow_up_at, Date.now(), ["confirmed", "cancelled"].includes(status));
    if (!followUp)
        throw new Error("Invalid follow-up date");
    const details = edit?.values ?? booking;
    const confirming = status === "confirmed" && booking.status !== "confirmed";
    if (confirming && (!details.agency_contact_id || !details.performance_at || details.fee_amount === null || !booking.updated_at))
        throw new Error("Complete the agency, performance date and agreed fee before confirming");
    if (details.agency_contact_id && (confirming || edit && details.agency_contact_id !== booking.agency_contact_id)) {
        const { data: agency, error: agencyError } = await withRequestDeadline(3500, signal => db.from("admin_counterparties").select("id,email,kind").eq("id", details.agency_contact_id!).retry(false).abortSignal(signal).maybeSingle());
        if (agencyError || agency?.id !== details.agency_contact_id || !["supplier", "both"].includes(agency.kind) || confirming && (!agency.email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(agency.email)))
            throw new Error("A valid agency is required");
    }
    const history = (booking.internal_notes ?? "").split("\n").filter(line => /^\[\d{4}-\d{2}-\d{2}T.*\] \[(email_sent|reply_received|follow_up)\] \[[0-9a-f-]{36}\] /.test(line));
    const notes = [internal_notes, ...history].filter(Boolean).join("\n");
    let updateQuery = db.from("admin_artist_bookings").update({ ...edit?.values, status, rider_notes: rider_notes || null, internal_notes: notes || null, ...followUp, updated_at: new Date().toISOString() }).eq("id", id).eq("status", booking.status);
    if (adminEvent)
        updateQuery = updateQuery.eq("event_id", adminEvent);
    if (edit || confirming)
        updateQuery = updateQuery.eq("updated_at", edit?.revision ?? booking.updated_at);
    else if ("follow_up_at" in followUp && !["confirmed", "cancelled"].includes(status))
        updateQuery = booking.follow_up_at === null ? updateQuery.is("follow_up_at", null) : updateQuery.eq("follow_up_at", booking.follow_up_at);
    await confirmPlatformRow(id, (_rowId, signal) => (booking.internal_notes === null ? updateQuery.is("internal_notes", null) : updateQuery.eq("internal_notes", booking.internal_notes))
        .select("id").retry(false).abortSignal(signal).maybeSingle());
    revalidatePath(base);
    revalidatePath(`${base}/${id}`);
    redirect(adminEvent ? eventArtistWorkspacePath(adminEvent, { view: "booking", bookingId: id }) : edit ? `${base}/${id}` : base);
}
