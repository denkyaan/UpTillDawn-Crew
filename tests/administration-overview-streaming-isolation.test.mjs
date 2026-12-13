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
 assert.ok(extra.includes('loadSubtabStatuses(db,admin)'))
 assert.match(dashboard,/data-administration-status-loading="true"/)
 assert.match(dashboard,/data-administration-priority=\{item\.id\}/)
})

test('20 secondary subtab queries have an 8s AbortSignal and an independent 10s hard stop',()=>{
 assert.match(extra,/const statusSignal=browserTimeoutSignal\(8_000\)/)
 assert.match(extra,/const hardStopSignal=browserTimeoutSignal\(10_000\)/)
 assert.match(extra,/hardStopSignal\.addEventListener\("abort",\(\)=>resolve\(null\),\{once:true\}\)/)
 assert.match(extra,/Promise\.race\(\[/)
 assert.match(extra,/boundedQueries\(\[/)
 assert.match(extra,/\],4\)\.catch\(\(\)=>null\)/)
 assert.match(extra,/await Promise\.all\(Array\.from\(/)
 assert.equal((extra.match(/\.abortSignal\(statusSignal\)/g)||[]).length,20)
 assert.match(extra,/if\(!statuses\)return <section/)
 assert.match(extra,/data-administration-status-unavailable="true"/)
})

test('secondary status timeout never renders fabricated zero/connected status',()=>{
 assert.match(extra,/if\(result\.error\|\|result\.count===null\)return \{value:"—",detail:unavailable,error:true\}/)
 assert.match(extra,/if\(!statuses\)return <section[^\n]*data-administration-status-unavailable=/)
 assert.match(extra,/<p className="mt-1">\{t\.unavailable\}<\/p>/)
})

test('role E2E checks real visible overview and seven actions, not a hidden React streaming template',()=>{
 assert.match(browser,/data-administration-overview-ready="true"\] h1/)
 assert.match(browser,/actions\.first\(\)\.waitFor\(\{state:'visible'/)
 assert.match(browser,/assert\.equal\(await actions\.count\(\),7/)
})

test('Administration secondary metrics use a maximum four-request pool while retaining the hard deadline',()=>{
 assert.match(extra,/async function boundedQueries<const T extends readonly unknown\[\]>/)
 assert.match(extra,/Math\.min\(limit,queries\.length\)/)
 assert.match(extra,/cursor\+\+/)
 assert.match(extra,/boundedQueries\(\[/)
 assert.match(extra,/\],4\)\.catch\(\(\)=>null\)/)
 assert.match(extra,/const hardStopSignal=browserTimeoutSignal\(10_000\)/)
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
