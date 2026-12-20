// Generated from app/(app)/portals/administration/modules/artists/[id]/agreement/page.tsx by modern/scripts/generate-original-actions.mjs. Do not edit.
import "server-only"
import { artistAgreementWriteReceipt } from "@/lib/administration/artist-agreement-write-receipt";
import { completeArtistAgreementTerms, confirmedArtistSnapshotSources, parseArtistAgreementTerms, artistAgreementField } from "@/lib/administration/artist-agreement-snapshot";
import { isBookingNotesStatus } from "@/lib/administration/booking-notes-status";
import { requestQueryOnce, withRequestDeadline } from "@/lib/request-deadline";
import { eventArtistFormEvent, eventArtistId, eventArtistWorkspacePath } from "@/lib/events/event-artist-workspace";
import { revalidatePath } from "next/cache";
import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/actions/auth";
import { createClient } from "@/lib/supabase/crew-server";
import { canOpenPortal, isPortalAssignment, type PortalAssignment } from "@/lib/portal-access";
import { refreshContractSigningStatus } from "@/lib/administration/contract-signing-refresh";
import { createApprovedArtistVersionVerifier, type ApprovedArtistVersionReader } from "@/lib/administration/contract-approval-verifier";
async function verifiedAdminEvent(form: FormData, db: Awaited<ReturnType<typeof createClient>>, user: NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>, bookingId: string, signal?: AbortSignal) {
    const event = eventArtistFormEvent(form);
    if (!event)
        return null;
    if (!user.realIsAdmin && !user.isOwner)
        throw new Error("Admin event workspace required");
    const query = db.from("admin_artist_bookings").select("id,event_id").eq("id", bookingId).eq("event_id", event);
    const { data, error } = await (signal ? query.retry(false).abortSignal(signal) : query).maybeSingle();
    signal?.throwIfAborted();
    if (error !== null)
        throw new Error("Agreement unavailable");
    if (data?.id !== bookingId || data.event_id !== event)
        throw new Error("Booking not found in this event");
    return event;
}
export async function saveTerms(form: FormData) {
    "use server";
    const terms = parseArtistAgreementTerms(form);
    if (!terms.ok) {
        if (terms.reason === "booking")
            notFound();
        if (terms.reason === "revision")
            throw Error("Agreement terms revision required");
        if (terms.reason === "length")
            throw Error("Agreement condition is too long");
        throw Error("Agreement conditions must be submitted as text");
    }
    const { id, revision, values } = terms;
    const { db, adminEvent } = await withRequestDeadline(7000, async (signal) => {
        const user = await getCurrentUser();
        signal.throwIfAborted();
        if (!user)
            redirect("/login");
        if ((!user.approved || user.account_blocked) && !user.isOwner)
            redirect("/portals");
        const db = await createClient();
        signal.throwIfAborted();
        if (!user.isAdmin && !user.isOwner) {
            const { data, error } = await db.rpc("upt_my_portal_assignments").retry(false).abortSignal(signal);
            signal.throwIfAborted();
            const grants: unknown = data;
            if (error || !Array.isArray(grants) || !grants.every(isPortalAssignment))
                throw Error("Administration access temporarily unavailable");
            if (!canOpenPortal("administration", grants, { approved: user.approved, blocked: Boolean(user.account_blocked) }))
                redirect("/portals");
        }
        return { db, adminEvent: await verifiedAdminEvent(form, db, user, id, signal) };
    });
    const reply = await withRequestDeadline(6000, signal => {
        const update = db.from("admin_artist_bookings").update({ ...values, updated_at: new Date(Math.max(Date.now(), revision.instant + 1)).toISOString() })
            .eq("id", id).eq("updated_at", revision.value).in("status", ["enquiry", "negotiating"]);
        return (adminEvent ? update.eq("event_id", adminEvent) : update).select("id").retry(false).abortSignal(signal).maybeSingle();
    });
    const receipt = artistAgreementWriteReceipt(reply, () => reply.data?.id === id, data => data === null);
    if (receipt === "unconfirmed")
        throw new Error("Agreement terms save was not confirmed; check the current terms before retrying");
    if (receipt === "rejected")
        throw new Error("Agreement terms cannot be changed for this booking");
    revalidatePath(base + "/" + id + "/agreement");
    redirect(adminEvent ? eventArtistWorkspacePath(adminEvent, { view: "agreement", bookingId: id }) : base + "/" + id + "/agreement");
}
export async function snapshotAgreement(form: FormData) {
    "use server";
    const id = (artistAgreementField(form, "id") ?? "");
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))
        notFound();
    const { db, adminEvent, nextVersion, snapshot } = await withRequestDeadline(7000, async (signal) => {
        const user = await getCurrentUser();
        signal.throwIfAborted();
        if (!user)
            redirect("/login");
        if ((!user.approved || user.account_blocked) && !user.isOwner)
            redirect("/portals");
        const db = await createClient();
        signal.throwIfAborted();
        if (!user.isAdmin && !user.isOwner) {
            const { data, error } = await db.rpc("upt_my_portal_assignments").retry(false).abortSignal(signal);
            signal.throwIfAborted();
            if (error)
                throw Error("Administration access temporarily unavailable");
            if (!canOpenPortal("administration", (data ?? []) as PortalAssignment[], { approved: user.approved, blocked: Boolean(user.account_blocked) }))
                redirect("/portals");
        }
        const adminEvent = await verifiedAdminEvent(form, db, user, id, signal);
        const bookingQuery = db.from("admin_artist_bookings").select("id,artist_name,status,event_id,agency_contact_id,performance_at,fee_amount,currency,rider_notes,agreement_payment_terms,agreement_cancellation_terms,agreement_liability_terms,agreement_governing_law").eq("id", id);
        const { data: booking, error } = await (adminEvent ? bookingQuery.eq("event_id", adminEvent) : bookingQuery).retry(false).abortSignal(signal).single();
        signal.throwIfAborted();
        if (error !== null || booking?.id !== id || (adminEvent && booking.event_id !== adminEvent) || !isBookingNotesStatus(booking.status) || booking.status === "cancelled")
            throw new Error("Agreement unavailable");
        if (!completeArtistAgreementTerms(booking))
            throw new Error("Complete agreement terms first");
        const [agency, event, latest] = await Promise.all([
            db.from("admin_counterparties").select("id,name,email").eq("id", booking.agency_contact_id!).retry(false).abortSignal(signal).maybeSingle(),
            db.from("events").select("id,name,start_at").eq("id", booking.event_id!).retry(false).abortSignal(signal).maybeSingle(),
            db.from("admin_artist_agreement_versions").select("booking_id,version_number").eq("booking_id", id).order("version_number", { ascending: false }).limit(1).retry(false).abortSignal(signal).maybeSingle(),
        ]);
        signal.throwIfAborted();
        const confirmed = confirmedArtistSnapshotSources(booking, agency, event, latest);
        if (!confirmed)
            throw new Error("Unable to verify the contract parties, event dates or previous version");
        const snapshot = { ...booking, ...confirmed.fields };
        return { db, adminEvent, nextVersion: confirmed.version, snapshot };
    });
    const reply = await withRequestDeadline(7000, signal => db.from("admin_artist_agreement_versions")
        .insert({ booking_id: id, version_number: nextVersion, snapshot }).select("id,booking_id,version_number").retry(false).abortSignal(signal).maybeSingle());
    const created = reply.data;
    const receipt = artistAgreementWriteReceipt(reply, () => !!created && !!eventArtistId(created.id) &&
        created.booking_id === id && created.version_number === nextVersion);
    if (receipt === "unconfirmed")
        throw new Error("Agreement save was not confirmed; check the versions before retrying");
    if (receipt === "rejected")
        throw new Error("Agreement version could not be saved");
    revalidatePath(base + "/" + id + "/agreement");
    redirect(adminEvent ? eventArtistWorkspacePath(adminEvent, { view: "agreement", bookingId: id }) : base + "/" + id + "/agreement");
}
export async function approveAgreement(form: FormData) {
    "use server";
    const id = (artistAgreementField(form, "id") ?? "");
    const versionId = (artistAgreementField(form, "version_id") ?? "");
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!uuid.test(id) || !uuid.test(versionId))
        notFound();
    const { db, user, adminEvent } = await withRequestDeadline(7000, async (signal) => {
        const user = await getCurrentUser();
        signal.throwIfAborted();
        if (!user)
            redirect("/login");
        if (!user.realIsAdmin && !user.isOwner)
            redirect("/portals");
        if ((!user.approved || user.account_blocked) && !user.isOwner)
            redirect("/portals");
        const db = await createClient();
        signal.throwIfAborted();
        if (!user.isAdmin && !user.isOwner) {
            const { data, error } = await db.rpc("upt_my_portal_assignments").retry(false).abortSignal(signal);
            signal.throwIfAborted();
            if (error)
                throw Error("Administration access temporarily unavailable");
            if (!canOpenPortal("administration", (data ?? []) as PortalAssignment[], { approved: user.approved, blocked: Boolean(user.account_blocked) }))
                redirect("/portals");
        }
        const adminEvent = await verifiedAdminEvent(form, db, user, id, signal);
        const { data: version, error: readError } = await db.from("admin_artist_agreement_versions").select("id,created_by,approved_at").eq("id", versionId).eq("booking_id", id).retry(false).abortSignal(signal).maybeSingle();
        signal.throwIfAborted();
        if (readError !== null)
            throw new Error("Agreement unavailable");
        if (version?.id !== versionId || !version.created_by || version.approved_at || version.created_by === user.id)
            throw new Error("Approval requires a different authorized user");
        return { db, user, adminEvent };
    });
    const { data, error } = await withRequestDeadline(7000, signal => db.from("admin_artist_agreement_versions")
        .update({ approved_by: user.id, approved_at: new Date().toISOString() }).eq("id", versionId).eq("booking_id", id)
        .is("approved_at", null).select("id").retry(false).abortSignal(signal).maybeSingle());
    if (error !== null || data?.id !== versionId)
        throw new Error("Agreement approval was not confirmed");
    revalidatePath(base + "/" + id + "/agreement");
    redirect(adminEvent ? eventArtistWorkspacePath(adminEvent, { view: "agreement", bookingId: id }) : base + "/" + id + "/agreement");
}
export async function prepareSignature(form: FormData) {
    "use server";
    const id = (artistAgreementField(form, "id") ?? "");
    const versionId = (artistAgreementField(form, "version_id") ?? "");
    const email = (artistAgreementField(form, "recipient_email") ?? "").trim().toLowerCase();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(versionId))
        notFound();
    if (email.length > 320 || !email.match(/^[^\s@]+@[^\s@]+\.[^\s@]+$/))
        throw new Error("Invalid recipient email");
    const { db, adminEvent } = await withRequestDeadline(7000, async (signal) => {
        const user = await getCurrentUser();
        signal.throwIfAborted();
        if (!user)
            redirect("/login");
        if ((!user.approved || user.account_blocked) && !user.isOwner)
            redirect("/portals");
        const db = await createClient();
        signal.throwIfAborted();
        if (!user.isAdmin && !user.isOwner) {
            const { data, error } = await db.rpc("upt_my_portal_assignments").retry(false).abortSignal(signal);
            signal.throwIfAborted();
            if (error)
                throw Error("Administration access temporarily unavailable");
            if (!canOpenPortal("administration", (data ?? []) as PortalAssignment[], { approved: user.approved, blocked: Boolean(user.account_blocked) }))
                redirect("/portals");
        }
        const adminEvent = await verifiedAdminEvent(form, db, user, id, signal);
        const { data: version, error: versionError } = await db.from("admin_artist_agreement_versions").select("id,version_number,approved_at").eq("id", versionId).eq("booking_id", id).retry(false).abortSignal(signal).maybeSingle();
        signal.throwIfAborted();
        if (versionError !== null || version?.id !== versionId || !version.approved_at || !Number.isSafeInteger(version.version_number) || version.version_number < 1)
            throw new Error("Approved agreement version required");
        const approvalVerified = await createApprovedArtistVersionVerifier(db as unknown as ApprovedArtistVersionReader, signal)({ documentType: "artist", documentId: versionId, version: version.version_number, approvedAt: version.approved_at });
        signal.throwIfAborted();
        if (!approvalVerified)
            throw new Error("Approved agreement version verification failed");
        const bookingQuery = db.from("admin_artist_bookings").select("id,event_id,agency_contact_id,status").eq("id", id);
        const { data: booking, error: bookingError } = await (adminEvent ? bookingQuery.eq("event_id", adminEvent) : bookingQuery).retry(false).abortSignal(signal).maybeSingle();
        signal.throwIfAborted();
        const agencyId = eventArtistId(booking?.agency_contact_id);
        if (bookingError !== null || booking?.id !== id || (adminEvent && booking.event_id !== adminEvent) || !agencyId ||
            !["enquiry", "negotiating", "confirmed"].includes(booking.status))
            throw new Error("Booking unavailable");
        const { data: agency, error: agencyError } = await db.from("admin_counterparties").select("id,email").eq("id", agencyId).retry(false).abortSignal(signal).maybeSingle();
        signal.throwIfAborted();
        if (agencyError !== null)
            throw new Error("Agency contact lookup failed");
        if (agency?.id !== agencyId || typeof agency.email !== "string" || agency.email.trim().toLowerCase() !== email)
            throw new Error("Agency email mismatch");
        return { db, adminEvent };
    });
    const { data: created, error } = await withRequestDeadline(7000, signal => db.from("admin_artist_agreement_signature_requests")
        .insert({ agreement_version_id: versionId, recipient_email: email })
        .select("id,agreement_version_id,recipient_email,status").retry(false).abortSignal(signal).maybeSingle());
    if (error !== null || !eventArtistId(created?.id) || created?.agreement_version_id !== versionId || created.recipient_email !== email || created.status !== "prepared")
        throw new Error("Unable to prepare signature");
    revalidatePath(base + "/" + id + "/agreement");
    redirect(adminEvent ? eventArtistWorkspacePath(adminEvent, { view: "agreement", bookingId: id }) : base + "/" + id + "/agreement");
}
export async function cancelSignaturePreparation(form: FormData) {
    "use server";
    const id = (artistAgreementField(form, "id") ?? "");
    const requestId = (artistAgreementField(form, "request_id") ?? "");
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestId))
        notFound();
    const { db, adminEvent } = await withRequestDeadline(7000, async (signal) => {
        const user = await getCurrentUser();
        signal.throwIfAborted();
        if (!user)
            redirect("/login");
        if ((!user.approved || user.account_blocked) && !user.isOwner)
            redirect("/portals");
        const db = await createClient();
        signal.throwIfAborted();
        if (!user.isAdmin && !user.isOwner) {
            const { data, error } = await db.rpc("upt_my_portal_assignments").retry(false).abortSignal(signal);
            signal.throwIfAborted();
            if (error)
                throw Error("Administration access temporarily unavailable");
            if (!canOpenPortal("administration", (data ?? []) as PortalAssignment[], { approved: user.approved, blocked: Boolean(user.account_blocked) }))
                redirect("/portals");
        }
        const adminEvent = await verifiedAdminEvent(form, db, user, id, signal);
        const { data: request, error: requestError } = await db.from("admin_artist_agreement_signature_requests").select("id,agreement_version_id,status").eq("id", requestId).retry(false).abortSignal(signal).maybeSingle();
        signal.throwIfAborted();
        if (requestError !== null || request?.id !== requestId || request.status !== "prepared")
            throw new Error("Preparation unavailable");
        const { data: version, error: versionError } = await db.from("admin_artist_agreement_versions").select("id").eq("id", request.agreement_version_id).eq("booking_id", id).retry(false).abortSignal(signal).maybeSingle();
        signal.throwIfAborted();
        if (versionError !== null)
            throw new Error("Preparation version lookup failed");
        if (version?.id !== request.agreement_version_id)
            notFound();
        return { db, adminEvent };
    });
    const { data, error } = await withRequestDeadline(7000, signal => requestQueryOnce(db.rpc("upt_cancel_artist_signature_preparation", { p_request_id: requestId }), signal));
    if (error !== null || data !== true)
        throw new Error("Cancellation was not confirmed");
    revalidatePath(base + "/" + id + "/agreement");
    redirect(adminEvent ? eventArtistWorkspacePath(adminEvent, { view: "agreement", bookingId: id }) : base + "/" + id + "/agreement");
}
export async function refreshSigning(form: FormData) {
    "use server";
    const bookingId = (artistAgreementField(form, "booking_id") ?? "");
    const versionId = (artistAgreementField(form, "version_id") ?? "");
    const version = Number(artistAgreementField(form, "version"));
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!uuid.test(bookingId) || !uuid.test(versionId) || !Number.isSafeInteger(version) || version < 1)
        notFound();
    return withRequestDeadline(7000, async (signal) => {
        const user = await getCurrentUser();
        signal.throwIfAborted();
        if (!user)
            redirect("/login");
        if ((!user.approved || user.account_blocked) && !user.isOwner)
            redirect("/portals");
        const db = await createClient();
        signal.throwIfAborted();
        if (!user.isAdmin && !user.isOwner) {
            const { data, error } = await db.rpc("upt_my_portal_assignments").retry(false).abortSignal(signal);
            signal.throwIfAborted();
            if (error)
                throw Error("Administration access temporarily unavailable");
            if (!canOpenPortal("administration", (data ?? []) as PortalAssignment[], { approved: user.approved, blocked: Boolean(user.account_blocked) }))
                redirect("/portals");
        }
        await verifiedAdminEvent(form, db, user, bookingId, signal);
        const { data: approved, error: approvalError } = await db.from("admin_artist_agreement_versions").select("id")
            .eq("id", versionId).eq("booking_id", bookingId).eq("version_number", version)
            .not("approved_at", "is", null).retry(false).abortSignal(signal).maybeSingle();
        signal.throwIfAborted();
        if (approvalError || approved?.id !== versionId)
            throw new Error("Approved agreement version required");
        const result = await refreshContractSigningStatus({ documentType: "artist", documentId: versionId, version }, signal);
        return { bookingId, versionId, version, ...result };
    });
}
const base = "/portals/administration/modules/artists";
