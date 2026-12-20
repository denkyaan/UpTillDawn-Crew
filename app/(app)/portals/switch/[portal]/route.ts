import { NextRequest, NextResponse } from "next/server"
import { getCurrentUser } from "@/lib/actions/auth"
import { readCurrentPortalAssignments } from "@/lib/portal-access-server"
import { resolveVisiblePortals, userVisiblePortals, type Portal } from "@/lib/portal-access"

import { portalSwitchUnavailable } from "@/lib/portal-switch-recovery"

const destinations: Record<Portal, string> = {
  events: "/",
  promotion: "/portals/promotion",
  administration: "/portals/administration",
}

/**
 * Keep portal-switch redirects relative to the browser's current origin.
 * The server's request.url can use an internal host (e.g. localhost), while
 * a browser is authenticated on 127.0.0.1. Redirecting to that internal host
 * drops the origin-scoped Supabase cookies and falsely signs the user out.
 *
 * All paths here are fixed application paths, never supplied by a client.
 */
function redirectOnCurrentOrigin(path: string) {
  return new NextResponse(null, { status: 307, headers: { Location: path, "Cache-Control": "private, no-store" } })
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ portal: string }> }) {
  const { portal } = await params
  const user = await getCurrentUser()
  if (!user) return redirectOnCurrentOrigin("/login")
  if (!Object.hasOwn(destinations, portal)) return redirectOnCurrentOrigin("/portals")

  const identity = {
    approved: user.approved,
    blocked: user.account_blocked === true,
    isOwner: user.isOwner,
    realIsAdmin: user.realIsAdmin,
    role: user.realRole,
  }
  const permanent = userVisiblePortals([], identity)
  let unavailable = false
  const allowed = permanent.includes(portal as Portal) ? permanent : await resolveVisiblePortals(async()=>{
    const result = await readCurrentPortalAssignments(request.signal)
    unavailable = result.error === true
    return result
  }, identity)
  if (request.signal.aborted) return redirectOnCurrentOrigin("/portals")
  if (unavailable) return portalSwitchUnavailable(request, portal)

  if (allowed.includes(portal as Portal)) {
    const response = redirectOnCurrentOrigin(destinations[portal as Portal])
    response.cookies.set("uptilldawn-last-portal", portal, {
      httpOnly: true,
      sameSite: "lax",
      secure: request.nextUrl.protocol === "https:",
      path: "/",
      maxAge: 60 * 60 * 24 * 90,
    })
    return response
  }

  return redirectOnCurrentOrigin("/portals")
}
