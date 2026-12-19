import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'

test('workplaces is the single integrated workplace and shift surface',async()=>{
  const [page,planner,legacyRoute,nav,actions,maintenance]=await Promise.all([
    readFile(new URL('../components/crew/workplace-workspace.tsx',import.meta.url),'utf8'),
    readFile(new URL('../components/crew/workplace-shift-planner.tsx',import.meta.url),'utf8'),
    readFile(new URL('../app/(app)/shifts/page.tsx',import.meta.url),'utf8'),
    readFile(new URL('../components/layout/navigation-items.ts',import.meta.url),'utf8'),
    readFile(new URL('../lib/actions/uptilldawn.ts',import.meta.url),'utf8'),
    readFile(new URL('../lib/crew/workplace-maintenance.ts',import.meta.url),'utf8'),
  ])

  assert.match(page,/Werkplaatsen & shifts/)
  assert.match(page,/default_shift_start/)
  assert.match(page,/default_shift_end/)
  assert.match(page,/WorkplaceShiftPlanner/)
  assert.match(page,/ShiftChangeCenter/)
  assert.match(page,/shiftChangeCopy\[locale\]\.warning/)
  assert.match(page,/<ShiftChangeCenter\s+locale=\{locale\}/)
  assert.match(page,/<WorkplaceShiftPlanner\s+locale=\{locale\}/)
  assert.match(planner,/<OwnShiftChangeControls\s+locale=\{locale\}/)
  assert.match(page,/Onderbezetting tijdens deze uren/)
  assert.match(page,/Geen verantwoordelijke dekking tijdens deze uren/)
  assert.match(page,/Geen omschrijving toegevoegd\./)
  assert.doesNotMatch(page,/name="sort_order" type="number"/)
  assert.match(page,/type="hidden" name="sort_order"/)
  assert.match(actions,/insertWorkplace\(input\.values\.sort_order/)
  assert.match(actions,/order\('sort_order',\{ascending:false\}\)/)
  assert.match(maintenance,/next=Math\.min\(10000,previous\+10\)/)
  assert.doesNotMatch(page,/events\(name,start_at,end_at\)/)

  assert.match(planner,/assignAvailableCrewShift/)
  assert.match(planner,/updateShift/)
  assert.match(planner,/cancelShift/)
  assert.match(planner,/confirmShift/)
  assert.match(planner,/declineShift/)
  assert.match(planner,/Personeel \+ uren toevoegen/)
  assert.match(planner,/SHIFT BEVESTIGEN/)
  assert.match(planner,/DIENST WEIGEREN/)

  assert.match(legacyRoute,/redirect\('\/workplaces'\)/)
  assert.match(nav,/label:"Werkplaatsen & shifts"/)
})

test('the real workplace page mounts the staff register rehearsal only in a loopback opt-in build',async()=>{
 const [page,workspace,entry,transform]=await Promise.all([
  '../app/(app)/workplaces/page.tsx','../components/crew/workplace-workspace.tsx',
  '../components/crew/staff-register-rehearsal.tsx','../modern/tooling/main-source.mjs',
 ].map(path=>readFile(new URL(path,import.meta.url),'utf8')))
 assert.match(page,/WorkplaceWorkspace searchParams=\{searchParams\}/)
 assert.match(workspace,/NEXT_PUBLIC_STAFF_REGISTER_REHEARSAL==='1'/)
 assert.match(workspace,/NEXT_PUBLIC_SUPABASE_URL==='http:\/\/127\.0\.0\.1:54321'/)
 assert.match(workspace,/workspace==='crew'&&params\.register==='rehearsal'&&isStaff&&!current\.realIsAdmin&&!current\.isOwner/)
 assert.match(workspace,/post\.is_active&&post\.id===params\.workplace&&post\.event_id===params\.event/)
 assert.match(entry,/\.protocol==='http:'&&window\.location\.hostname==='127\.0\.0\.1'/)
 assert.match(entry,/credentials:'same-origin',cache:'no-store',redirect:'error'/)
 assert.match(transform,/name==='NEXT_PUBLIC_STAFF_REGISTER_REHEARSAL'&&file==='components\/crew\/workplace-workspace\.tsx'/)
})

test('the operational staff register is a separate lazy opt-in with a signed, exact shift recheck',async()=>{
 const [workspace,entry,transform,nativeDefault,nextDefault]=await Promise.all([
  '../components/crew/workplace-workspace.tsx','../components/crew/staff-register-live.tsx','../modern/tooling/main-source.mjs',
  '../modern/wrangler.main-qa.jsonc','../.github/workflows/deploy-cloudflare.yml',
 ].map(path=>readFile(new URL(path,import.meta.url),'utf8')))
 assert.match(workspace,/NEXT_PUBLIC_ORDINARY_STAFF_REGISTER_UI==='1'/)
 assert.match(workspace,/ordinaryRegister\|\|fixtureRegister\s*\?lazy\(\(\)=>import\('\.\/staff-register-live'\)\)/)
 assert.match(workspace,/!post\.events\.name\.startsWith\('UPT-QA-REGISTER-'\)/)
 assert.match(workspace,/workspace==='crew'&&params\.register!=='rehearsal'/)
 assert.match(workspace,/current\.realRole==='staff'&&current\.role==='staff'.+current\.isOwner===false/)
 assert.match(entry,/data-workplace-context-ready/)
 assert.match(entry,/scopeKey\(current\.scope\)===scopeKey\(scope\)/)
 assert.match(entry,/current\.status==='unavailable'\)throw/)
 assert.match(entry,/setOpened\(false\);setScope\(null\);setEndedReceipts\(false\);retryDiscovery\.current\?\.\(\)/)
 assert.match(entry,/recheckHost=\{recheckHost\}/)
 assert.match(entry,/const prefix='\/api\/crew\/register\/'/)
 assert.doesNotMatch(entry,/staff-register-rehearsal|localhost|127\.0\.0\.1/)
 assert.match(transform,/name==='NEXT_PUBLIC_STAFF_REGISTER_UI'&&file==='components\/crew\/workplace-workspace\.tsx'/)
 assert.doesNotMatch(nativeDefault+nextDefault,/NEXT_PUBLIC_STAFF_REGISTER_UI|UPT_STAFF_REGISTER_(?:HTTP_ENABLED|RUNTIME)|UPT_MAIN_OWN_REGISTER_ENABLED/)
})

test('OpenNext uses the ordinary register only for the corresponding project and browser origin',async()=>{
 const [workspace,entry,api,workflow]=await Promise.all([
  '../components/crew/workplace-workspace.tsx','../components/crew/staff-register-live.tsx',
  '../app/api/crew/register/[command]/route.ts','../.github/workflows/deploy-cloudflare.yml',
 ].map(path=>readFile(new URL(path,import.meta.url),'utf8')))
 assert.match(workspace,/ordinaryRegister&&process\.env\.NEXT_PUBLIC_SUPABASE_URL===GOD_ENVIRONMENTS\.production\.supabaseUrl\?'production':'main'/)
 assert.match(entry,/window\.location\.origin===GOD_ENVIRONMENTS\[environment\]\.origin/)
 assert.match(entry,/credentials:'same-origin',cache:'no-store',redirect:'error'/)
 assert.match(api,/UPT_PRODUCTION_OWN_REGISTER_ENABLED==='true'/)
 assert.match(api,/writesAllowed:process\.env\.UPT_STAFF_REGISTER_HTTP_ENABLED!=='true'/)
 assert.match(workflow,/default: dormant/)
 assert.match(workflow,/ordinary\)\s+printf [^\n]+NEXT_PUBLIC_ORDINARY_STAFF_REGISTER_UI=1/)
 assert.ok(workflow.indexOf('node scripts/verify-production-live-preflight.mjs')<workflow.indexOf('NEXT_PUBLIC_ORDINARY_STAFF_REGISTER_UI=1'))
 assert.doesNotMatch(workflow,/UPT_PRODUCTION_OWN_REGISTER_ENABLED/)
})
