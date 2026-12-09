import {officeDraftControls as draft} from './office-draft-controls.mjs'
// Built candidate + bundled standalone Hono Worker in local workerd. The Main origin is
// virtual in Chromium: not a single request goes to Main or hosted Supabase.
import assert from 'node:assert/strict'
import {spawn,execFileSync} from 'node:child_process'
import {mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {randomUUID} from 'node:crypto'
import {resolve} from 'node:path'
import {chromium} from 'playwright'
import {Miniflare,convertV4MiniflareOptions} from 'miniflare'
import {releaseTopology,assertRehearsalBuildScope} from '../scripts/standalone-release-plan.mjs'
import {MAIN_ORIGIN,MAIN_QA_DATABASE} from '../src/api/runtime-scope.ts'
import {proveOfflineChat} from './qa-local-offline-chat-browser.mjs'
import {isDisposableWritableBrowserJob} from './disposable-writable-browser-gate.mjs'
import {assignedResponsibleFixture,assertAssignedOperations,proveOriginalAssignedOperations} from './qa-local-assigned-responsible.mjs'
import {createControlProbe} from '../../scripts/qa-control-browser-probe.mjs'
import {exactSourceControlId} from '../../scripts/qa-control-ledger.mjs'

const db='http://127.0.0.1:54321',assets='http://127.0.0.1:4179'
const fake='sb_publishable_loopback_rehearsal_only'
const key=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY??'',password=process.env.BOT_TEST_PASSWORD??''
assert.equal(process.env.BOT_SUPABASE_URL,db)
assert.equal(process.env.BOT_DB_URL,'postgresql://postgres:postgres@127.0.0.1:54322/postgres')
assert.equal(process.env.NEXT_PUBLIC_SUPABASE_URL,db)
assert.equal(process.env.VITE_SUPABASE_URL,MAIN_QA_DATABASE)
assert.equal(process.env.VITE_SUPABASE_ANON_KEY,fake)
const writableTest=process.env.UPT_LOCAL_WRITABLE_MAIN_QA==='1'
assert.equal(process.env.VITE_MIGRATION_ALLOW_WRITES,String(writableTest))
if(writableTest){
 let event
 try{event=JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH,'utf8'))}
 catch{throw Error('DISPOSABLE_WRITABLE_JOB_EVENT_REQUIRED')}
 assert.ok(isDisposableWritableBrowserJob(process.env,event),'DISPOSABLE_WRITABLE_JOB_ONLY')
}
assert.equal(process.env.VITE_MIGRATION_SCANNING_ENABLED,'false')
assert.ok(key&&key!==process.env.BOT_SERVICE_ROLE_KEY&&password.length>=24)
const cases=[
 ['admin','bot-01-admin-nl','admin'],['responsible','bot-02-responsible-fr','responsible'],
 ['staff','bot-03-staff-en','staff'],['administration','bot-04-staff-de','administration'],
 ['promotion','bot-05-staff-nl','promotion'],['left-hand','bot-06-staff-fr','administration'],
 ['right-hand','bot-07-staff-en','administration'],['maker','bot-16-maker','admin'],
]
const assignedEnabled=process.env.UPT_LOCAL_ASSIGNED_RESPONSIBLE_QA==='1'
if(assignedEnabled)cases.push(
 ['responsible-assigned-desktop','bot-02-responsible-fr','responsible'],
 ['responsible-assigned-mobile','bot-02-responsible-fr','responsible']
)
const portCookie='sb-'+new URL(MAIN_QA_DATABASE).hostname.split('.')[0]+'-auth-token'
const root=resolve(import.meta.dirname,'../..')
const output=resolve(root,'test-results/phase-two-three-local-native')
const verdict={scope:'local-chromium-compiled-workerd-with-disposable-supabase',
 validatedSha:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),
 runId:process.env.GITHUB_RUN_ID||null,runAttempt:process.env.GITHUB_RUN_ATTEMPT||null,
 roles:[],failures:[],externalRequestsSent:0,deployedWorkerVerified:false}
const loginSource='components/auth/login-form.tsx'
const loginControl={
 email:exactSourceControlId(loginSource,'input',{id:'email'}),
 password:exactSourceControlId(loginSource,'input',{id:'password'}),
 reveal:exactSourceControlId(loginSource,'button',{type:'button'},'button','onPointerDown'),
 reset:exactSourceControlId(loginSource,'Link',{href:'/forgot-password'}),
 submit:exactSourceControlId(loginSource,'button',{type:'submit'}),
}
const controlProbe=verdict.runId&&verdict.runAttempt?createControlProbe({
 reportPath:resolve(output,'browser-controls.json'),binding:{validatedSha:verdict.validatedSha,runId:verdict.runId,runAttempt:verdict.runAttempt},
 origin:MAIN_ORIGIN,verifiedDisposable:true,virtualMain:{database:db,assets,interceptedDatabase:MAIN_QA_DATABASE,allRequestsIntercepted:true},
}):null
const originalFetch=globalThis.fetch
let loopbackBackendRequests=0,workerBackendRequests=0,unexpectedWorkerDestinations=0
function toIsolation(request){
 const url=new URL(request.url),headers=new Headers(request.headers)
 // A preflight carries the list of requested headers, not the key itself.
 if(request.method!=='OPTIONS'){
  assert.equal(headers.get('apikey'),fake,'FIXTURE_KEY_REQUIRED')
  headers.set('apikey',key)
  if(headers.get('authorization')==='Bearer '+fake)headers.set('authorization','Bearer '+key)
 }
 loopbackBackendRequests++
 headers.delete('host');headers.delete('content-length')
 return originalFetch(new Request(db+url.pathname+url.search,{method:request.method,
  body:request.body,duplex:'half',headers,redirect:'error',signal:AbortSignal.timeout(8000)}))
}
const staticAsset=request=>{
 const url=new URL(request.url)
 return originalFetch(assets+url.pathname+url.search,{signal:AbortSignal.timeout(8000),redirect:'error',
  headers:{Accept:request.headers.get('accept')??'*/*'}})
}
const modern=resolve(root,'modern')
const config=JSON.parse(readFileSync(resolve(modern,'wrangler.main-qa.jsonc'),'utf8'))
config.vars.SUPABASE_ANON_KEY=fake
const readOnly=releaseTopology(config).main
assertRehearsalBuildScope(readOnly,{...process.env,VITE_MIGRATION_ALLOW_WRITES:'false'})
const profile=writableTest?{...readOnly,vars:{...readOnly.vars,UPT_MIGRATION_ALLOW_WRITES:'true'}}:readOnly
// No live project URL/key, public listener or provider credentials makes
// this write-enabled build available outside the disposable runner.
assert.ok(process.env.MINIFLARE_WORKERD_PATH,'COMPATIBLE_LOCAL_WORKERD_REQUIRED')
const scratch=mkdtempSync(resolve(tmpdir(),'upt-standalone-browser-'))
const wranglerFixture=resolve(modern,'.wrangler-browser-fixture.jsonc')
async function localRuntime(){
 writeFileSync(wranglerFixture,JSON.stringify(profile),{flag:'wx'})
 try{
  execFileSync(process.execPath,[resolve(modern,'node_modules/wrangler/bin/wrangler.js'),
   'deploy','--dry-run','--config',wranglerFixture,'--outdir',scratch],{
   cwd:modern,timeout:60000,env:{...process.env,WRANGLER_SEND_METRICS:'false'},stdio:'pipe'})
 }catch{throw Error('STANDALONE_FIXTURE_DRY_RUN_FAILED')}
 finally{rmSync(wranglerFixture,{force:true})}
 return new Miniflare(convertV4MiniflareOptions({workers:[{
  name:profile.name,modules:true,modulesRoot:scratch,scriptPath:resolve(scratch,'worker.js'),
  compatibilityDate:profile.compatibility_date,compatibilityFlags:profile.compatibility_flags,
  bindings:profile.vars,serviceBindings:{ASSETS:staticAsset},
  outboundService:async request=>{
   if(new URL(request.url).origin!==MAIN_QA_DATABASE){
    unexpectedWorkerDestinations++
    return Response.json({blocked:true},{status:503})
   }
   workerBackendRequests++
   const options={method:request.method,headers:Object.fromEntries(request.headers)}
   if(request.body)options.body=Buffer.from(await request.arrayBuffer())
   return toIsolation(new Request(request.url,options))
  }
 }]}))
}
const officeRoot='/portals/administration'
const officeModule=slug=>officeRoot+'/modules/'+slug
const officeContent='app/(app)/portals/administration/modules/[slug]/page.tsx'
const officePeople='app/(app)/portals/administration/personnel/page.tsx'
const officeLinkAnchors={
 'live-operations':['app/(app)/portals/[portal]/page.tsx','office-operations-open'],
 events:[officeContent,'office-events-open'],
 tasks:[officeContent,'office-event-tasks-open'],
 briefings:[officeContent,'office-logistics-workspace'],
 platform:[officeContent,'office-platform-open'],
 approvals:[officePeople,'office-personnel-approvals'],
 accounts:[officePeople,'office-personnel-management'],
 'event-row':[officeContent,'office-event-row'],
}
const officeLinkIds=Object.fromEntries(Object.entries(officeLinkAnchors).map(([name,[file,anchor]])=>[
 name,exactSourceControlId(file,'Link',{'data-qa-control':anchor})
]))
// Click the real entry links, not just HTTP routes, and prove that the shared
// workspaces render within Office. Runs against signed disposable fixtures only.
async function proveOfficeAdminNavigation(page,report){
 const navigate=async(name,entry,selector,test)=>{
  const interaction=report.device==='mobile'?'tap':'click'
  await page.locator(selector).waitFor({state:'visible',timeout:12000})
  if(controlProbe&&['nl','fr','en','de'].includes(report.language)){
   await controlProbe({...report,page,path:entry,selector,controlId:officeLinkIds[name],kind:'link',interaction,effect:'navigation',instance:name,assertEffect:async act=>{await act();await test();return true}})
  }else{
   await page.locator(selector)[interaction]()
   await test()
  }
 }
 const events=officeModule('events'),tasks=officeModule('tasks'),settings=officeModule('settings')
 const personnel=officeRoot+'/personnel',operations=officeRoot+'?view=operations'
 const entries=[
  ['live-operations',officeRoot,operations,'main #actiecentrum',officeRoot],
  ['events',events,events+'?view=management','form#event-aanmaken',events],
  ['tasks',tasks,tasks+'?view=event-management','form[method="get"] select[name="event"]',tasks],
  // Event creation is only linked when the platform has no events. Checking
  // its persistent planning and template tools works with either fixture.
  ['briefings',officeModule('logistics'),officeModule('briefings'),'[data-briefing-workspace="true"] form button[data-briefing-create="true"]',officeModule('logistics')],
  ['platform',settings,settings+'?platform=1','main form input[name="section"][value="workplaces"]',settings],
  ['approvals',personnel,personnel+'?view=approvals','nav a[aria-current="page"][href="'+personnel+'?view=approvals"]',personnel],
  ['accounts',personnel,personnel+'?view=management','nav a[aria-current="page"][href="'+personnel+'?view=management"]',personnel],
 ]
 const failures=[]
 for(const [name,entry,path,rendered,back] of entries){
  let phase='open'
  try{
   assert.equal((await page.goto(MAIN_ORIGIN+entry,{waitUntil:'domcontentloaded',timeout:12000}))?.status(),200)
   phase='entry-link'
   const selector='a[data-qa-control="'+officeLinkAnchors[name][1]+'"][href="'+path+'"]:visible'
   await navigate(name,entry,selector,async()=>{
    phase='entry-url'
    await page.waitForURL(MAIN_ORIGIN+path)
    phase='render'
    await page.locator(rendered).first().waitFor({state:'visible',timeout:12000})
    assert.equal(await page.locator('[data-app-error="true"]').count(),0)
    if(name==='briefings'){
     assert.equal(await page.locator('[data-route-loading="true"]').count(),0)
     assert.ok(await page.locator(rendered).isEnabled())
     await page.locator('[data-briefing-checklists="true"] [data-operational-checklist-ready="true"]').waitFor({state:'visible',timeout:11000})
     assert.equal(await page.locator('[data-briefing-checklists-pending],[data-operational-checklist-error]').count(),0)
     console.log('PASS isolated signed Administration briefings management form and checklists render in their own portal')
    }
    if(name==='live-operations'){
     await page.locator('main a[href="'+officeModule('operations')+'"]:visible').first().waitFor({state:'visible'})
    }
   })
   phase='return-link'
   const returnLink=page.locator('a[href="'+back+'"]:visible').first()
   await returnLink.click()
   phase='return-url'
   await page.waitForURL(MAIN_ORIGIN+back)
   if(name==='events'){
    // The full manager link above doesn't prove the per-event link stays in
    // Administration or opens the corresponding event. Click a seeded row.
    phase='event-row-link'
    const rowLink=page.locator('a[data-office-event-state="active"][href^="'+events+'?view=management&event="]:visible').first()
    await rowLink.waitFor({state:'visible',timeout:12000})
    const href=await rowLink.getAttribute('href')
    const eventId=new URL(href,MAIN_ORIGIN).searchParams.get('event')
    assert.match(eventId??'',/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i)
    assert.equal(href,events+'?view=management&event='+eventId)
    const rowSelector='a[data-qa-control="office-event-row"][data-office-event-state="active"][href="'+href+'"]:visible'
    await navigate('event-row',back,rowSelector,async()=>{
     phase='event-row-url'
     await page.waitForURL(MAIN_ORIGIN+href)
     phase='event-row-focused-editor'
     const command=events+'/'+eventId+'/command'
     // ContextLink may carry the selected event and other permitted context
     // in the query. Verify the matched row and dossier path, not a bare href.
     const dossier=page.locator('details[open] a:visible').and(page.locator('a[href="'+command+'"], a[href^="'+command+'?"]')).first()
     await dossier.waitFor({state:'visible',timeout:12000})
     const target=new URL((await dossier.getAttribute('href'))??'',MAIN_ORIGIN)
     assert.equal(target.origin,MAIN_ORIGIN)
     assert.equal(target.pathname,command)
     assert.ok(!target.searchParams.has('event')||target.searchParams.get('event')===eventId)
     assert.equal(await page.locator('[data-app-error="true"]').count(),0)
    })
    await page.locator('a[href="'+back+'"]:visible').first().click()
    await page.waitForURL(MAIN_ORIGIN+back)
    console.log('PASS isolated signed Administration event row stays in its editor')
   }
   console.log('PASS isolated Administration navigation '+name)
  }catch{
   // Keep fixed test labels only. Still execute other independent paths.
   failures.push(name+':'+phase)
   console.error('FAIL isolated Administration navigation '+name+' '+phase)
  }
 }
 if(failures.length)throw Error('OFFICE_ADMIN_NAVIGATION_FAILED')

 return entries.length
}

async function proveWritableDraftFromForm(page,report){
 const route='/portals/administration/modules/events'
 const open=await page.goto(MAIN_ORIGIN+route,{waitUntil:'domcontentloaded',timeout:12000})
 assert.equal(open?.status(),200,'WRITABLE_FORM_HTTP')
 const file='app/(app)/portals/administration/modules/[slug]/page.tsx'
 const byAnchor=(tag,value)=>exactSourceControlId(file,tag,{'data-qa-control':value})
 const details=page.locator(draft.details)
 const summary=draft.summary
 const form=page.locator(draft.form)
 const controls=[
  [draft.name,byAnchor('input','office-draft-name')],
  [draft.venue,exactSourceControlId('components/events/geoapify-place-fields.tsx','input',{'data-qa-control':'event-place-venue'})],
  [draft.address,exactSourceControlId('components/events/geoapify-place-fields.tsx','input',{'data-qa-control':'event-place-address'})],
  [draft.latitude,exactSourceControlId('components/events/geoapify-place-fields.tsx','input',{name:'latitude'})],
  [draft.longitude,exactSourceControlId('components/events/geoapify-place-fields.tsx','input',{name:'longitude'})],
  [draft.starts,exactSourceControlId('components/crew/date-input.tsx','input',{type:'datetime-local'})],
  [draft.ends,exactSourceControlId('components/crew/date-input.tsx','input',{type:'datetime-local'})],
 ]
 const context={...report,path:route}
 const run=async(spec,expected)=>{
  if(controlProbe&&['nl','fr','en','de'].includes(context.language))return controlProbe({...context,...spec,assertEffect:expected})
  const target=page.locator(spec.selector)
  const invoke=()=>spec.interaction==='fill'?target.fill(spec.input):spec.interaction==='tap'?target.tap():target.click()
  assert.equal(await expected(invoke),true)
 }
 await page.locator(summary).waitFor({state:'visible',timeout:12000})
 assert.equal(await details.getAttribute('open'),null,'WRITABLE_DETAILS_INITIALLY_CLOSED')
 await run({selector:summary,kind:'disclosure',controlId:byAnchor('summary','office-draft-disclosure'),
  interaction:context.device==='mobile'?'tap':'click',effect:'toggle'},async invoke=>{
  await invoke();return await form.isVisible()&&await details.getAttribute('open')!==null
 })
 assert.equal(await form.count(),1,'WRITABLE_DRAFT_CREATE_FORM_UNIQUE')
 const label='Private writable browser QA '+randomUUID()
 assert.match(label,/^Private writable browser QA [a-f0-9-]{36}$/)
 const values=[label,'Disposable browser fixture','Fixture Street 42','0','4.125','2034-01-03T19:00','2034-01-03T21:00']
 const stages=['event-name','venue','address','latitude','longitude','starts-at','ends-at']
 for(let i=0;i<controls.length;i++){
  const [selector,controlId]=controls[i]
  try{
   await run({selector,controlId,kind:'input',interaction:'fill',input:values[i],effect:'input-value',instance:stages[i]},
    async invoke=>{await invoke();return await page.locator(selector).inputValue()===values[i]})
  }catch{throw Error('WRITABLE_DRAFT_FIELD_'+stages[i].replaceAll('-','_').toUpperCase())}
 }
 const expectedDates=await form.evaluate((node,[start,end])=>{
  const data=new FormData(node)
  return [start,end].map((date,index)=>({expected:new Date(date).toISOString(),submitted:data.get(index===0?'start_at':'end_at')}))
 },values.slice(-2))
 assert.ok(expectedDates.every(({expected,submitted})=>expected===submitted&&/^2034-01-03T\d{2}:00:00\.000Z$/.test(expected)),'WRITABLE_DRAFT_DATE_SERIALIZATION')
 // The runner already verified a loopback-only database, and the marker is a
 // fresh UUID. Clean only this individual fixture, never a set of past drafts.
 const sql=statement=>execFileSync('psql',[process.env.BOT_DB_URL,'-X','-v','ON_ERROR_STOP=1','-At','-c',statement],{encoding:'utf8',timeout:9000}).trim()
 const scope="name='"+label+"' AND status='draft' AND created_by=(SELECT id FROM auth.users WHERE email='bot-04-staff-de@bots.uptilldawn.test')"
 const count=()=>sql('SELECT count(*) FROM public.events WHERE '+scope)
 assert.equal(count(),'0','DRAFT_FIXTURE_MUST_BE_NEW')
 const savedFields=" AND venue='Disposable browser fixture' AND address='Fixture Street 42' AND latitude=0 AND longitude=4.125 AND start_at='"+expectedDates[0].expected+"'::timestamptz AND end_at='"+expectedDates[1].expected+"'::timestamptz"
 const fixture={owned:true,verifyPersisted:async()=>count()==='1'&&sql('SELECT count(*) FROM public.events WHERE '+scope+savedFields)==='1',
  cleanupAndVerify:async()=>{sql('DELETE FROM public.events WHERE '+scope);return count()==='0'}}
 const selector=draft.save
 const effect=async invoke=>{
  const [response]=await Promise.all([
   page.waitForResponse(r=>r.url()===MAIN_ORIGIN+'/api/migration/actions'&&r.request().method()==='POST'&&
    r.request().headers()['x-uptilldawn-action-hint']==='app/(app)/portals/administration/modules/[slug]/page.tsx#saveAdministrationEventDraft',{timeout:12000}),
   invoke()])
  return response.status()===200
 }
 if(controlProbe&&['nl','fr','en','de'].includes(context.language)){
  await run({selector,kind:'button',controlId:byAnchor('button','office-draft-save'),effect:'persisted',fixture,
   interaction:context.device==='mobile'?'tap':'click'},effect)
 }else{
  try {
   await run({selector,interaction:context.device==='mobile'?'tap':'click'},effect)
   assert.equal(await fixture.verifyPersisted(),true,'WRITABLE_DRAFT_PERSISTENCE')
  }finally{assert.equal(await fixture.cleanupAndVerify(),true,'WRITABLE_DRAFT_CLEANUP')}
 }
 return true
}

async function dispatchLocal(runtime,request){
 const options={method:request.method,headers:Object.fromEntries(request.headers)}
 if(request.body)options.body=Buffer.from(await request.arrayBuffer())
 return runtime.dispatchFetch(request.url,options)
}
const preview=spawn(process.execPath,[resolve(root,'modern/node_modules/vite/bin/vite.js'),'preview','--host','127.0.0.1','--port','4179','--strictPort'],{cwd:resolve(root,'modern'),stdio:'ignore'})
let browser,runtime,assignedFixture,assignedSeeded=false
try {
 runtime=await localRuntime()
 const anonymous=await runtime.dispatchFetch(MAIN_ORIGIN+'/api/v1/session')
 assert.equal(anonymous.status,401,'STANDALONE_ANONYMOUS_SESSION_GUARD')
 verdict.bundleBooted=true
 let up=false
 for(let attempt=0;attempt<30&&!up;attempt++){
  up=await staticAsset(new Request(MAIN_ORIGIN+'/login/staff',{headers:{Accept:'text/html'}})).then(r=>r.ok,()=>false)
  if(!up)await new Promise(r=>setTimeout(r,200))
 }
 assert.ok(up,'STANDALONE_ASSETS_MISSING')
 browser=await chromium.launch({headless:true,args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1']})
 for(const [role,id,portal] of cases){
  let context,stage='setup',authBackend=null,readCount=0,dispatchFailures=0
  try{
   const assigned=role.startsWith('responsible-assigned-')
   if(assigned&&!assignedSeeded){
    stage='assigned-responsible-fixture'
    assignedFixture=assignedResponsibleFixture()
    assignedFixture.seed()
    assignedSeeded=true
    try{
     await proveOriginalAssignedOperations(browser,assignedFixture,password)
     verdict.assignedResponsibleOriginal=true
     console.log('PASS isolated original assigned Responsible workplace and reopen')
    }catch(error){
     const reason=/^ASSIGNED_RESPONSIBLE_[A-Z_]{1,48}$/.test(error?.message??'')?error.message:'ASSIGNED_RESPONSIBLE_ORIGINAL_UNEXPECTED'
     verdict.failures.push({role:'assigned-responsible-original',stage:'browser',reason})
     console.error('FAIL isolated original assigned Responsible '+reason)
    }
   }
   const mobile=role==='responsible-assigned-mobile'
   context=await browser.newContext({locale:'nl-BE',timezoneId:'Europe/Brussels',serviceWorkers:'block',
    ...(mobile?{viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true,hasTouch:true}:{})})
   context.setDefaultTimeout(7500)
   await context.routeWebSocket('**/*',socket=>socket.close())
   await context.route('**/*',async route=>{
    const incoming=route.request(),url=new URL(incoming.url())
    if(![MAIN_ORIGIN,MAIN_QA_DATABASE].includes(url.origin)){await route.abort('blockedbyclient').catch(()=>{});return}
    try{
     const req=new Request(incoming.url(),{method:incoming.method(),headers:await incoming.allHeaders(),
      body:incoming.postDataBuffer()??undefined})
     const useWorker=url.pathname.startsWith('/api/')||url.pathname==='/auth/callback'||
      url.pathname.startsWith('/portals/switch/')||url.pathname.startsWith('/portals/administration/modules/artists/')
     const response=url.origin===MAIN_QA_DATABASE?await toIsolation(req):
      useWorker?await dispatchLocal(runtime,req):await staticAsset(req)
     if(url.origin===MAIN_ORIGIN&&url.pathname==='/api/auth/portal-login')authBackend=response.headers.get('x-uptilldawn-auth-runtime')
     if(url.origin===MAIN_ORIGIN&&url.pathname==='/api/migration/view-data'&&response.ok)readCount++
     const headers=Object.fromEntries(response.headers)
     const cookieLines=response.headers.getSetCookie()
     if(cookieLines.length)headers['set-cookie']=cookieLines.join('\n')
     // Both local fetch and Chromium receive an already-decoded entity.
     delete headers['content-encoding'];delete headers['content-length']
     await route.fulfill({status:response.status,headers,body:Buffer.from(await response.arrayBuffer())})
    }catch{dispatchFailures++;await route.abort('failed').catch(()=>{})}
   })
   const page=await context.newPage()
   stage='open-form'
   assert.equal((await page.goto(MAIN_ORIGIN+'/login/'+portal,{waitUntil:'domcontentloaded',timeout:12000}))?.status(),200)
   await page.locator('form[data-login-hydrated="true"]').waitFor()
   const targetRole=({admin:'head_admin','left-hand':'left_hand','right-hand':'right_hand'})[role]??(assigned?'responsible':role)
   const reportFields={page,role:targetRole,device:mobile?'mobile':'desktop',path:'/login/'+portal,
    language:(await page.locator('html').getAttribute('lang')??'').slice(0,2).toLowerCase()}
   const boundProbe=controlProbe&&['nl','fr','en','de'].includes(reportFields.language)
   const withProbe=async(control,perform,expected)=>{
    if(!boundProbe){await perform();assert.equal(await expected(),true);return}
    await controlProbe({...reportFields,...control,assertEffect:async act=>{await act();return expected()}})
   }
   if(boundProbe&&!assigned&&role==='staff'){
    const selector='form a[href="/forgot-password"]'
    await withProbe({selector,controlId:loginControl.reset,kind:'link',interaction:'click',effect:'navigation'},
     ()=>page.locator(selector).click(),async()=>{await page.waitForURL(MAIN_ORIGIN+'/forgot-password');return true})
    await page.goto(MAIN_ORIGIN+'/login/'+portal,{waitUntil:'domcontentloaded',timeout:12000})
    await page.locator('form[data-login-hydrated="true"]').waitFor()
   }
   for(const [name,value] of [['email',id+'@bots.uptilldawn.test'],['password',password]]){
    const selector='input[name="'+name+'"]'
    await withProbe({selector,controlId:loginControl[name],kind:'input',interaction:'fill',input:value,effect:'input-value'},
     ()=>page.locator(selector).fill(value),async()=>await page.locator(selector).inputValue()===value)
   }
   if(boundProbe){
    const selector='form button[type="button"]'
    const interaction=mobile?'tap':'press'
    const toggle=()=>mobile?page.locator(selector).tap():page.locator(selector).press('Space')
    for(const type of ['text','password'])await withProbe({selector,controlId:loginControl.reveal,kind:'button',interaction,
     key:mobile?null:'Space',effect:'toggle'},toggle,async()=>await page.locator('#password').getAttribute('type')===type)
    await page.locator('#password').focus()
   }
   stage='submit'
   const selector='form button[type="submit"]'
   const button=page.locator(selector)
   const action=()=>mobile?button.tap({timeout:8000}):button.click({timeout:8000})
   const submitAndVerify=async act=>{
    const [login]=await Promise.all([
     page.waitForResponse(r=>r.url()===MAIN_ORIGIN+'/api/auth/portal-login'&&r.request().method()==='POST',{timeout:12000}),
     act(),
    ])
    assert.equal(login.status(),200)
    assert.equal(authBackend,'native-original-source')
    await page.waitForURL(u=>u.origin===MAIN_ORIGIN&&!/^\/(login|pending-approval|disabled|unauthorized)(\/|$)/.test(u.pathname),{timeout:10000})
    assert.equal(new URL(page.url()).pathname==='/maker-mode',role==='maker')
    return true
   }
   if(boundProbe)await controlProbe({...reportFields,selector,controlId:loginControl.submit,kind:'button',
    interaction:mobile?'tap':'click',effect:'navigation',assertEffect:submitAndVerify})
   else await submitAndVerify(action)
   const destination=new URL(page.url()).pathname
   stage='render-signed-session'
   const jar=await context.cookies(MAIN_ORIGIN)
   assert.ok(jar.some(c=>(c.name===portCookie||c.name.startsWith(portCookie+'.'))&&c.value))
   await page.locator(role==='maker'?'main h1, h1':'[data-app-shell-ready="true"]').first().waitFor({state:'visible',timeout:12000})
   assert.equal(await page.locator('[data-app-error="true"]').count(),0)
   stage='persist-after-reopen'
   await page.reload({waitUntil:'domcontentloaded',timeout:12000})
   await page.locator(role==='maker'?'main h1, h1':'[data-app-shell-ready="true"]').first().waitFor({state:'visible',timeout:12000})
   assert.equal(new URL(page.url()).pathname,destination)
   stage='signed-original-view'
   const result=await page.evaluate(async()=>{
    const r=await fetch('/api/migration/view-data',{method:'POST',headers:{'Content-Type':'application/json'},
     body:JSON.stringify({id:'portal-preference',args:[]})})
    return {status:r.status,saved:r.ok&&Object.hasOwn((await r.json()).value,'lastPortal')}
   })
   assert.deepEqual(result,{status:200,saved:true})
   assert.ok(readCount>0)
   assert.equal(dispatchFailures,0)
   if(assigned){
    stage='assigned-responsible-operations'
    assert.ok(assignedSeeded)
    await assertAssignedOperations(page,MAIN_ORIGIN,assignedFixture)
    assert.equal(dispatchFailures,0,'ASSIGNED_RESPONSIBLE_DISPATCH_FAILURE')
    console.log('PASS isolated assigned Responsible workplace and reopen '+(mobile?'mobile':'desktop'))
   }
   verdict.roles.push({role,destination,nativeAuth:true,signedRead:true,refreshPreserved:true,
    ...(assigned?{assignedWorkplace:true}:{})})
   console.log('PASS isolated standalone browser login, refresh and role view '+role)
   if(role==='admin'){
    stage='office-admin-shared-navigation'
    verdict.officeAdminNavigation=await proveOfficeAdminNavigation(page,{role:targetRole,device:reportFields.device,language:(await page.locator('html').getAttribute('lang')??'').slice(0,2).toLowerCase()})
    console.log('PASS isolated signed Administration shared Admin entry and return links '+verdict.officeAdminNavigation)

   }
   if(role==='administration'&&writableTest){
    stage='writable-standalone-draft-form'
    verdict.writableBrowserDraft=await proveWritableDraftFromForm(page,{page,role:targetRole,device:mobile?"mobile":"desktop",language:reportFields.language})
    console.log('PASS isolated writable standalone browser draft persisted')
   }
   if(role==='staff'){
    stage='staff-offline-chat-reconnect'
    verdict.offlineChatReplayVerified=await proveOfflineChat(context,page,MAIN_ORIGIN)
    console.log('PASS signed staff queued chat persisted once after browser reconnect in disposable QA')
   }
  }catch(error){
   // Preserve only harness-defined labels, never a Playwright trace or a
   // URL/body that may contain a signed fixture user's credentials.
   const message=String(error?.message??'').split('\n')[0]
   const reason=/^(?:FIXTURE_NEEDS_A_NEW_RUN|OFFLINE_CHAT_PAGE_UNAVAILABLE|CHROMIUM_EXPECTED_OFFLINE|EXPECTED_ONE_REAL_INDEXEDDB_OPERATION|MESSAGE_MUST_NOT_ARRIVE_OFFLINE|RECONNECT_MUST_PERSIST_ONE_SIGNED_MESSAGE|REPLAY_MUST_ACKNOWLEDGE_LOCAL_QUEUE|SECOND_RECONNECT_MUST_NOT_DUPLICATE_MESSAGE|OFFLINE_IDB_READ_FAILED|OFFICE_ADMIN_NAVIGATION_FAILED|WRITABLE_DRAFT_FIELD_(?:EVENT_NAME|VENUE|STARTS_AT|ENDS_AT)|WRITABLE_DRAFT_(?:CREATE_FORM_UNIQUE|DATE_SERIALIZATION|PERSISTENCE|CLEANUP)|ASSIGNED_RESPONSIBLE_[A-Z_]{1,48})$/.test(message)?message:error.name
   verdict.failures.push({role,stage,reason,dispatchFailures})
   console.error('FAIL isolated standalone browser '+role+' '+stage+' '+reason+' dispatchFailures='+dispatchFailures)
  }finally{await context?.close()}
 }
}finally{
 await browser?.close()
 await runtime?.dispose()
 if(assignedFixture){
  try{assignedFixture.cleanup();verdict.assignedResponsibleCleanup=true}
  catch{verdict.failures.push({role:'assigned-responsible',stage:'cleanup',reason:'ASSIGNED_RESPONSIBLE_FIXTURE_CLEANUP'})}
 }
 rmSync(scratch,{recursive:true,force:true})
 verdict.loopbackBackendRequests=loopbackBackendRequests
 verdict.workerBackendRequests=workerBackendRequests
 verdict.unexpectedWorkerDestinations=unexpectedWorkerDestinations
 preview.kill()
 mkdirSync(output,{recursive:true})
 writeFileSync(resolve(output,'standalone-browser.json'),JSON.stringify(verdict,null,2)+'\n')
 if(verdict.failures.length||verdict.roles.length!==cases.length||workerBackendRequests===0||unexpectedWorkerDestinations!==0||verdict.offlineChatReplayVerified!==true||(assignedEnabled&&verdict.assignedResponsibleCleanup!==true)||(writableTest&&verdict.writableBrowserDraft!==true))process.exitCode=1
}
