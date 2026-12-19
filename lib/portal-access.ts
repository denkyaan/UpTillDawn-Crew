/**
 * V2.1 portal authorization model.
 * This is a presentation helper only: database RLS/RPC remains authoritative.
 * Never derive assignments from user-editable JWT metadata.
 */
export const PORTALS = ["events", "promotion", "administration"] as const
export type Portal = (typeof PORTALS)[number]
export type PortalRole = "event_staff" | "event_responsible" | "promoter" | "administrative_staff" | "admin"
export type PortalAssignment = {
  portal: Portal
  role: PortalRole
  approved: boolean
  revoked_at: string | null
}

const allowedRoles: Readonly<Record<Portal, readonly PortalRole[]>> = {
  events: ["event_staff", "event_responsible", "admin"],
  promotion: ["promoter", "admin"],
  administration: ["administrative_staff", "admin"],
}

/** A missing or malformed signed record is not an authoritative empty grant list. */
export function isPortalAssignment(value:unknown):value is PortalAssignment {
  if(!value||typeof value!=="object"||Array.isArray(value))return false
  const row=value as Partial<PortalAssignment>
  return PORTALS.some(portal=>portal===row.portal)&&
    Object.values(allowedRoles).some(roles=>roles.some(role=>role===row.role))&&
    typeof row.approved==="boolean"&&(row.revoked_at===null||typeof row.revoked_at==="string")
}

export function accessiblePortals(
  assignments: readonly PortalAssignment[],
  account: { approved: boolean; blocked: boolean },
): Portal[] {
  if (!account.approved || account.blocked) return []
  return PORTALS.filter(portal =>
    assignments.some(assignment =>
      assignment.portal === portal &&
      assignment.approved &&
      assignment.revoked_at === null &&
      allowedRoles[portal].includes(assignment.role),
    ),
  )
}

export function canOpenPortal(
  portal: string,
  assignments: readonly PortalAssignment[],
  account: { approved: boolean; blocked: boolean },
): portal is Portal {
  return accessiblePortals(assignments, account).some(value => value === portal)
}

/** Accept only same-origin relative paths for notification destinations. */
export function safeNotificationPath(value: unknown): string {
  if (typeof value !== "string" || !value.startsWith("/") ||
      value.startsWith("//") || value.includes("\\") ||
      /[\u0000-\u001f\u007f]/.test(value)) return "/notifications"
  const rawPath = value.split(/[?#]/, 1)[0]
  if (/%(?:2e|2f|5c|0[0-9a-f]|1[0-9a-f]|7f|25(?:2e|2f|5c|0[0-9a-f]|1[0-9a-f]|7f))/i.test(rawPath) ||
      rawPath.split("/").includes("..")) return "/notifications"
  let url: URL
  try { url = new URL(value, "https://uptilldawn.local") }
  catch { return "/notifications" }
  if (url.origin !== "https://uptilldawn.local") return "/notifications"
  const normalizedPath = rawPath.replace(/\/\.\//g, "/").replace(/\/\.$/, "/")
  if (normalizedPath !== url.pathname) return "/notifications"
  return url.pathname + url.search + url.hash
}

const promotionRoot = "/portals/promotion"
const promotionNotificationRoutes = new Set([
  promotionRoot,
  ...["chats", "help", "notifications", "profile", "staff", "sync", "tasks"]
    .map(page => `${promotionRoot}/${page}`),
])

/** A promotion notification can only open an existing page in its own portal. */
export function promotionNotificationHref(value: unknown): string | null {
  const safe = safeNotificationPath(value)
  if (safe === "/notifications" && value !== safe) return null
  const path = safe.split(/[?#]/, 1)[0]
  if (path === "/notifications") return promotionRoot + safe
  return promotionNotificationRoutes.has(path) ? safe : null
}

/** Resolve the same visible portal set for the chooser, switch controls and
 * server-side portal switch route. The RLS-guarded portal layout remains
 * authoritative; this never grants database permissions.
 */
export type PortalIdentity = {
  approved: boolean
  blocked: boolean
  isOwner: boolean
  realIsAdmin: boolean
  role: string
}

export function userVisiblePortals(
  assignments: readonly PortalAssignment[],
  identity: PortalIdentity,
): Portal[] {
  // The permanently verified owner has the established account-recovery exception.
  if (identity.isOwner) return [...PORTALS]
  if (!identity.approved || identity.blocked) return []
  const assigned = accessiblePortals(assignments, identity)
  // A permanent Admin is already entitled to both dedicated portals by their
  // server layouts; temporary role previews do not confer this privilege.
  const legacyEventAccess = identity.realIsAdmin ||
    identity.role === "staff" || identity.role === "responsible_lead"
  return PORTALS.filter(portal =>
    assigned.includes(portal) || identity.realIsAdmin ||
    (portal === "events" && legacyEventAccess),
  )
}


/** A failed assignment lookup never grants delegation or blocks ordinary
 * access based on a verified permanent role. Reuse this on both runtimes. */
export async function resolveVisiblePortals(
  load: () => PromiseLike<{data:unknown;error:unknown}>,
  identity: PortalIdentity,
): Promise<Portal[]> {
  if (identity.isOwner || !identity.approved || identity.blocked || identity.realIsAdmin)
    return userVisiblePortals([], identity)
  try {
    const {data,error} = await load()
    if (!error && Array.isArray(data)) {
      // Ignore malformed results; never promote an unchecked truthy flag.
      const assignments = data.filter((row): row is PortalAssignment =>
        row !== null && typeof row === "object" &&
        PORTALS.includes(row.portal) && typeof row.role === "string" &&
        row.approved === true && row.revoked_at === null)
      return userVisiblePortals(assignments, identity)
    }
  } catch {
    // Network exceptions have the same effect as a returned assignment error.
  }
  return userVisiblePortals([], identity)
}
