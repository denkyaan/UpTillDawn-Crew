import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const dashboard=readFileSync('components/administration/administration-overview-dashboard.tsx','utf8')
const extra=readFileSync('components/administration/administration-subtab-status.tsx','utf8')
const browser=readFileSync('scripts/e2e-seven-main-bots.mjs','utf8')

test('primary Administration overview retains its seven priorities and loads metrics through browser RLS',()=>{
 assert.match(dashboard,/import \{Suspense,useEffect,useMemo,useState\} from "react"/)
 assert.match(dashboard,/<main data-administration-overview-ready=\{pending\?undefined:"true"\} data-administration-overview-partial=\{pending\?"true":undefined\}/)
 assert.match(dashboard,/<Suspense fallback=\{<section/)
 assert.match(dashboard,/\{\(!pending\|\|snapshot\)&&<Suspense/, "A refresh must not remount ancillary status reads")
 assert.ok(dashboard.includes('<AdministrationSubtabStatus locale={locale} admin={admin}/>'))
 assert.ok(extra.includes('"use client"'))
 assert.ok(extra.includes('from "@/lib/supabase/crew-client"'))
 assert.ok(!extra.includes('from "@/lib/supabase/crew-server"'))
 assert.ok(extra.includes('loadSubtabStatuses(db,admin,controller.signal)'))
 assert.match(dashboard,/data-administration-status-loading="true"/)
 assert.match(dashboard,/data-administration-priority=\{item\.id\}/)
})

test('all twenty signed secondary metric requests use the bounded per-result collector',()=>{
 assert.match(extra,/return collectSubtabMetrics\(\[/)
 assert.equal((extra.match(/\.abortSignal\(statusSignal\)/g)||[]).length,20)
 assert.match(extra,/return\(\)=>controller\.abort\(\)/)
 assert.match(extra,/!Number\.isSafeInteger\(result\.count\)/)
 assert.match(extra,/setAttempt\(n=>n\+1\)/)
 assert.match(extra,/href=\{administrationRoute\(slug\)\}/)
})

test('role E2E checks real visible overview and seven actions, not a hidden React streaming template',()=>{
 assert.match(browser,/data-administration-overview-ready="true"\] h1/)
 assert.match(browser,/actions\.first\(\)\.waitFor\(\{state:'visible'/)
 assert.match(browser,/assert\.equal\(await actions\.count\(\),7/)
})

test('Administration initial page is available without Worker-side database fan-out',()=>{
 const portal=readFileSync('app/(app)/portals/[portal]/page.tsx','utf8')
 assert.match(dashboard,/"use client"/)
 assert.match(dashboard,/from "@\/lib\/supabase\/crew-client"/)
 assert.doesNotMatch(dashboard,/from "@\/lib\/supabase\/crew-server"/)
 assert.match(dashboard,/loadOverviewData\(db,currentUserId,progress=>\{if\(active&&!settled\)setPartial\(progress\)/)
 assert.match(dashboard,/data-administration-overview-loading="true"/)
 assert.match(dashboard,/setSnapshot\(result\)/)
 assert.match(portal,/currentUserId=\{current\.id\}/)
 assert.match(portal,/admin=\{Boolean\(current\.realIsAdmin\|\|current\.isOwner\)\}/)
})
