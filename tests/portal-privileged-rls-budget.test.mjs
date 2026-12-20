import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const portal = readFileSync('app/(app)/portals/[portal]/page.tsx','utf8')

test('privileged Administration and Promotion pages avoid a redundant role RPC',()=>{
  assert.ok(portal.includes("const { data, error } = !current.realIsAdmin && !current.isOwner"))
  assert.ok(portal.includes("? await currentPortalAssignments()"))
  assert.equal(portal.split(".rpc('upt_my_portal_assignments')").length,1)
  const cache=readFileSync('lib/portal-access-server.ts','utf8')
  assert.ok(cache.includes("currentPortalAssignments=cache(async()"))
  assert.ok(cache.includes("supabase.rpc('upt_my_portal_assignments')"))
  assert.ok(portal.includes(": { data: [] as PortalAssignment[], error: null }"))
})

test('assigned roles retain live membership validation and blocked-account denial',()=>{
  assert.match(portal,/if \(error && !current\.realIsAdmin && !current\.isOwner\)/)
  assert.match(portal,/if \(!current\.realIsAdmin && !current\.isOwner && !canOpenPortal\(portal,/)
  assert.match(portal,/approved: current\.approved,/)
  assert.match(portal,/blocked: current\.account_blocked === true,/)
  assert.match(portal,/if \(\(!current\.approved \|\| current\.account_blocked === true\) && !current\.isOwner\) redirect\('\/portals'\)/)
})

test('Promotion fallback reuses the portal-specific page and keeps chat scoped',()=>{
  assert.match(portal,/if \(portal === 'administration'\) return <>[\s\S]*?<LazyAdministrationOverviewDashboard/)
  assert.match(portal,/await import\('\.\.\/promotion\/page'\)/)
  assert.doesNotMatch(portal,/from\('chat_channels'\)|href="\/(chat|tasks|notifications)"/)
  const promotion=readFileSync('app/(app)/portals/promotion/page.tsx','utf8')
  const chats=readFileSync('app/(app)/portals/promotion/chats/page.tsx','utf8')
  assert.match(promotion,/href="\/portals\/promotion\/chats"/)
  assert.match(promotion,/href="\/portals\/promotion\/tasks"/)
  assert.match(chats,/await getCurrentUser\(\)/)
  assert.match(chats,/<SharedChatPage promotionOnly/)
})
