import {anonymousEntryFingerprint,publicEntryCases,readyAnonymousEntry,samePublicEntryDestination} from './qa-local-public-entry-parity.mjs'
// Local browser parity, using the actual Next source and built Vite UI.
// The test-only read adapter invokes real native handlers with freshly
// verified signed local cookies. It is NOT a deployed Worker or auth test.
// No remote endpoint or production credentials, no public write enablement.
import assert from 'node:assert/strict'
import {spawn,execFileSync} from 'node:child_process'
import {resolve} from 'node:path'
import {runRolePool,verifyExactCoverage} from './qa-role-pool.mjs'
import {extraStaticByRole,expectedExtraStaticAlias} from './qa-extra-static-route-cases.mjs'
import {readDynamicRouteFixtures} from './qa-local-dynamic-route-cases.mjs'
import {withDeadline} from './qa-browser-deadline.mjs'
import {mayRetryOwnerLookup} from './qa-login-recovery.mjs'
import {mkdirSync,writeFileSync} from 'node:fs'
import {chromium} from 'playwright'
import {createServerClient,parseCookieHeader} from '@supabase/ssr'
import {parseIdentity,isActive} from '../src/shared/identity.ts'
import {nativeOriginalViewData} from '../src/api/native-original-view-data.ts'
import {pushConfigResponse} from '../src/api/native-main-reads.ts'
import {nativePortalSwitchResponse} from '../src/api/native-standalone-routes.ts'
import {makerReadResponse} from '../src/api/native-maker-reads.ts'
import {administrationReportResponse} from '../src/api/native-administration-reports.ts'
import {nativeBankStatementRegister,nativeProviderSettlementRegister} from '../src/api/native-bank-settlement-registers.ts'
import {nativeAdministrationPermission} from '../src/api/native-admin-document-routes.ts'
import {nativePontoGet} from '../src/api/native-ponto-integration.ts'
const root=resolve(import.meta.dirname,'../..'),source='http://127.0.0.1:3000',candidate='http://127.0.0.1:4176',dbUrl='http://127.0.0.1:54321'
const key=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY||'',password=process.env.BOT_TEST_PASSWORD||''
assert.equal(process.env.BOT_SUPABASE_URL,dbUrl)
assert.equal(process.env.NEXT_PUBLIC_SUPABASE_URL,dbUrl)
assert.equal(process.env.VITE_SUPABASE_URL,dbUrl)
assert.equal(process.env.VITE_SUPABASE_ANON_KEY,key)
assert.equal(process.env.VITE_MIGRATION_ALLOW_WRITES,'false')
assert.equal(process.env.NEXT_PUBLIC_APP_URL,source)
assert.ok(key&&key!==process.env.BOT_SERVICE_ROLE_KEY&&password.length>=24)
const cases=[
 {role:'head_admin',portal:'admin',email:'bot-01-admin-nl@bots.uptilldawn.test',paths:[
  '/admin/management','/admin/time-records','/admin','/admin/health','/admin/platform',
  '/events','/inventory','/portals/administration/modules/invoices',
  '/portals/administration/modules/banking','/portals/administration/modules/ticketing']},
 {role:'left_hand',portal:'administration',email:'bot-06-staff-fr@bots.uptilldawn.test',paths:[
  '/portals/administration/rosters','/portals/administration/modules/contracts',
  '/portals/administration/overview','/portals/administration/modules/events']},
 {role:'right_hand',portal:'administration',email:'bot-07-staff-en@bots.uptilldawn.test',paths:[
  '/portals/administration/personnel','/portals/administration/modules/inventory',
  '/portals/administration/modules/documents','/portals/administration/modules/staff']},
 {role:'administration',portal:'administration',email:'bot-04-staff-de@bots.uptilldawn.test',paths:[
  '/portals/administration/finance','/portals/administration/modules/artists',
  '/portals/administration/modules/invoices','/portals/administration/timesheets',
  '/portals/administration/modules/tasks','/portals/administration/modules/automations',
  '/portals/administration/modules/reports','/portals/administration/modules/settings']},
 {role:'responsible',portal:'responsible',email:'bot-02-responsible-fr@bots.uptilldawn.test',paths:[
  '/workplaces','/shifts','/briefings','/crew','/help','/incidents','/timesheets']},
 {role:'staff',portal:'staff',email:'bot-03-staff-en@bots.uptilldawn.test',paths:[
  '/tasks','/timesheets','/notifications','/events','/settings','/sync','/briefings']},
 {role:'promotion',portal:'promotion',email:'bot-05-staff-nl@bots.uptilldawn.test',paths:[
  '/portals/promotion/tasks','/portals/promotion/chats','/portals/promotion/notifications',
  '/portals/promotion/staff']},
]

assert.equal(cases.length,7)
assert.equal(cases.reduce((n,c)=>n+c.paths.length,0),44)
const extendedStatic=process.env.UPT_LOCAL_EXTEND_STATIC_ROUTES==='1'
if(extendedStatic){
 const additions=Object.values(extraStaticByRole).flat()
 assert.equal(additions.length,51)
 assert.equal(new Set(additions).size,51)
 const baseline=new Set(cases.flatMap(role=>role.paths))
 assert.ok(additions.every(path=>!baseline.has(path)),'EXTRA_STATIC_MUST_NOT_DUPLICATE_ORIGINAL_COMPARISONS')
 for(const role of cases){
  const paths=extraStaticByRole[role.role]??[]
  // No previous navigation may change the saved workspace for the explicit
  // Head-root case. Ordinary staff/responsible login landings are independent.
  if(paths.includes('/'))role.paths.unshift('/')
  role.paths.push(...paths.filter(path=>path!=='/'))
 }
}

const extendedDynamic=process.env.UPT_LOCAL_EXTEND_DYNAMIC_ROUTES==='1'
if(extendedDynamic){
 assert.ok(extendedStatic,'DYNAMIC_FIXTURES_REQUIRE_STATIC_COVERAGE_BASE')
 const casesByRole=readDynamicRouteFixtures(root)
 assert.equal(new Set(Object.values(casesByRole).flat()).size,7)
 for(const role of cases)role.paths.push(...(casesByRole[role.role]??[]))
}

// These are invalid slugs inside existing protected wildcard routes,
// not substitutes for valid data-backed pages. Keep the 404 checks separate.
const fallbackPaths=process.env.UPT_LOCAL_EXTEND_FALLBACK_ROUTES==='1'
 ? ['/portals/qa-unlisted-portal','/portals/administration/modules/qa-unlisted-module'] : []
if(fallbackPaths.length)assert.ok(extendedDynamic,'FALLBACK_REQUIRES_DYNAMIC_COVERAGE_BASE')
const devices=[{name:'desktop',viewport:{width:1440,height:900}},{name:'mobile',viewport:{width:390,height:844},isMobile:true,hasTouch:true}]
const locales=['nl','fr','en','de']
const rows=[],failures=[],loginChecks=[],loginTransientAttempts=[],blockedRoutes=new Set(),readRouteFailures=new Set()
const exactAliases={'/shifts':'/workplaces','/admin/management':'/admin','/admin/health':'/admin','/portals/administration/overview':'/portals/administration'}
const expectedHidden={responsible:['/workplaces','/shifts','/briefings'],staff:['/briefings']}
const maker={role:'maker',portal:'admin',email:'bot-16-maker@bots.uptilldawn.test',paths:[]}
const allRoles=[...cases,maker]
const parallelism=Number(process.env.UPT_LOCAL_BROWSER_PARALLELISM||'3')
assert.ok(Number.isInteger(parallelism)&&parallelism>=1&&parallelism<=3,'LOCAL_BROWSER_PARALLELISM_RANGE')
assert.equal(new Set(allRoles.map(r=>r.email)).size,8,'EACH_ROLE_REQUIRES_DISTINCT_ACCOUNT')
const scenarioKey=x=>[x.role,x.kind,x.language,x.device,x.kind==='landing'?'landing':x.path].join('|')
const planned=allRoles.flatMap(role=>role.role==='maker'?devices.map(d=>scenarioKey({role:role.role,kind:'maker-choice',language:'nl',device:d.name,path:'/maker-mode'})):[...locales.flatMap(language=>devices.map(d=>scenarioKey({role:role.role,kind:'landing',language,device:d.name}))),...devices.flatMap(d=>role.paths.map(path=>scenarioKey({role:role.role,kind:'deep',language:'nl',device:d.name,path})))])
for(const device of devices)for(const path of fallbackPaths)planned.push(scenarioKey({role:'administration',kind:'fallback',language:'nl',device:device.name,path}))
const plannedLogins=allRoles.flatMap(r=>['browser-form','original-http-session'].map(kind=>r.role+'|'+kind))
// 146 original comparisons, plus desktop/mobile coverage of 51 signed
// static paths, seven data-bound routes and two unknown-route outcomes.
assert.equal(planned.length,146+(extendedStatic?102:0)+(extendedDynamic?14:0)+fallbackPaths.length*2)
assert.equal(new Set(planned).size,planned.length)
const reportDir=resolve(root,'test-results/phase-two-three-local-native')
mkdirSync(reportDir,{recursive:true})
const binding={validatedSha:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),runId:process.env.GITHUB_RUN_ID||null,runAttempt:process.env.GITHUB_RUN_ATTEMPT||null}
const preview=spawn(process.execPath,[resolve(root,'modern/node_modules/vite/bin/vite.js'),'preview','--host','127.0.0.1','--port','4176','--strictPort'],{cwd:resolve(root,'modern'),stdio:'ignore'})
let browser
const fetchBefore=globalThis.fetch
const activeStages=new Map()
const limit=(label,fn,ms=10000)=>withDeadline(label,fn,ms)
const stage=(role,name)=>{activeStages.set(role,name);console.log('LOCAL_BROWSER_STAGE '+role+' '+name)}
const closeContext=context=>limit('CONTEXT_CLOSE',()=>context.close(),5000)
const newContext=async options=>{
 const context=await limit('CONTEXT_CREATE',()=>browser.newContext(options),10000)
 context.setDefaultTimeout(8000)
 context.setDefaultNavigationTimeout(15000)
 return context
}
const newPage=context=>limit('PAGE_CREATE',()=>context.newPage(),10000)
// All native server-side read handlers are network-isolated too.
globalThis.fetch=(input,init)=>{
 const url=new URL(input instanceof Request?input.url:String(input))
 if(![source,candidate,dbUrl].includes(url.origin))throw Error('NONLOCAL_NETWORK_BLOCKED')
 const callerSignal=init?.signal||(input instanceof Request?input.signal:null)
 const timeout=AbortSignal.timeout(8000)
 return fetchBefore(input,{...init,signal:callerSignal?AbortSignal.any([callerSignal,timeout]):timeout,redirect:'error'})
}
const deny=(status=503)=>Response.json({error:'local_read_adapter_unavailable'},{status})
async function readAdapter(request){
 const url=new URL(request.url),cookie=request.headers.get('cookie')||''
 const jar=new Map(parseCookieHeader(cookie).map(x=>[x.name,x.value||'']))
 const db=createServerClient(dbUrl,key,{cookies:{getAll:()=>Array.from(jar,([name,value])=>({name,value})),setAll:changes=>{for(const x of changes)jar.set(x.name,x.value)}}})
 const {data:{user},error:ue}=await db.auth.getUser()
 const {data,error}=await db.rpc('upt_current_session_context')
 const identity=parseIdentity(Array.isArray(data)?data[0]:null)
 if(ue||error||!user||!identity||identity.id!==user.id||!isActive(identity))return deny(401)
 if(request.method==='POST'&&url.pathname==='/api/migration/view-data')return nativeOriginalViewData(db,identity,request,cookie,{})
 if(request.method==='GET'&&url.pathname==='/api/push/config')return pushConfigResponse(db)
 if(request.method==='GET'&&url.pathname==='/api/administration/provider-mappings')return administrationReportResponse(db,'provider-mappings',request.url)
 if(request.method==='GET'&&url.pathname==='/api/administration/provider-transactions')return administrationReportResponse(db,'provider-transactions',request.url)
 if(request.method==='GET'&&url.pathname==='/api/administration/integrations/ponto')return nativePontoGet(db,{})
 if(request.method==='GET'&&['/api/administration/bank-statements','/api/administration/provider-settlements'].includes(url.pathname)){
  const permitted=await nativeAdministrationPermission(db)
  if(permitted!==200)return Response.json({error:'access_denied'},{status:permitted})
  return url.pathname.endsWith('/bank-statements')?nativeBankStatementRegister(db):nativeProviderSettlementRegister(db)
 }
 if(request.method==='GET'&&url.pathname.startsWith('/portals/switch/'))return nativePortalSwitchResponse(db,identity,request,url.pathname.split('/').at(-1))
 if(request.method==='GET'&&['/api/god/automation-rules','/api/god/preview-role','/api/god/rules','/api/god/data','/api/god/error-reports'].includes(url.pathname))return makerReadResponse(db,request,cookie,url.pathname)
 // Unimplemented local routes remain explicitly blocked. Never forward
 // to the original or remote Worker, never return invented success.
 blockedRoutes.add(request.method+' '+url.pathname)
 return deny()
}
async function protect(context,which){
 await limit('ROUTE_REGISTER',()=>context.route('**/*',async route=>{
  const incoming=route.request(),url=new URL(incoming.url())
  if(url.origin===dbUrl)return limit('ROUTE_CONTINUE_DB',()=>route.continue(),5000).catch(()=>{})
  if(url.origin!==which)return limit('ROUTE_BLOCK_EXTERNAL',()=>route.abort('blockedbyclient'),3000).catch(()=>{})
  if(which!==candidate||!url.pathname.startsWith('/api/')&&!url.pathname.startsWith('/portals/switch/'))return limit('ROUTE_CONTINUE_APP',()=>route.continue(),5000).catch(()=>{})
  try{
   const headers=await limit('ROUTE_HEADERS',()=>incoming.allHeaders(),4000)
   const options={method:incoming.method(),headers}
   if(!['GET','HEAD'].includes(options.method))options.body=incoming.postDataBuffer()||undefined
   const response=await limit('SIGNED_READ_ADAPTER',()=>readAdapter(new Request(incoming.url(),options)),12000)
   if(response.status>=500)readRouteFailures.add(incoming.method()+' '+url.pathname+' '+response.status)
   // Keep real statuses and redirect locations, never source-fallback.
   await limit('ROUTE_FULFILL',async()=>route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())}),5000)
  }catch{readRouteFailures.add(incoming.method()+' '+url.pathname+' adapter_failure');await limit('ROUTE_FAILURE_RESPONSE',()=>route.fulfill({status:503,contentType:'application/json',body:'{"error":"local_read_adapter_failed"}'}),3000).catch(()=>route.abort('failed').catch(()=>{}))}
 }),5000)
}
// Do not wait on animation frames or unbounded font promises in background
// browser tabs. Timer polling and independent Node deadlines also protect
// against a nonresponsive browser process. Every timeout remains a failure.
async function ready(page,language){
 const poll=async(label,fn,ms)=>{try{return await limit(label,fn,ms)}catch(error){if(error.name==='TimeoutError')throw Error('DEADLINE_'+label);throw error}}
 const timeout=12000
 await poll('APP_READINESS',()=>page.waitForFunction(()=>{
  if(/^\/(?:login|unauthorized|pending-approval|disabled)(?:\/|$)/.test(location.pathname)||document.querySelector('[data-app-error="true"]'))return true
  if(location.pathname==='/maker-mode')return !!document.querySelector('main h1, h1')
  return !!document.querySelector('[data-app-shell-ready="true"]')&&!document.querySelector('[data-route-loading="true"]')&&!!document.querySelector('main')
 },null,{timeout,polling:150}),timeout+1000)
 assert.ok(!/^\/(?:login|unauthorized|pending-approval|disabled)(?:\/|$)/.test(new URL(page.url()).pathname),'UNEXPECTED_AUTH_REDIRECT')
 assert.equal(await limit('APP_ERROR_CHECK',()=>page.locator('[data-app-error="true"]').count(),3000),0,'APP_RENDER_ERROR')
 await poll('LOCALE_READINESS',()=>page.waitForFunction(lang=>document.documentElement.lang.split('-')[0]===lang,language,{timeout:6000,polling:150}),7000)
 await poll('FONT_READINESS',()=>page.waitForFunction(()=>document.fonts.status==='loaded',null,{timeout:4000,polling:150}),5000)
}
async function readyOfficeBriefing(page){
 const form='[data-briefing-workspace="true"] form button[data-briefing-create="true"]:enabled'
 await limit('OFFICE_BRIEFING_FORM',()=>page.locator(form).waitFor({state:'visible',timeout:11000}),12000)
 // Do not count the usable form alone as complete parity: the seeded
 // operational checklist section must also load, without its error state.
 await limit('OFFICE_BRIEFING_CHECKLISTS',()=>page.locator('[data-briefing-checklists="true"] [data-operational-checklist-ready="true"]').waitFor({state:'visible',timeout:10000}),11000)
 assert.equal(await page.locator('[data-briefing-checklists-pending],[data-operational-checklist-error]').count(),0,'APP_RENDER_ERROR_OFFICE_BRIEFING_CHECKLIST')
}
async function view(page){
 return limit('VIEW_FINGERPRINT',()=>page.evaluate(()=>{
  const clean=value=>(value||'').replace(/\s+/g,' ').replace(/\b\d+\b/g,'#').trim()
  const visible=e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);return r.width>0&&r.height>0&&s.display!=='none'&&s.visibility!=='hidden'}
  const list=(selector,fn)=>[...document.querySelectorAll(selector)].filter(visible).map(fn)
  const label=e=>clean(e.getAttribute('aria-label')||e.textContent)
  const control=e=>({tag:e.tagName,label:label(e),href:e.getAttribute('href'),disabled:e.disabled||e.getAttribute('aria-disabled')==='true',expanded:e.getAttribute('aria-expanded')})
  return {path:location.pathname,headings:list('main h1,main h2',label),nav:list('nav a,nav button,header a,header button',control),controls:list('main a[href],main button,main [role="button"]',control),
   featureHidden:list('main [data-feature-hidden="true"]',e=>clean(e.textContent)),
   fields:list('main input,main textarea,main select',e=>({tag:e.tagName,name:e.getAttribute('name'),type:e.getAttribute('type'),required:e.required,disabled:e.disabled})).filter(e=>!(e.name||'').startsWith('$ACTION')),
   layout:list('header,nav,main,main h1,main h2',e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);const round=n=>Math.round(n/2)*2;return {tag:e.tagName,x:round(r.x),y:round(r.y),w:round(r.width),h:round(r.height),font:s.fontSize,color:s.color,background:s.backgroundColor}})}
 }),5000)
}
function record(meta,error){
 if(error){
  // Only controlled stage names, not raw browser messages, tokens or URLs.
  const reason=String(error?.message||'FAILED').split('\n')[0]
  const safe=/^(?:PARITY_MISMATCH|UNEXPECTED_AUTH_REDIRECT|APP_RENDER_ERROR|SOURCE_HTTP|CANDIDATE_HTTP|SOURCE_LOGIN|DEADLINE_|BROWSER_JS_ERROR|NO_MOBILE_OVERFLOW|MISSING_CONTROL|LOCALE_|UNEXPECTED_ROUTE)/.test(reason)?reason.slice(0,160):String(error?.name||'Error')
  failures.push({...meta,reason:safe});console.error('LOCAL_BROWSER_FAIL '+JSON.stringify({...meta,reason:safe}))
 }else{rows.push(meta);console.log('LOCAL_BROWSER_PASS '+JSON.stringify(meta))}
 writeReport()
}
async function notificationSnapshot(page){
 const cookies=await limit('NOTIFICATION_COOKIES',()=>page.context().cookies(source),5000)
 const db=createServerClient(dbUrl,key,{cookies:{getAll:()=>cookies.map(({name,value})=>({name,value})),setAll:()=>{}}})
 const {data:{user},error}=await limit('NOTIFICATION_USER',()=>db.auth.getUser(),10000)
 if(error||!user)throw Error('SOURCE_LOGIN_NOTIFICATION_IDENTITY')
 const [rows,badge]=await limit('NOTIFICATION_SNAPSHOT',()=>Promise.all([
  db.from('crew_notifications').select('id,read_at,created_at,kind').eq('user_id',user.id).neq('kind','error_report').order('created_at',{ascending:false}).order('id',{ascending:false}).limit(51),
  db.rpc('upt_notification_badge_count')
 ]),10000)
 if(rows.error||badge.error)throw Error('DEADLINE_NOTIFICATION_SNAPSHOT_UNAVAILABLE')
 return JSON.stringify({rows:rows.data,badge:badge.data})
}
async function compareFallback(a,b,path,device){
 const meta={role:'administration',kind:'fallback',language:'nl',device:device.name,path}
 const read=async(page,origin)=>{
  const response=await limit('FALLBACK_NAVIGATION',()=>page.goto(origin+path,{waitUntil:'domcontentloaded',timeout:15000}),16000)
  // Next can stream its 404 UI with status 200. Both statuses are recorded
  // separately from the visible error, then compared exactly.
  if(!response||![200,404].includes(response.status()))throw Error('PARITY_MISMATCH fallback-http-response')
  const heading=page.getByRole('heading',{name:'404',exact:true})
  const explanation=page.getByText('This page could not be found.',{exact:true})
  await limit('FALLBACK_VISUAL',()=>Promise.all([heading.waitFor({state:'visible'}),explanation.waitFor({state:'visible'})]),9500)
  if(page.url()!==origin+path)throw Error('UNEXPECTED_ROUTE_FALLBACK')
  // The streamed Next fallback can replace its initial visible heading during
  // hydration. Get a fresh connected, painted heading and all metadata within
  // one DOM read; an empty style is not allowed as a parity result.
  const snapshot=await limit('FALLBACK_STATE',()=>page.waitForFunction(()=>{
   const headings=Array.from(document.querySelectorAll('h1')).filter(e=>e.textContent?.trim()==='404')
   const e=headings.find(h=>h.isConnected&&h.getBoundingClientRect().width>0&&h.getBoundingClientRect().height>0)
   if(!e)return false
   const style=getComputedStyle(e)
   if(!style.fontSize||!style.color||style.visibility!=='visible')return false
   return {font:style.fontSize,color:style.color,robots:Array.from(document.querySelectorAll('meta[name=robots]')).some(x=>x.content.toLowerCase().includes('noindex')),
    mobileOverflow:document.documentElement.scrollWidth-document.documentElement.clientWidth>4}
  },null,{timeout:5000,polling:150}),6000)
  const state=await limit('FALLBACK_SNAPSHOT',()=>snapshot.jsonValue(),3000)
  return {...state,status:response.status()}
 }
 stage(meta.role,'fallback:'+device.name+':'+path)
 try{
  const [expected,actual]=await Promise.all([read(a,source),read(b,candidate)])
  const diff=Object.keys(expected).filter(key=>expected[key]!==actual[key])
  if(diff.length){
   console.error('LOCAL_BROWSER_FALLBACK_DETAIL '+JSON.stringify({device:device.name,path,expected,actual,diff}))
   throw Error('PARITY_MISMATCH fallback-'+diff.join(','))
  }
  record({...meta,viewState:'not-found',httpStatus:expected.status,noindex:expected.robots})
 }catch(error){record(meta,error)}
}

async function compare(a,b,path,meta,attempt=0){
 stage(meta.role,'compare:'+meta.kind+':'+meta.language+':'+meta.device+':'+path)
 let phase='source'
 // If this exact route stalls, record unfinished *classes* of isolated
 // requests. Never log query strings, media paths, payloads or credentials.
 const pending=new Map(),attempted=new Map(),checklistResponses=[],checklistHttpErrors=[]
 const trace=path==='/portals/administration/modules/briefings'
 const observe=request=>{
  const url=new URL(request.url())
  if(url.origin!==dbUrl)return
  const label=url.pathname.startsWith('/storage/v1/')?'storage':url.pathname.match(/^\/rest\/v1\/(?:rpc\/)?([a-z0-9_]+)$/)?.[1]
  if(!label)return
  pending.set(request,label);attempted.set(label,(attempted.get(label)??0)+1)
 }
 const settled=request=>pending.delete(request)
 const checklistResources=new Set(['operational_checklists','operational_checklist_templates','checklist_items'])
 const reportResponse=response=>{
  const label=pending.get(response.request())
  if(!checklistResources.has(label))return
  const status=response.status()
  const row={label,status}
  checklistResponses.push(row)
  if(status>=400)checklistHttpErrors.push({response,row})
 }
 const reportFailure=request=>{
  const label=pending.get(request)
  if(checklistResources.has(label)){
   const error=request.failure()?.errorText
   checklistResponses.push({label,status:0,error:/^net::ERR_[A-Z_]+$/.test(error??'')?error:'request_failed'})
  }
  settled(request)
 }
 if(trace){b.on('request',observe);b.on('response',reportResponse);b.on('requestfinished',settled);b.on('requestfailed',reportFailure)}
 try{
  const snapshot=path==='/notifications'?await notificationSnapshot(a):null
  const ra=await limit('SOURCE_NAVIGATION',()=>a.goto(source+path,{waitUntil:'domcontentloaded',timeout:15000}),16000)
  if(!ra||ra.status()>=400)throw Error('SOURCE_HTTP_'+ra?.status())
  phase='source-ready'
  // A known route alias must settle at its reviewed destination. Direct
  // Administration Sales now stays on its own scoped report route.
  const alias=exactAliases[path]??(extendedStatic?expectedExtraStaticAlias(meta.role,meta.kind,path):undefined)
  if(alias)await limit('SOURCE_ALIAS_REDIRECT',()=>a.waitForURL(u=>u.pathname===alias,{timeout:8000}),9000)
  await ready(a,meta.language)
  if(trace)await readyOfficeBriefing(a)
  const finalPath=new URL(a.url()).pathname
  if(alias&&finalPath!==alias)throw Error('UNEXPECTED_ROUTE_SOURCE_ALIAS')
  if(finalPath!==path&&finalPath!==alias&&!(path==='/incidents'&&finalPath==='/events'))throw Error('UNEXPECTED_ROUTE_SOURCE')
  phase='candidate'
  const rb=await limit('CANDIDATE_NAVIGATION',()=>b.goto(candidate+path,{waitUntil:'domcontentloaded',timeout:15000}),16000)
  if(!rb||rb.status()>=400)throw Error('CANDIDATE_HTTP_'+rb?.status())
  if(finalPath!==path)await limit('CANDIDATE_REDIRECT',()=>b.waitForURL(u=>u.pathname===finalPath,{timeout:8000}),9000)
  phase='candidate-ready'
  await ready(b,meta.language)
  if(trace)await readyOfficeBriefing(b)
  if(meta.role==='administration'&&path==='/portals/administration/sales'){
   // An identical empty shell or silent redirect is not a valid match.
   await limit('ADMINISTRATION_SALES_CONTENT',()=>Promise.all([a,b].flatMap(page=>[
    page.locator('[data-sales-report]:visible').waitFor({state:'visible'}),
    page.locator('[data-sales-scope="assigned"]:visible').waitFor({state:'visible'}),
   ])),9000)
  }
  phase='comparison'
  let expected=await view(a),actual=await view(b),deadline=Date.now()+10000
  while(JSON.stringify(expected)!==JSON.stringify(actual)&&Date.now()<deadline){
   await new Promise(r=>setTimeout(r,300));expected=await view(a);actual=await view(b)
  }
  const diff=Object.keys(expected).filter(k=>JSON.stringify(expected[k])!==JSON.stringify(actual[k]))
  if(snapshot!==null){
   const after=await notificationSnapshot(a)
   if(snapshot!==after){
    if(attempt>=1)throw Error('PARITY_MISMATCH notification-snapshot-changing')
    console.log('LOCAL_NOTIFICATION_SNAPSHOT_CHANGED '+meta.role+' '+meta.device)
    return await compare(a,b,path,meta,attempt+1)
   }
  }
  if(diff.length){
   const layoutDifferences=diff.includes('layout')?expected.layout.map((item,i)=>({i,expected:item,actual:actual.layout[i]??null})).filter(x=>JSON.stringify(x.expected)!==JSON.stringify(x.actual)).slice(0,4):[]
   console.error('LOCAL_BROWSER_PARITY_DETAIL '+JSON.stringify({role:meta.role,path,device:meta.device,diff,layoutDifferences}))
   throw Error('PARITY_MISMATCH '+diff.join(','))
  }
  if(meta.device==='mobile')for(const page of [a,b])if(await limit('MOBILE_OVERFLOW',()=>page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth>4),4000))throw Error('NO_MOBILE_OVERFLOW')
  if(!expected.headings.length&&!expected.controls.length){
   // The original shell can explicitly hide a feature for a verified role.
   // A nonempty, matching access-denial state is not a blank screen.
   // Do not permit arbitrary empty routes or hidden admin content.
   if(!expectedHidden[meta.role]?.includes(path)||expected.featureHidden.length!==1||!expected.featureHidden[0]||actual.featureHidden.length!==1)throw Error('MISSING_CONTROL')
   record({...meta,viewState:'role-hidden'})
  }else record({...meta,viewState:'content'})
 }catch(error){
  if(phase==='candidate-ready'||phase==='source-ready'){
   const page=phase==='candidate-ready'?b:a
   const flags=await limit('READINESS_DIAGNOSTICS',()=>page.evaluate(()=>({shell:!!document.querySelector('[data-app-shell-ready="true"]'),loading:!!document.querySelector('[data-route-loading="true"]'),error:!!document.querySelector('[data-app-error="true"]'),main:!!document.querySelector('main'),briefingForm:!!document.querySelector('[data-briefing-create]'),briefingChecklistPending:!!document.querySelector('[data-briefing-checklists-pending]'),briefingChecklistError:!!document.querySelector('[data-operational-checklist-error]'),lang:document.documentElement.lang,fonts:document.fonts.status})),3000).catch(()=>null)
   console.error('LOCAL_BROWSER_READINESS_DETAIL '+JSON.stringify({role:meta.role,path,actualPath:new URL(page.url()).pathname,device:meta.device,phase,flags}))
  }
  if(trace&&phase==='candidate-ready'){
   const inFlight={}
   for(const label of pending.values())inFlight[label]=(inFlight[label]??0)+1
   await Promise.all(checklistHttpErrors.map(async({response,row})=>{
    const payload=await limit('CHECKLIST_ERROR_CODE',()=>response.json(),1000).catch(()=>null)
    if(typeof payload?.code==='string'&&/^(?:PGRST[0-9]{3}|[0-9A-Z]{5})$/.test(payload.code))row.code=payload.code
   }))
   console.error('LOCAL_OFFICE_BRIEFING_REQUESTS '+JSON.stringify({device:meta.device,attempted:Object.fromEntries(attempted),inFlight,checklistResponses}))
  }
  record({...meta,stage:phase},error)
 }finally{
  if(trace){b.off('request',observe);b.off('response',reportResponse);b.off('requestfinished',settled);b.off('requestfailed',reportFailure)}
 }
}
// Verify the real original login HTTP transport independently of the browser
// click. Both use the production application's normal signIn implementation.
// A broken browser login remains a hard failure, but cannot hide all of the
// authenticated UI differences behind one common setup failure.
function safeLoginCode(value){
 return typeof value==='string'&&/^[a-z_]{1,80}$/.test(value)?value:'unknown'
}
function checkedLogin(body){
 if(body?.success!==true||typeof body.redirectTo!=='string'||
    !body.redirectTo.startsWith('/')||body.redirectTo.startsWith('//')||
    body.redirectTo.includes('\\')||/^\/(?:login|pending-approval|unauthorized|disabled)(?:\/|$)/.test(body.redirectTo))
  throw Error('SOURCE_LOGIN_RESULT_'+safeLoginCode(body?.code))
 return new URL(body.redirectTo,source)
}
async function verifyCookieIdentity(context,role){
 const cookies=await limit('SESSION_COOKIES',()=>context.cookies(source),5000)
 assert.ok(cookies.some(c=>/^sb-[a-z0-9]+-auth-token(?:\.\d+)?$/i.test(c.name)&&c.value),'SOURCE_LOGIN_COOKIE_MISSING')
 const db=createServerClient(dbUrl,key,{cookies:{getAll:()=>cookies.map(({name,value})=>({name,value})),setAll:()=>{}}})
 const {data:{user},error}=await limit('COOKIE_AUTH_USER',()=>db.auth.getUser(),10000)
 if(error||!user||user.email!==role.email)throw Error('SOURCE_LOGIN_SIGNED_IDENTITY_MISMATCH')
 const {data,error:contextError}=await limit('COOKIE_ROLE_RPC',()=>db.rpc('upt_current_session_context'),10000)
 const identity=parseIdentity(Array.isArray(data)?data[0]:null)
 if(contextError||!identity||identity.id!==user.id||!isActive(identity))throw Error('SOURCE_LOGIN_ROLE_CONTEXT_DENIED')
 if(identity.is_owner!==(role.role==='maker'))throw Error('SOURCE_LOGIN_OWNER_CONTEXT_MISMATCH')
}
// Original HTTP login and real browser interaction are separate acceptance
// checks. Acquire the genuine signed HTTP session FIRST so a stalled
// browser form cannot block all page comparisons. No login bypass or mock.
function loginStep(role,kind,name,operation,ms=10000){
 stage(role.role,kind+':'+name)
 return limit(kind.toUpperCase().replaceAll('-','_')+'_'+name.toUpperCase().replaceAll('-','_'),operation,ms)
}
async function browserLogin(role,expectedLanding){
 let context,phase='context-create',status=null,code=null,failedScripts=0,pageErrors=0,authRequestSeen=false
 const step=(name,fn,ms)=>{phase=name;return loginStep(role,'browser-login',name,fn,ms)}
 try{
  context=await step('context-create',()=>newContext({locale:'nl-BE',serviceWorkers:'block'}),12000)
  await step('route-register',()=>protect(context,source),6000)
  const page=await step('page-create',()=>newPage(context),12000)
  page.on('pageerror',()=>pageErrors++)
  page.on('requestfailed',r=>{if(r.resourceType()==='script'&&new URL(r.url()).origin===source)failedScripts++})
  page.on('request',r=>{if(new URL(r.url()).pathname==='/api/auth/portal-login'&&r.method()==='POST')authRequestSeen=true})
  const response=await step('navigation',()=>page.goto(source+'/login/'+role.portal,{waitUntil:'domcontentloaded',timeout:15000}),16000)
  if(!response||response.status()!==200)throw Error('SOURCE_LOGIN_PAGE_HTTP_'+response?.status())
  await step('hydration',()=>page.locator('form[data-login-hydrated="true"]').waitFor({timeout:8000}),9000)
  await step('email-fill',()=>page.locator('input[name="email"]').fill(role.email,{timeout:5000}),6000)
  await step('password-fill',()=>page.locator('input[name="password"]').fill(password,{timeout:5000}),6000)
  const [login]=await step('submit',()=>Promise.all([
   page.waitForResponse(r=>new URL(r.url()).origin===source&&new URL(r.url()).pathname==='/api/auth/portal-login'&&r.request().method()==='POST',{timeout:12000}),
   page.locator('form button[type="submit"]').click({timeout:8000})
  ]),13000)
  status=login.status()
  if(status!==200)throw Error('SOURCE_LOGIN_HTTP_'+status)
  // The real UI consumes this response and immediately navigates. Chromium
  // can dispose its response body before a second reader (Playwright) can
  // retrieve it. Prove the browser outcome, not a redundant body read.
  await step('redirect-or-error',()=>page.waitForFunction(()=>{
   return !location.pathname.startsWith('/login')||!!document.querySelector('[data-login-error-code]')
  },null,{timeout:10000,polling:100}),11000)
  if(new URL(page.url()).pathname.startsWith('/login')){
   code=safeLoginCode(await step('displayed-error',()=>page.locator('[data-login-error-code]').first().getAttribute('data-login-error-code'),4000))
   throw Error('SOURCE_LOGIN_RESULT_'+code)
  }
  const destination=new URL(page.url())
  if(destination.origin!==source||(expectedLanding&&destination.pathname!==expectedLanding))throw Error('UNEXPECTED_ROUTE_SOURCE_LOGIN')
  await step('verified-cookie',()=>verifyCookieIdentity(context,role),24000)
  await step('authenticated-ready',()=>ready(page,'nl'),27000)
  const cookies=await step('storage-state',()=>context.cookies(source),5000)
  loginChecks.push({role:role.role,kind:'browser-form',outcome:'pass',status,destination:destination.pathname})
  console.log('LOCAL_BROWSER_LOGIN_PASS '+role.role)
  return {landing:destination.pathname,cookies}
 }catch(error){
  const details={role:role.role,kind:'browser-form',outcome:'fail',stage:phase,status,code,failedScripts,pageErrors,authRequestSeen}
  loginChecks.push(details);console.error('LOCAL_BROWSER_LOGIN_DIAGNOSTIC '+JSON.stringify(details))
  record({role:role.role,stage:'source-browser-login-'+phase},error)
 }finally{
  if(context)try{await step('context-close',()=>closeContext(context),6000)}catch(error){record({role:role.role,stage:'browser-login-cleanup'},error)}
 }
}
async function signedState(role,attempt=0){
 let context,phase='context-create',status=null,code=null,retry=false
 const step=(name,fn,ms)=>{phase=name;return loginStep(role,'http-session',name,fn,ms)}
 try{
  context=await step('context-create',()=>newContext({locale:'nl-BE',serviceWorkers:'block'}),12000)
  // APIRequestContext uses the actual original Next handler; it cannot be
  // affected by page routing/interception or browser hydration.
  const login=await step('post',()=>context.request.post(source+'/api/auth/portal-login',{
   multipart:{portal:role.portal,email:role.email,password},
   headers:{Origin:source,'Sec-Fetch-Site':'same-origin',Accept:'application/json'},
   maxRedirects:0,timeout:15000
  }),16000)
  status=login.status()
  const body=await step('response',()=>login.json(),5000)
  code=safeLoginCode(body?.code)
  if(status!==200)throw Error('SOURCE_LOGIN_HTTP_'+status)
  const destination=checkedLogin(body)
  await step('verified-cookie',()=>verifyCookieIdentity(context,role),24000)
  const cookies=await step('storage-state',()=>context.cookies(source),5000)
  loginChecks.push({role:role.role,kind:'original-http-session',outcome:'pass',status,destination:destination.pathname,attempts:attempt+1})
  console.log('LOCAL_ORIGINAL_SESSION_PASS '+role.role)
  // The independent landing comparison must still render and authorize
  // the actual source and candidate pages, including the Maker choice.
  return {landing:destination.pathname,cookies}
 }catch(error){
  const details={role:role.role,kind:'original-http-session',stage:phase,status,code,attempt:attempt+1}
  console.error('LOCAL_ORIGINAL_SESSION_DIAGNOSTIC '+JSON.stringify({...details,errorName:error.name}))
  if(mayRetryOwnerLookup({attempt,stage:phase,status,code})){
   // The original handler explicitly returned a technical lookup failure and
   // signed out. Retry once in a fresh cookie jar, never on denied authority.
   retry=true
   loginTransientAttempts.push({...details,outcome:'retry'})
   console.log('LOCAL_LOGIN_TRANSIENT_RETRY '+JSON.stringify(details))
   writeReport()
  }else{
   loginChecks.push({...details,outcome:'fail'})
   const reason=String(error?.message||'')
   throw Error(/^(?:SOURCE_LOGIN_[A-Z0-9_]+|SOURCE_LOGIN_RESULT_[a-z_]+|DEADLINE_[A-Z0-9_]+)$/.test(reason)?reason:'SOURCE_LOGIN '+phase+' '+error.name)
  }
 }finally{
  if(context)try{await step('context-close',()=>closeContext(context),6000)}catch(error){record({role:role.role,stage:'http-session-cleanup'},error)}
 }
 if(retry){
  await new Promise(resolve=>setTimeout(resolve,500))
  return signedState(role,attempt+1)
 }
 throw Error('SOURCE_LOGIN_NO_VERIFIED_STATE')
}
async function paired(state,language,device,fn){
 const opts={locale:language==='en'?'en-GB':language+'-BE',viewport:device.viewport,isMobile:!!device.isMobile,hasTouch:!!device.hasTouch,serviceWorkers:'block',
  storageState:{cookies:state.cookies.filter(c=>!['uptilldawn-language','uptilldawn-language-source'].includes(c.name)),origins:[]}}
 const contexts=[]
 try{
  contexts.push(await newContext(opts))
  contexts.push(await newContext(opts))
  await Promise.all(contexts.map((c,i)=>protect(c,i?candidate:source)))
  for(const [i,context] of contexts.entries()){
   await limit('PAIR_LOCALE_COOKIES',()=>context.addCookies([{name:'uptilldawn-language',value:language,url:i?candidate:source,sameSite:'Lax'},{name:'uptilldawn-language-source',value:'device',url:i?candidate:source,sameSite:'Lax'}]),5000)
  }
  const a=await newPage(contexts[0]),b=await newPage(contexts[1])
  await fn(a,b)
 }finally{await Promise.all(contexts.map(closeContext))}
}
// A role remains sequential so its sessions, workspace preferences and
// mutable account state cannot race against itself. Only independent roles
// run concurrently, on one local browser/Next/Vite/Supabase stack.
async function runRole(role){
 const started=performance.now()
 try{
  let state
  try{state=await signedState(role)}catch(error){record({role:role.role,stage:'source-login'},error)}
  // Still require a genuine browser-form result for every role, even if
  // HTTP sign-in failed. Each operation has a separate bounded deadline.
  const browserState=await browserLogin(role,state?.landing)
  // Independent HTTP failures still fail the login gate; a genuine, verified
  // browser session can nevertheless exercise every page of this role.
  if(!state)state=browserState
  if(!state)return
  if(role.role==='maker'){
   assert.equal(state.landing,'/maker-mode','UNEXPECTED_ROUTE_MAKER')
   for(const device of devices)await paired(state,'nl',device,(a,b)=>compare(a,b,'/maker-mode',{role:role.role,kind:'maker-choice',language:'nl',device:device.name,path:'/maker-mode'}))
   return
  }
  for(const language of locales)for(const device of devices)await paired(state,language,device,async(a,b)=>{
   await compare(a,b,state.landing,{role:role.role,kind:'landing',language,device:device.name,path:state.landing})
  })
  for(const device of devices)await paired(state,'nl',device,async(a,b)=>{
   for(const path of role.paths)await compare(a,b,path,{role:role.role,kind:'deep',language:'nl',device:device.name,path})
   if(role.role==='administration')for(const path of fallbackPaths)await compareFallback(a,b,path,device)
  })
 }catch(error){record({role:role.role,stage:'role-execution'},error)}
 finally{
  activeStages.delete(role.role)
  console.log('LOCAL_BROWSER_ROLE_COMPLETE '+JSON.stringify({role:role.role,elapsedMs:Math.round(performance.now()-started),passed:rows.filter(x=>x.role===role.role).length,failed:failures.filter(x=>x.role===role.role).length,totalPassed:rows.length,expected:planned.length}))
 }
}
const publicEntryEnabled=process.env.UPT_LOCAL_EXTEND_PUBLIC_ENTRY_ROUTES==='1'
if(publicEntryEnabled)assert.equal(publicEntryCases.length,16,'PUBLIC_ENTRY_COUNT')
if(publicEntryEnabled)for(const flow of publicEntryCases)for(const language of locales)for(const device of devices)
 planned.push(scenarioKey({role:'anonymous',kind:'public-entry',language,device:device.name,path:flow.id}))

async function compareAnonymousEntry(a,b,flow,language,device){
 const meta={role:'anonymous',kind:'public-entry',language,device:device.name,path:flow.id,requestedPath:new URL(flow.path,source).pathname}
 stage(meta.role,'public-entry:'+flow.id+':'+language+':'+device.name)
 const captures=[{origin:source,page:a},{origin:candidate,page:b}]
 try{
  await Promise.all(captures.map(async({origin,page})=>{
   const r=await limit('PUBLIC_ENTRY_NAVIGATION',()=>page.goto(origin+flow.path,{waitUntil:'domcontentloaded',timeout:15000}),16000)
   const side=origin===source?'SOURCE':'CANDIDATE'
   if(!r||r.status()>=400)throw Error('UNEXPECTED_ROUTE_PUBLIC_ENTRY_HTTP_'+side+'_'+r?.status())
   try{await limit('PUBLIC_ENTRY_DESTINATION',()=>page.waitForURL(u=>samePublicEntryDestination(u,origin,flow.destination),{timeout:8000}),9000)}
   catch(error){if(error?.name==='TimeoutError')throw Error('UNEXPECTED_ROUTE_PUBLIC_ENTRY_DESTINATION_'+side);throw error}
   try{await limit('PUBLIC_ENTRY_READY',()=>page.waitForFunction(readyAnonymousEntry,null,{timeout:10000,polling:150}),11000)}
   catch(error){if(error?.name==='TimeoutError')throw Error('MISSING_CONTROL_PUBLIC_ENTRY_READY_'+side);throw error}
  }))
  const fingerprint=page=>limit('PUBLIC_ENTRY_FINGERPRINT',()=>page.evaluate(anonymousEntryFingerprint),4000)
  let pair=await Promise.all([fingerprint(a),fingerprint(b)])
  const stop=Date.now()+6000
  while(JSON.stringify(pair[0])!==JSON.stringify(pair[1])&&Date.now()<stop){
   await new Promise(r=>setTimeout(r,200))
   pair=await Promise.all([fingerprint(a),fingerprint(b)])
  }
  const [expected,actual]=pair
  if(!samePublicEntryDestination(a.url(),source,flow.destination)||!samePublicEntryDestination(b.url(),candidate,flow.destination))
   throw Error('UNEXPECTED_ROUTE_PUBLIC_ENTRY_AFTER_RENDER')
  if(!expected.headings.length||!actual.headings.length)throw Error('MISSING_CONTROL_PUBLIC_ENTRY')
  if(device.name==='mobile'&&(expected.horizontalOverflow||actual.horizontalOverflow))throw Error('NO_MOBILE_OVERFLOW_PUBLIC_ENTRY')
  const diff=Object.keys(expected).filter(k=>JSON.stringify(expected[k])!==JSON.stringify(actual[k]))
  if(diff.length){
   // Do not export the page body or any fixture value.
   console.error('LOCAL_PUBLIC_ENTRY_DETAIL '+JSON.stringify({...meta,diff}))
   throw Error('PARITY_MISMATCH public-entry-'+diff.join(','))
  }
  record({...meta,viewState:flow.path===flow.destination?'anonymous-screen':'anonymous-redirect'})
 }catch(error){record(meta,error)}
}

async function runAnonymousEntries(){
 if(!publicEntryEnabled)return
 for(const language of locales)for(const device of devices)
  await paired({cookies:[]},language,device,async(a,b)=>{
   for(const flow of publicEntryCases)await compareAnonymousEntry(a,b,flow,language,device)
  })
 activeStages.delete('anonymous')
}

const started=performance.now()
let poolResult=null
function writeReport(){
 const scenarioCoverage=verifyExactCoverage(planned,rows.map(scenarioKey))
 const loginCoverage=verifyExactCoverage(plannedLogins,loginChecks.filter(x=>x.outcome==='pass').map(x=>x.role+'|'+x.kind))
 const report={...binding,scope:'local-next-vite-browser-with-native-read-adapter',expected:planned.length,passed:rows.length,failed:failures.length,rows,failures,loginChecks,loginTransientAttempts,scenarioCoverage,loginCoverage,parallelism,peakParallelRoles:poolResult?.peak??null,activeStages:Object.fromEntries(activeStages),elapsedMs:Math.round(performance.now()-started),unsupportedLocalReadRoutes:[...blockedRoutes].sort(),localReadRouteFailures:[...readRouteFailures].sort(),candidateNativeLoginVerified:false,deployedWorkerVerified:false,fullVisualParityVerified:false,productionReady:false}
 writeFileSync(resolve(reportDir,'browser-parity.json'),JSON.stringify(report,null,2)+'\n')
 return report
}
// A stuck browser must never consume the entire CI job. Missing cases are
// persisted as unverified, and the step fails instead of reporting a pass.
const hardBudgetMs=14*60*1000
const heartbeat=setInterval(()=>{writeReport();console.log('LOCAL_BROWSER_PROGRESS '+JSON.stringify({passed:rows.length,failed:failures.length,expected:planned.length,active:Object.fromEntries(activeStages),elapsedMs:Math.round(performance.now()-started)}))},15000)
const watchdog=setTimeout(()=>{
 failures.push({stage:'browser-watchdog',reason:'BROWSER_BUDGET_EXCEEDED',active:Object.fromEntries(activeStages)})
 const report=writeReport()
 console.error('LOCAL_BROWSER_BUDGET_EXCEEDED '+JSON.stringify({passed:rows.length,missing:report.scenarioCoverage.missing.length,active:report.activeStages}))
 preview.kill('SIGTERM');process.exit(1)
},hardBudgetMs)
try{
 console.log('LOCAL_BROWSER_START expected='+planned.length+' parallelism='+parallelism)
 writeReport()
 let up=false
 for(let i=0;i<100;i++){if(preview.exitCode!==null)throw Error('PREVIEW_EXITED');try{if((await fetch(candidate+'/login',{signal:AbortSignal.timeout(1000)})).ok){up=true;break}}catch{}await new Promise(r=>setTimeout(r,250))}
 assert.ok(up,'PREVIEW_UNAVAILABLE')
 browser=await limit('CHROMIUM_LAUNCH',()=>chromium.launch({headless:true,timeout:15000}),16000)
 console.log('LOCAL_BROWSER_READY')
 // Longest roles first minimizes the idle tail without adding extra workers.
 const queue=allRoles.toSorted((a,b)=>b.paths.length-a.paths.length)
 poolResult=await runRolePool(queue,parallelism,runRole,({item,error})=>{
  if(error)record({role:item.role,stage:'pool'},error)
  // Persist partial results after every completed role; missing cases stay
  // explicitly unverified if the overall job is interrupted.
  writeReport()
 })
 await runAnonymousEntries()
}finally{
 try{if(browser)await limit('BROWSER_CLOSE',()=>browser.close(),8000)}catch(error){failures.push({stage:'cleanup',reason:'DEADLINE_BROWSER_CLOSE'})}
 clearInterval(heartbeat);clearTimeout(watchdog);preview.kill('SIGTERM');globalThis.fetch=fetchBefore
 const report=writeReport()
 console.log(JSON.stringify({localBrowserExpected:planned.length,passed:rows.length,failed:failures.length,parallelism,peakParallelRoles:report.peakParallelRoles,elapsedMs:report.elapsedMs,missing:report.scenarioCoverage.missing.length,unsupportedLocalReadRoutes:report.unsupportedLocalReadRoutes,localReadRouteFailures:report.localReadRouteFailures}))
 if(!report.scenarioCoverage.complete||!report.loginCoverage.complete||blockedRoutes.size||readRouteFailures.size||failures.length||loginChecks.length!==16||loginChecks.some(x=>x.outcome!=='pass')||!poolResult||poolResult.errors.length)process.exitCode=1
}
