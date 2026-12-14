// Explicit opt-in real-browser QA for seven operational roles on isolated Main.
// No product data mutations. Does NOT impersonate Maker, touch production,
// change passwords, or exercise payments. Optionally checks one public place lookup.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {mkdir,writeFile} from 'node:fs/promises'
import {chromium} from 'playwright'
import {publishedAssetFailure,roleTimeoutDom} from '../modern/tests/qa-role-timeout-diagnostics.mjs'
import {mainAuditRequestAllowed} from './main-audit-readonly-transport.mjs'
import {mainAuditLocale,mainAuditLocalePhase,mainAuditLocales,mainAuditRoleConcurrency,mainAuditSessionKey} from './main-audit-session-matrix.mjs'
import {runRolePool,verifyExactCoverage} from '../modern/tests/qa-role-pool.mjs'
import {administrationNavigationGroups,administrationRoute} from '../lib/administration/navigation.ts'

const BASE='https://uptilldawn-main.uptilldawn.workers.dev'
const published=process.argv.includes('--standalone-readonly')
const localePhase=mainAuditLocalePhase(process.env.E2E_MAIN_QA_LOCALE_PHASE,published)
const addressLookup=published&&localePhase===0&&process.env.E2E_MAIN_QA_ADDRESS_LOOKUP==='1'
const roleConcurrency=mainAuditRoleConcurrency(process.env.E2E_MAIN_QA_ROLE_CONCURRENCY,published)
const configUrl=process.env.E2E_MAIN_QA_BASE_URL
const password=process.env.E2E_MAIN_QA_PASSWORD
if(configUrl!==BASE||!password||password.length<24)
 throw Error('Seven-role browser QA is restricted to the exact isolated Main URL and a private 24+ character secret')

const roles=[
 {role:'head_admin',email:'e2e-head-admin@uptilldawn.test',login:'admin',allowed:['/admin','/personnel','/portals/administration/finance'],denied:['/god-mode']},
 {role:'left_hand',email:'e2e-admin@uptilldawn.test',login:'administration',allowed:['/portals/administration','/portals/administration/personnel','/portals/administration/finance'],denied:['/admin','/god-mode']},
 {role:'right_hand',email:'e2e-right-hand@uptilldawn.test',login:'administration',allowed:['/portals/administration','/portals/administration/finance'],denied:['/admin','/god-mode']},
 {role:'administration',email:'e2e-administration@uptilldawn.test',login:'administration',allowed:['/portals/administration','/portals/administration/personnel'],denied:['/admin','/god-mode']},
 {role:'promotion',email:'e2e-promotion@uptilldawn.test',login:'promotion',allowed:['/portals/promotion','/portals/promotion/staff'],denied:['/admin','/portals/administration/finance','/god-mode']},
 {role:'responsible',email:'e2e-responsible@uptilldawn.test',login:'responsible',allowed:['/events','/chat'],denied:['/admin','/portals/administration/finance','/god-mode']},
 {role:'staff',email:'e2e-staff@uptilldawn.test',login:'staff',allowed:['/events','/tasks'],denied:['/admin','/portals/administration/finance','/god-mode']},
]
const locales=mainAuditLocales
const viewports=[{width:390,height:844},{width:1280,height:800}]
const dir='test-results/seven-main-qa'
await mkdir(dir,{recursive:true})
const results=[]
const errors=[]
const startedSessions=[]
const auditStarted=performance.now()
const browser=await chromium.launch({headless:true})
const timeout=40000
const url=path=>new URL(path,BASE).href

function scrub(error){
 // Never persist credentials, bearer tokens, login URLs or opaque session data.
 const value=String(error?.message||error||'unknown')
 return value.split(password).join('[redacted]').replace(/Bearer\s+[A-Za-z0-9._-]+/gi,'Bearer [redacted]').slice(0,380)
}
async function recordFailure(page,role,locale,viewport,step,error,phase,failedAssets){
 const name=[role,locale,viewport.width,step].join('-').replace(/[^a-z0-9_-]/gi,'-')
 // The canonical live account may see Main records. Do not retain screenshots,
 // console strings or database error bodies in a public CI artifact.
 const screenshot=published?undefined:dir+'/'+name+'.png'
 if(screenshot)await page.screenshot({path:screenshot,fullPage:true,timeout:10000}).catch(()=>{})
 const diagnostic=published&&(step.startsWith('allow-/')||step==='login-session')
  ?await page.evaluate(roleTimeoutDom).catch(()=>null):null
 const issue={role,locale,viewport:viewport.width,step,
  description:published?(error?.name||'journey failed'):scrub(error),screenshot,...(diagnostic?{diagnostic}:{}),
  ...(step==='administration-click-workflows'&&acceptedAdministrationPhases.has(phase)?{phase}:{}),
  ...(published&&failedAssets?.size?{failedAssets:[...failedAssets.values()]}:{})}
 errors.push(issue)
 console.error('FAIL '+JSON.stringify(issue))
}
async function goto(page,path){
 // Main's Next/RSC pages stream data after the document has committed.
 // Waiting for the entire browser load (or even DOMContentLoaded on a stalled
 // streaming response) gives false failures despite an already navigated page.
 const response=await page.goto(url(path),{waitUntil:'commit',timeout})
 // Detect a Cloudflare 1102 error page before waiting 40 seconds for a
 // login form that could never hydrate. Never count 503 as an auth denial.
 if(response?.status()===503){
  const body=(await page.locator('body').innerText().catch(()=>''))||''
  if(/Error 1102|Worker exceeded resource limits/i.test(body))
   throw Error('Cloudflare Worker 1102 resource exhaustion on '+path+' (CPU or memory); see Main Worker metrics')
  throw Error('Main Worker returned HTTP 503 on '+path+'; this is not a login or role denial')
 }
 // The canonical SPA login is fixed to the viewport. Its form can be
 // visible while the body legitimately has a zero-height layout box.
 // Check attachment here; each journey checks its own visible UI below.
 await page.locator('body').waitFor({state:published?'attached':'visible',timeout:30000})
 return response
}
function mark(role,locale,viewport,step,path){
 results.push({role,locale,viewport:viewport.width,step,path})
 console.log('PASS '+role+' '+locale+' '+viewport.width+' '+step+' '+path)
}
async function assertAllowed(page,path,validPaths=[path]){
 const response=await goto(page,path)
 if(response?.status()===503){
  const visible=(await page.locator('body').innerText().catch(()=>''))||''
  if(/Error 1102|Worker exceeded resource limits/i.test(visible))
   throw Error('Cloudflare Worker 1102 resource exhaustion on '+path+' (CPU or memory); see Workers invocation metrics')
 }
 assert.ok(response&&response.status()<400,'HTTP error for '+path+': '+response?.status())
 // A rendered heading distinguishes the real page from a transient authenticated
 // shell. A long-lived skeleton is a legitimate failed acceptance test.
 // Channel chat uses a composer, not an h1; empty chat uses a heading.
 if(published){
  // Wait on the actual protected-page outcome. A fixed shell, hidden first
  // heading, React skeleton and login redirects are not successful pages.
  const verdict=await page.waitForFunction(({allowed,route})=>{
   const visible=node=>node instanceof HTMLElement&&node.getClientRects().length>0
    &&getComputedStyle(node).visibility!=='hidden'
   if(!allowed.includes(location.pathname))return false
   const shell=[...document.querySelectorAll('[data-app-shell-ready="true"]')].find(visible)
   if(!shell||shell.querySelector('[data-route-loading="true"],[data-app-error="true"]'))return false
   const actual=location.pathname
   // Leave the audit red on a readable recovery screen, but do not disguise
   // a real data-read failure as an unexplained twelve-second route timeout.
   if(actual==='/chat'&&shell.querySelector('[data-chat-read-error="true"]'))return 'chat-read-error'
   const selectors=actual==='/chat'?'section textarea,section h1,main h1'
    :actual==='/tasks'?'[data-staff-tasks-hydrated="true"]'
    :actual==='/portals/administration'?'[data-administration-overview-ready="true"] h1'
    :'main h1,main h2,main [role="heading"]'
   if(![...shell.querySelectorAll(selectors)].some(visible))return false
   if(route==='/portals/administration'){
    const rows=[...shell.querySelectorAll('[data-administration-overview-ready="true"] [data-administration-priority]')]
    if(rows.length!==7||rows.some(row=>!visible(row)))return false
   }
   return true
  },{allowed:validPaths,route:path},{timeout:12000})
  const state=await verdict.jsonValue()
  await verdict.dispose()
  if(state==='chat-read-error')throw Object.assign(new Error('Chat route reported a read failure'),{name:'ChatReadUnavailable'})
 }else{
 const ready=path==='/chat'?'section textarea, section h1'
  :path==='/portals/administration'?'[data-administration-overview-ready="true"] h1'
  :'h1,main h2'
 await page.locator(ready).first().waitFor({state:'visible',timeout:30000})
 // Server-rendered headings are not proof that the interactive app shell
 // loaded; navigation, chat and controls require the real client layout.
 await page.locator('[data-app-shell-ready="true"]').first()
  .waitFor({state:'visible',timeout:30000})
 // A static loading fallback is useful to the user but is NOT evidence that
 // the Staff task client actually hydrated and can perform its workflows.
 if(path==='/tasks')await page.locator('[data-staff-tasks-hydrated="true"]')
  .waitFor({state:'visible',timeout:30000})
 if(path==='/portals/administration'){
  // A hidden h1 in a streamed Suspense template is not a functioning page:
  // require all seven canonical actionable priority rows as well.
  const actions=page.locator('[data-administration-overview-ready="true"] [data-administration-priority]')
  await actions.first().waitFor({state:'visible',timeout:30000})
  assert.equal(await actions.count(),7,'Administration work pulse lacks its seven canonical actions')
 }
 }
 const actual=new URL(page.url()).pathname
 assert.ok(validPaths.includes(actual),'Unexpected portal redirect: '+path+' → '+actual)
 const content=(await page.locator('body').innerText()).trim()
 assert.ok(content.length>16,'Blank protected page')
 assert.doesNotMatch(content,/Application error: a server-side exception|The action could not be completed/i)
 if(page.viewportSize()?.width===390){
  const overflow=await page.evaluate(()=>Math.max(0,document.documentElement.scrollWidth-document.documentElement.clientWidth))
  assert.ok(overflow<=4,'Mobile horizontal overflow '+overflow+'px')
 }
 assert.ok(await page.locator('a[href],button').count()>0,'No interactive navigation or controls')
}
// Next.js streaming responses can show a temporary shell or throw ERR_ABORTED
// while redirecting an unauthorized request. Never classify a loading shell
// as privileged access, and never classify an incomplete navigation as denial.
async function assertDenied(page,path){
 const before=new URL(page.url()).pathname
 let response=null
 let requested=false
 let interrupted=false
 let requestedHttpStatus=null
 const onRequest=request=>{
  if(!request.isNavigationRequest())return
  try{if(new URL(request.url()).pathname===path)requested=true}catch{}
 }
 const onResponse=result=>{
  if(result.request().isNavigationRequest()&&new URL(result.url()).pathname===path)
   requestedHttpStatus=result.status()
 }
 page.on('request',onRequest)
 page.on('response',onResponse)
 try{
  try{
   response=await page.goto(url(path),{waitUntil:'commit',timeout})
  }catch(error){
   if(!/ERR_ABORTED|frame was detached|navigation interrupted/i.test(String(error)))throw error
   interrupted=true
  }
 }finally{
  page.off('request',onRequest)
  page.off('response',onResponse)
 }
 const status=requestedHttpStatus??response?.status()??0
 if(status>=500)throw Error('Protected URL returned HTTP '+status+' rather than a denial for '+path)
 if([401,403,404].includes(status))return
 if(!requested&&!response)throw Error('Protected URL request was never observed: '+path)
 // A 200 streaming shell is neither proof of privileged access nor denial.
 // Prefer a committed redirect over race-prone page.waitForFunction during RSC.
 if(new URL(page.url()).pathname===path){
  try{
   await page.waitForURL(target=>target.pathname!==path,{waitUntil:'commit',timeout:50000})
  }catch{
   // Explicit denial page on the original URL is also acceptable.
   const headings=await page.locator('h1,h2,[role="alert"]').allTextContents().catch(()=>[])
   if(!/not found|niet gevonden|geen toegang|no access|accès refusé|kein zugang|unauthorized|forbidden|access denied|404/i.test(headings.join(' ')))
    throw Error('No settled authorization denial for '+path+'; browser remained on '+new URL(page.url()).pathname)
  }
 }
 const actual=new URL(page.url()).pathname
 if(actual===path){
  const headings=await page.locator('h1,h2,[role="alert"]').allTextContents()
  assert.match(headings.join(' '),/not found|niet gevonden|geen toegang|no access|accès refusé|kein zugang|unauthorized|forbidden|access denied|404/i)
  return
 }
 // A lost login session is not a successful role isolation check.
 if(actual==='/login'||actual.startsWith('/login/'))
  throw Error('QA login session lost while checking forbidden route '+path)
 // Explicitly enumerate the known safe destinations for server redirects.
 assert.ok(['/','/events','/portals','/unauthorized'].includes(actual),
  'Forbidden route redirected to an unexpected destination: '+path+' → '+actual)
 if(interrupted&&actual===before&&!([301,302,303,307,308].includes(status))){
  // A browser can abort a top-level navigation before exposing the response.
  // Independently probe the exact protected URL with THIS authenticated
  // browser context. Require an explicit same-origin server denial, and
  // continue failing on 5xx, missing sessions or an ambiguous 200 shell.
  const probe=await page.request.get(url(path),{
   maxRedirects:0,timeout:40000,failOnStatusCode:false,
   headers:{Accept:'text/html'},
  })
  const probeStatus=probe.status()
  if(probeStatus>=500)throw Error('Protected URL returned HTTP '+probeStatus+' during redirect verification: '+path)
  if([401,403,404].includes(probeStatus))return
  if([301,302,303,307,308].includes(probeStatus)){
   const location=probe.headers()['location']
   if(!location)throw Error('Protected URL redirect has no Location header: '+path)
   const target=new URL(location,url(path))
   assert.equal(target.origin,new URL(BASE).origin,'Forbidden route redirected outside Main origin')
   if(target.pathname==='/login'||target.pathname.startsWith('/login/'))
    throw Error('QA login session lost while checking forbidden route '+path)
   assert.ok(['/','/events','/portals','/unauthorized'].includes(target.pathname),
    'Forbidden route redirected to unexpected destination: '+path+' → '+target.pathname)
   return
  }
  throw Error('Aborted navigation had no confirmed server redirect: '+path+' (HTTP '+probeStatus+')')
 }
}
// Real read-only click acceptance, over and above direct URL checks.
// Reuse the seven isolated QA identities; do not create additional bots,
// access Maker/production or submit draft, contract or payment mutations.
async function assertAdminBookingPrerequisite(page,role,locale,viewport){
 const path='/admin/management/artists/new?contract=1'
 const response=await goto(page,path)
 assert.ok(response&&response.status()<400,'Admin contract entry failed')
 const create=page.locator('main[data-booking-create="contract"]')
 await create.locator('h1').first().waitFor({state:'visible',timeout:15000})
 const state=await create.getAttribute('data-booking-create-state')
 if(state==='ready'){
  await create.locator('input[name="artist_name"]').waitFor({state:'visible',timeout:15000})
  mark(role,locale,viewport,'admin-contract-create-form',path)
  return
 }
 assert.equal(state,'no-events','Admin contract did not reach a verified empty or ready state')
 const target='/events#event-aanmaken'
 const link=create.getByRole('status').getByRole('link')
 assert.equal(await link.getAttribute('href'),target)
 await Promise.all([
  page.waitForURL(url(target),{waitUntil:'commit',timeout:30000}),
  link.click({timeout:15000}),
 ])
 await page.locator('#event-aanmaken input[name="name"]').waitFor({state:'visible',timeout:15000})
 mark(role,locale,viewport,'admin-contract-prerequisite-opens-event-form',target)
}

const acceptedAdministrationPhases=new Set([
 'overview-ready','navigation-visible','priority-links','event-draft','contract-roster','contract-create',
 'contract-event-prerequisite','contract-return',
 ...administrationNavigationGroups.filter(group=>group.key!=='overview').flatMap(group=>[
  'tab-open-'+group.key,'tab-links-'+group.key,'tab-close-'+group.key,
 ]),
 ...['banking','events','contracts'].flatMap(slug=>[
  'link-visible-'+slug,'route-commit-'+slug,'route-ready-'+slug,'overview-return-'+slug,
 ]),
])

async function assertAdministrationClickWorkflows(page,role,locale,viewport,phase){
 phase('overview-ready')
 await assertAllowed(page,'/portals/administration')
 phase('navigation-visible')
 const buttons=page.locator('nav [data-administration-category]')
 await buttons.first().waitFor({state:'visible',timeout:25000})
 const actualGroups=await buttons.evaluateAll(nodes=>nodes.map(node=>node.getAttribute('data-administration-category')))
 assert.deepEqual(actualGroups,administrationNavigationGroups.map(group=>group.key),
  'Administration is missing or duplicating navigation categories')
 phase('priority-links')
 const pulse=page.locator('[data-administration-overview-ready="true"]')
 const priorities=await pulse.locator('[data-administration-priority]').evaluateAll(nodes=>
  nodes.map(node=>({key:node.getAttribute('data-administration-priority'),href:node.getAttribute('href')})))
 assert.equal(priorities.length,7,'Administration primary work pulse must have seven actionable priorities')
 assert.equal(new Set(priorities.map(row=>row.key)).size,7,'Duplicate primary work actions')
 assert.equal(new Set(priorities.map(row=>row.href)).size,7,'Duplicate destinations in work pulse')
 assert.ok(priorities.every(row=>row.href?.startsWith('/portals/administration/')),
  'Overview priority opens a different portal')
 mark(role,locale,viewport,'administration-primary-actions','/portals/administration')

 for(const group of administrationNavigationGroups.filter(group=>group.key!=='overview')){
  phase('tab-open-'+group.key)
  const button=page.locator('nav [data-administration-category="'+group.key+'"]')
  await button.click()
  const region=page.locator('#administration-subtabs')
  await region.waitFor({state:'visible',timeout:15000})
  phase('tab-links-'+group.key)
  const found=await region.locator('[data-administration-subtab]').evaluateAll(nodes=>
   nodes.map(node=>({slug:node.getAttribute('data-administration-subtab'),href:node.getAttribute('href')})))
  const expected=group.slugs.filter(slug=>slug!=='promotion-discipline'||role==='head_admin')
  assert.deepEqual(found.map(entry=>entry.slug),expected,'Wrong or duplicate subtab in '+group.key)
  assert.deepEqual(found.map(entry=>entry.href),expected.map(administrationRoute),
   'Subtab targets must use their existing canonical pages')
  phase('tab-close-'+group.key)
  await button.click()
  await region.waitFor({state:'detached',timeout:15000})
  mark(role,locale,viewport,'administration-toggle-'+group.key,'/portals/administration')
 }

 for(const {category,slug} of [
  {category:'finance',slug:'banking'},
  {category:'planning',slug:'events'},
  {category:'planning',slug:'contracts'},
 ]){
  phase('link-visible-'+slug)
  await page.locator('nav [data-administration-category="'+category+'"]').click()
  const link=page.locator('[data-administration-subtab="'+slug+'"]')
  await link.waitFor({state:'visible',timeout:15000})
  const href=await link.getAttribute('href')
  assert.equal(href,administrationRoute(slug),'Incorrect '+slug+' subtab destination')
  phase('route-commit-'+slug)
  await Promise.all([
   page.waitForURL(target=>target.pathname===href,{waitUntil:'commit',timeout:40000}),
   link.click({noWaitAfter:true,timeout:20000}),
  ])
  phase('route-ready-'+slug)
  await page.locator('#administration-subtabs').waitFor({state:'detached',timeout:15000})
  await page.locator('main h1').first().waitFor({state:'visible',timeout:30000})
  assert.equal(page.url(),url(href),'Subtab click did not stay on its Administration route')
  const text=(await page.locator('main').first().innerText()).trim()
  assert.ok(text.length>24&&!/Application error: a server-side exception/i.test(text),
   'Clicked Administration subtab failed to render')
  mark(role,locale,viewport,'administration-click-'+slug,href)

  if(slug==='events'){
   phase('event-draft')
   const draft=page.locator('#administration-event-draft')
   await draft.waitFor({state:'visible',timeout:15000})
   if(!(await draft.evaluate(node=>node.hasAttribute('open'))))await draft.locator('summary').click()
   await draft.locator('form input[name="name"]').waitFor({state:'visible',timeout:10000})
   assert.equal(await draft.locator('form input[name="start_at"]').count(),1,'Event start date field missing')
   assert.equal(await draft.locator('form input[name="end_at"]').count(),1,'Event end date field missing')
   assert.equal(await draft.locator('form button[type="submit"]').count(),1,'Event draft save action missing')
   mark(role,locale,viewport,'administration-event-draft-form',href)
  }
  if(slug==='contracts'){
   phase('contract-roster')
   const roster=page.locator('[data-contract-roster-state]')
   await roster.waitFor({state:'visible',timeout:15000}).catch(()=>{
    throw Object.assign(new Error('Contract roster did not render'),{name:'ContractRosterNotVisible'})
   })
   const stateBeforeCreate=await roster.getAttribute('data-contract-roster-state')
   if(stateBeforeCreate!=='ready')
    throw Object.assign(new Error('Contract roster is not ready'),{name:stateBeforeCreate==='retry'?'ContractRosterReadRetry':'ContractRosterNotReady'})
   const create=roster.locator('a[href="/portals/administration/modules/artists/new?contract=1"]')
   await create.waitFor({state:'visible',timeout:15000}).catch(()=>{
    throw Object.assign(new Error('Create contract link did not render'),{name:'ContractCreateLinkNotVisible'})
   })
   phase('contract-create')
   await Promise.all([
    page.waitForURL(target=>target.pathname==='/portals/administration/modules/artists/new'
     &&target.searchParams.get('contract')==='1',{waitUntil:'commit',timeout:40000}),
    create.click({noWaitAfter:true,timeout:20000}),
   ])
   // Only count the settled contract-create screen, never a heading from the previous route.
   const contentMain=page.locator('main[data-booking-create="contract"]')
   await contentMain.locator('h1').first().waitFor({state:'visible',timeout:30000})
   const state=await contentMain.getAttribute('data-booking-create-state')
   if(state!=='ready'&&state!=='no-events')
    throw Object.assign(new Error('Contract creation data could not be verified'),{name:state==='retry'?'ContractCreateReadRetry':'ContractCreateUnverified'})
   const bookingForm=contentMain.locator('form').first()
   if(state==='ready'){
    await bookingForm.locator('input[name="artist_name"]').waitFor({state:'visible',timeout:10000})
    assert.equal(await bookingForm.locator('select[name="event_id"] option').count()>0,true,
     'Contract creation form has no event selection')
    assert.equal(await bookingForm.locator('input[name="contract_context"][value="1"]').count(),1,
     'Contract creation lost its contract-draft context')
    mark(role,locale,viewport,'administration-contract-create-form',
     '/portals/administration/modules/artists/new?contract=1')
   }else{
    assert.equal(await bookingForm.count(),0,'Do not offer a contract form without an event')
    const notice=(await contentMain.getByRole('status').innerText()).toLowerCase()
    assert.match(notice,/maak eerst een evenement|créez d’abord un événement|create an event first|erstellen sie zuerst eine veranstaltung/,
     'Contract creation is blocked without an actionable prerequisite message')
    const eventDraft='/portals/administration/modules/events?create=1#administration-event-draft'
    const eventLink=contentMain.getByRole('status').getByRole('link')
    assert.equal(await eventLink.getAttribute('href'),eventDraft)
    phase('contract-event-prerequisite')
    await Promise.all([
     page.waitForURL(url(eventDraft),{waitUntil:'commit',timeout:30000}),
     eventLink.click({timeout:15000}),
    ])
    await page.locator('#administration-event-draft[open] form input[name="name"]').waitFor({state:'visible',timeout:15000})
    mark(role,locale,viewport,'administration-contract-prerequisite-opens-event-form',eventDraft)
    await page.goBack({waitUntil:'commit',timeout:30000})
    await contentMain.locator('a[data-booking-create-back]').waitFor({state:'visible',timeout:15000})
   }
   phase('contract-return')
   const back=contentMain.locator('a[data-booking-create-back]')
   assert.equal(await back.getAttribute('href'),href,'Back must return to the Contracts list, not Artist bookings')
   await Promise.all([
    page.waitForURL(url(href),{waitUntil:'commit',timeout:30000}),
    back.click({timeout:15000}),
   ])
   await create.waitFor({state:'visible',timeout:15000})
   mark(role,locale,viewport,'administration-contract-return',href)
  }
  phase('overview-return-'+slug)
  try{
   const home=page.locator('nav a[data-administration-category="overview"]')
   await home.waitFor({state:'visible',timeout:15000})
   const overview=administrationRoute('dashboard')
   assert.equal(await home.getAttribute('href'),overview,'Overview must link to the current portal')
   await Promise.all([
    page.waitForURL(url(overview),{waitUntil:'commit',timeout:30000}),
    home.click({timeout:15000}),
   ])
   await page.locator('[data-administration-overview-ready="true"] h1').waitFor({state:'visible',timeout:30000})
  }catch(error){
   const body=(await page.locator('body').innerText().catch(()=>''))||''
   if(/Error 1102|Worker exceeded resource limits/i.test(body))
    throw Error('Cloudflare Worker 1102 while returning to Administration overview; Worker resource limits exceeded')
   if(!published)throw error
   // Keep the failing step in the public verdict, not a possibly private URL or page content.
   throw Object.assign(new Error('Overview route not confirmed'),{name:'OverviewReturnAfter-'+slug})
  }
  mark(role,locale,viewport,'administration-return-overview','/portals/administration')
 }
}

async function auditRole({index,role}){
 // Keep both devices serial for the same account. Only different roles can overlap.
 for(const [i,viewport] of viewports.entries()){
   // Rotate locales across the independent sessions: all four are exercised,
   // while keeping opt-in Main QA fast and avoiding 56 redundant logins.
   const locale=mainAuditLocale(index,i,localePhase)
   const context=await browser.newContext({locale,viewport,reducedMotion:'reduce',
    serviceWorkers:published?'block':undefined})
   try{
   if(published)await context.route('**/*',async route=>await mainAuditRequestAllowed(route.request())
    ?route.continue():route.abort('blockedbyclient'))
   const page=await context.newPage()
   startedSessions.push({role:role.role,locale,viewport:{width:viewport.width,height:viewport.height}})
   let auditStage='login-navigation'
   const browserErrors=[]
   const failedRequests=new Set()
   const failedAssets=new Map()
   page.on('pageerror',error=>browserErrors.push(scrub(error)))
   page.on('response',response=>{
    if(!published||response.status()<500)return
    const requestUrl=new URL(response.url())
    if(requestUrl.origin!==BASE)return
    // Keep endpoint classes and codes only, never URL parameters or IDs.
    const route=requestUrl.pathname.startsWith('/api/')?'api':
     response.request().isNavigationRequest()?'document':'asset'
    failedRequests.add(route+'-'+response.status())
    const asset=publishedAssetFailure(requestUrl.pathname,response.request().resourceType(),response.status())
    if(asset&&failedAssets.size<8)failedAssets.set(asset.resource+':'+asset.fingerprint+':'+asset.status,asset)
   })
   try{
    let signedIn=false
    for(let attempt=1;attempt<=2&&!signedIn;attempt++){
     auditStage='login-navigation'
     await goto(page,'/login/'+role.login)
     auditStage='login-form'
     const loginForm=page.locator('form[data-login-hydrated="true"]')
     await loginForm.waitFor({state:published?'visible':'attached',timeout})
     await loginForm.locator('#email').fill(role.email)
     await loginForm.locator('#password').fill(password)
     auditStage='login-submit'
     const alert=page.locator('[data-login-error-code]')
     try{
      // A failed Server Action can leave the form visible with a clear error.
      // Wait for the first *settled* outcome, not only a navigation timeout.
      const outcomePromise=Promise.race([
       page.waitForURL(target=>!target.pathname.startsWith('/login'),{waitUntil:'commit',timeout:40000})
        .then(()=>({type:'redirect'})),
       alert.waitFor({state:'visible',timeout:40000}).then(()=>({type:'error'})),
      ])
      await loginForm.locator('button[type="submit"]').click()
      const outcome=await outcomePromise
      if(outcome.type==='redirect'){
       signedIn=true
       if(attempt===2)console.warn('QA_RECOVERED_TRANSIENT_LOGIN '+role.role+' '+locale+' '+viewport.width)
       continue
      }
      const code=await alert.getAttribute('data-login-error-code')
      const message=(await alert.innerText()).trim().slice(0,160)
      const temporaryAuthFailure=['unexpected_action_failure','auth_temporarily_unavailable','auth_rate_limited'].includes(code)
      if(!temporaryAuthFailure||attempt===2)
       throw Error('Login rejected for '+role.role+'; code='+code+'; message='+message)
      // Retry only explicitly classified upstream outages / transport errors.
      // Invalid credentials and role denials always fail immediately.
      // Retrying never counts as success until a real session is verified.
      console.warn('QA_RETRY_TRANSIENT_LOGIN '+role.role+' '+locale+' '+viewport.width+' code='+code)
      await new Promise(resolve=>setTimeout(resolve,code==='auth_rate_limited'?3000:1500))
     }catch(error){
      throw Error('Login navigation failed for '+role.role+'; '+scrub(error))
     }
    }
    assert.ok(signedIn,'Login did not settle as authenticated')
    assert.ok(!new URL(page.url()).pathname.startsWith('/login'),'Login did not complete')
    // Never expose cookie values. Missing SSR cookies explain login loops.
    auditStage='login-session'
    const cookieNames=(await context.cookies(BASE)).map(cookie=>cookie.name)
    assert.ok(cookieNames.some(name=>/^sb-[a-z0-9]+-auth-token(?:\.\d+)?$/i.test(name)),
     'Login redirect completed but browser has no Supabase SSR authentication cookie')
    mark(role.role,locale,viewport,'authenticated',new URL(page.url()).pathname)
    // Initial SSR language can be replaced after a static login redirect.
    // Device-language hydration updates <html lang> asynchronously; check the
    // final applied locale, never a racing first frame. A persistent mismatch
    // remains a hard QA failure after this bounded hydration grace period.
    try{
     await page.waitForFunction(expected=>
      document.documentElement.lang.toLowerCase().split('-')[0]===expected,
      locale,{timeout:7000})
    }catch{
     const htmlLocale=(await page.locator('html').getAttribute('lang')||'').split('-')[0]
     const workerBody=(await page.locator('body').innerText().catch(()=>''))||''
     if(/Error 1102|Worker exceeded resource limits/i.test(workerBody))
      throw Error('Cloudflare Worker 1102 after login; verify Main CPU/memory outcomes')
     throw Error('App language mismatch after hydration: '+htmlLocale+' !== '+locale)
    }
    auditStage='authenticated-routes'
    if(addressLookup&&role.role==='staff'&&i===0){
     const addressPath='/api/geocode/autocomplete?q=Grote+Markt+Leuven&lang=nl'
     try{
      // One fixed public landmark: no contact details and no real user's input.
      const lookup=await page.evaluate(async path=>{
       const response=await fetch(path,{cache:'no-store',signal:AbortSignal.timeout(10_000)})
       const payload=await response.json().catch(()=>null)
       const found=response.ok&&Array.isArray(payload?.results)&&payload.results.some(row=>
        row?.countryCode==='BE'&&typeof row?.formatted==='string'&&/leuven/i.test(row.formatted)&&
        Number.isFinite(row.latitude)&&Number.isFinite(row.longitude))
       return {status:response.status,unconfigured:payload?.code==='lookup_unconfigured',found,
        source:response.ok?(payload?.source==='ngi-be'?'ngi-be':'geoapify'):null}
      },addressPath)
      const result=lookup.found?'verified':lookup.unconfigured?'unconfigured':'not-verified'
      console.log('MAIN_PUBLIC_ADDRESS_LOOKUP '+JSON.stringify({result,status:lookup.status,source:lookup.source}))
      assert.equal(lookup.found,true,'Signed Main address lookup not verified')
      mark(role.role,locale,viewport,'public-address-lookup','/api/geocode/autocomplete')
     }catch(error){await recordFailure(page,role.role,locale,viewport,'public-address-lookup',error)}
    }
    for(const path of role.allowed){
     try{
      // Without a live assignment, the Tasks route deliberately redirects
      // ordinary Staff to Events. Test that exact documented fallback only.
      const acceptedPaths=role.role==='staff'&&path==='/tasks'?['/tasks','/events']:[path]
      await assertAllowed(page,path,acceptedPaths)
      mark(role.role,locale,viewport,'allowed',path)
     }catch(error){await recordFailure(page,role.role,locale,viewport,'allow-'+path,error)}
    }
    if(published&&role.role==='head_admin'){
     try{await assertAdminBookingPrerequisite(page,role.role,locale,viewport)}
     catch(error){await recordFailure(page,role.role,locale,viewport,'admin-contract-prerequisite',error)}
    }
    if(role.role==='head_admin'||role.role==='administration'||
      published&&(role.role==='left_hand'||role.role==='right_hand')){
     let administrationPhase
     try{
      await assertAdministrationClickWorkflows(page,role.role,locale,viewport,phase=>{administrationPhase=phase})
     }catch(error){
      await recordFailure(page,role.role,locale,viewport,'administration-click-workflows',error,administrationPhase)
     }
    }
    for(const path of role.denied){
     try{
      await assertDenied(page,path)
      mark(role.role,locale,viewport,'denied',path)
     }catch(error){await recordFailure(page,role.role,locale,viewport,'deny-'+path,error)}
    }
    if(published){
     // Dedicated read-only checks: denied Maker views must not leak data,
     // and an unknown report must return not-found without creating a report.
     for(const [name,path,expected] of [
      ['maker-source-access','/api/god/source',[401,403]],
      ['maker-sql-access','/api/god/sql',[401,403]],
      ['maker-error-report-access','/api/god/error-reports',[401,403]],
      ['unknown-own-error-report','/api/error-reports?id='+randomUUID(),[404]],
     ]){
      try{
       const status=await page.evaluate(async path=>
        (await fetch(path,{cache:'no-store',credentials:'same-origin',redirect:'error',signal:AbortSignal.timeout(10000)})).status,path)
       if(!expected.includes(status))throw Object.assign(new Error('Unexpected HTTP verdict'),{name:'HTTP-'+status})
       mark(role.role,locale,viewport,name,path.split('?')[0])
      }catch(error){await recordFailure(page,role.role,locale,viewport,name,error)}
     }
     if(failedRequests.size)await recordFailure(page,role.role,locale,viewport,'same-origin-server-errors',
      Object.assign(new Error('A Main request failed'),{name:[...failedRequests].sort().join(',')}),undefined,failedAssets)
    }
    if(browserErrors.length)throw Error('Browser runtime exceptions: '+browserErrors.slice(0,3).join('; '))
   }catch(error){
    await recordFailure(page,role.role,locale,viewport,published?auditStage:'login-or-runtime',error,undefined,failedAssets)
   }
   }finally{
    await context.close()
   }
 }
}

let pool=null,sessionCoverage=null
try{
 const auditRoles=roles.map((role,index)=>({role,index}))
 pool=await runRolePool(auditRoles,roleConcurrency,auditRole,({item,error})=>{
  if(!error)return
  const issue={role:item.role.role,step:'browser-context',description:published?(error?.name||'journey failed'):scrub(error)}
  errors.push(issue)
  console.error('FAIL '+JSON.stringify(issue))
 })
 const expected=auditRoles.flatMap(({role,index})=>viewports.map((viewport,i)=>
  mainAuditSessionKey(role.role,mainAuditLocale(index,i,localePhase),viewport)))
 const actual=startedSessions.map(({role,locale,viewport})=>mainAuditSessionKey(role,locale,viewport))
 sessionCoverage=verifyExactCoverage(expected,actual)
 if(!sessionCoverage.complete){
  const issue={step:'session-matrix',description:'Main audit did not start every planned session exactly once',...sessionCoverage}
  errors.push(issue)
  console.error('FAIL '+JSON.stringify(issue))
 }
}finally{
 await browser.close()
 const elapsedMs=Math.round(performance.now()-auditStarted)
 const report={
  run_type:published?'published-main-readonly':'explicit-main-only-browser-qa',
  target:BASE,
  scope:published?'14 separate sessions: 7 operational roles × 2 responsive viewports; 4 locales rotated; signed login, protected navigation and read-only Administration clicks; no business writes'+(addressLookup?'; one public landmark lookup':''):'14 separate sessions: 7 operational roles × 2 responsive viewports; locales rotated NL/FR/EN/DE; login, route access/denial plus real Administration category, subtab, event-draft and contract-create navigation (read-only)',
  roles:roles.map(r=>r.role),locales,viewports,startedSessions,localePhase,
  roleLocaleViewportSlots:roles.length*locales.length*viewports.length,
  roleConcurrency,peakParallelRoles:pool?.peak??null,elapsedMs,sessionCoverage,
  revisionEvidence:published?'Workflow verifies and records the intended Git revision. The browser checks the stable Main origin, which does not itself attest to a Worker version.':undefined,
  passed:results.length,failed:errors.length,results,errors,
  limitations:'Not Maker; not production; creation forms are inspected but never submitted; no actual event, contract, payment, notification or destructive E2E. Login may write expected Supabase sessions and login audit. No external feature validation apart from an explicitly enabled public landmark lookup.'
 }
 await writeFile(dir+'/report.json',JSON.stringify(report,null,2)+'\n')
 console.log('QA MAIN BROWSER RESULT: '+JSON.stringify({roles:roles.length,sessions:startedSessions.length,passed:results.length,failed:errors.length}))
 console.log('QA MAIN AUDIT TIMING: '+JSON.stringify({elapsedMs,roleConcurrency,peakParallelRoles:pool?.peak??null}))
}
if(errors.length)process.exitCode=1
