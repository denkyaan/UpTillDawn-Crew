import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright'
import {builtBrowserChunkEvidence} from '../tooling/chromium-source-evidence.mjs'

const malformedOverviewOnly=process.env.UPT_OFFICE_MALFORMED_ONLY==='1'
const slowCoreOnly=process.env.UPT_OFFICE_SLOW_CORE_ONLY==='1'
const port=55415, origin='http://127.0.0.1:'+port, database='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,database,'DISPOSABLE_CI_DATABASE_REQUIRED')
const root=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)

const evidence=process.env.UPT_LOCAL_ROUTE_SOURCE_MAP==='1'?builtBrowserChunkEvidence({
 root:resolve(import.meta.dirname,'../..'),dist:root,origin,fixture:'office-overview-routed',
 tracked:['components/administration/administration-overview-dashboard.tsx'],
}):null
const actorId='8bf9ce34-a2c7-4a1f-bfff-76b309e31be4', caseId='77aa86bc-306a-4f69-be21-2fcff741642d'
const actor={id:actorId,email:'office@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const profile={id:actorId,role:'admin',effective_role:'admin',approved:true,account_blocked:false,is_owner:false,full_name:'Fictieve medewerker',email:actor.email,verified_email:actor.email}
const encode=o=>Buffer.from(JSON.stringify(o)).toString('base64url')
const expires_at=Math.floor(Date.now()/1000)+3600
const session={access_token:encode({alg:'HS256'})+'.'+encode({sub:actorId,exp:expires_at,role:'authenticated',aal:'aal1'})+'.fixture',token_type:'bearer',refresh_token:'fixture-refresh',expires_at,expires_in:3600,user:actor}
const server=createServer(async(req,res)=>{
 const {pathname}=new URL(req.url,origin)
 const asset=pathname.startsWith('/assets/')||pathname.includes('.')?pathname:'/index.html'
 const types={js:'application/javascript; charset=utf-8',css:'text/css',html:'text/html; charset=utf-8',json:'application/json'}
 try{res.setHeader('content-type',types[asset.split('.').at(-1)]||'application/octet-stream');res.end(await readFile(join(root,asset)))}
 catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(port,'127.0.0.1',r))
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})

 const copy={
  nl:['Opnieuw laden','Status niet beschikbaar','Er zijn momenteel geen openstaande dossiers die opvolging vragen.'],
  fr:['Recharger','Statut indisponible','Aucun dossier en attente de traitement pour le moment.'],
  en:['Reload','Status unavailable','There are currently no cases awaiting attention.'],
  de:['Neu laden','Status nicht verfügbar','Zurzeit sind keine Vorgänge zur Bearbeitung offen.'],
 }
 for(const [locale,[retry,unavailable,allClear]] of Object.entries(copy))for(const mobile of [false,true]){
  const ctx=await browser.newContext({locale,serviceWorkers:'block',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
  try{
   await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
   await ctx.addInitScript(()=>{
    Object.defineProperty(AbortSignal,'timeout',{value:undefined})
    const timer=setTimeout.bind(window),nativeFetch=fetch.bind(window)
    window.setTimeout=(fn,m,...args)=>timer(fn,location.search?m:m===12000?1600:m===16000?2200:m,...args)
    window.fixturePausedFinanceReads=0
    window.fixturePauseFinance=location.search.includes("slowCore=1")
    window.fetch=(input,init)=>{
     const raw=input instanceof Request?input.url:String(input)
     const url=new URL(raw,location.href)
     if(window.fixturePauseAllStatus&&/^\/rest\/v1\/(?:timesheets|inventory_items|admin_artist_bookings|admin_financial_documents|admin_roster_proposals|crew_notifications|events|admin_automation_runs)$/.test(url.pathname))
      return new Promise(()=>{})
     if(window.fixturePauseFinance&&url.pathname.endsWith('/admin_financial_documents')&&url.searchParams.get('status')==='eq.draft'){
      window.fixturePausedFinanceReads++
      if(location.search.includes("slowCore=1"))return new Promise(resolve=>{window.fixtureReleaseFinance=()=>resolve(nativeFetch(input,init))})
      return new Promise(()=>{})
     }
     return nativeFetch(input,init)
    }
   })
   await ctx.routeWebSocket('**/*',ws=>ws.close())
   let stage='unknown',financeReads=0,labelReads=0,writes=0
   let releaseLabels=()=>{}, markLabels=()=>{}
   const labelsAsked=new Promise(resolve=>{markLabels=resolve})
   await ctx.route('**/*',async r=>{
    const loc=new URL(r.request().url()), method=r.request().method(), key=loc.pathname.split('/').at(-1)
    if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
    if(method==='POST'&&!loc.pathname.includes('/rpc/'))writes++
    if(loc.origin!==database)return r.fulfill({status:404,json:{}})
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS',
     'access-control-expose-headers':'content-range,retry-after'}
    if(method==='OPTIONS')return r.fulfill({status:204,headers})
    if(stage==='stalled-history'&&key==='events'&&method==='GET'&&loc.searchParams.get('select')==='id'&&loc.searchParams.get('limit')==='1')return
    const prefer=r.request().headers().prefer||''
    const unreadOverview=key==='crew_notifications'&&method==='HEAD'&&loc.searchParams.get('user_id')==='eq.'+actorId
    const drafts=key==='admin_financial_documents'&&method==='HEAD'&&loc.searchParams.get('status')==='eq.draft'
    if(drafts){financeReads++;if(stage==='broken')return r.fulfill({status:503,headers:{...headers,'retry-after':'0'}})}
    if(prefer.includes('count=exact')&&!(stage==='unknown'&&(drafts||unreadOverview)))
     headers['content-range']='*/'+(stage==='unknown'&&key==='inventory_items'&&method==='GET'?3:0)
    let json=key==='upt_current_session_context'?[profile]:loc.pathname==='/auth/v1/user'?actor:
     key==='upt_is_admin'||key==='upt_can_manage_administration'?true:
     key==='upt_my_portal_assignments'?[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]:
     key==='upt_chat_unread_total'||key==='upt_notification_badge_count'?0:[]
    if(malformedOverviewOnly&&key==='events'&&loc.searchParams.get('select')==='id,name,start_at,status')
     json=stage==='malformed'?null:stage==='malformed-array'?[null]:[{id:caseId,name:'Fictieve planning',start_at:'2034-01-02T18:35:00Z',status:'published'}]
    if(malformedOverviewOnly&&key==='admin_automation_runs'&&loc.searchParams.get('select')==='completed_at,error_code,delivered')
     json=stage==='malformed'?[{completed_at:'',error_code:null}]:stage==='malformed-array'?null:[{completed_at:'2034-01-02T18:35:00Z',error_code:null,delivered:0}]
    if(stage==='legacy-admin'&&key==='events'&&method==='GET')
     json=[{id:caseId,name:'Fictieve geplande gebeurtenis',start_at:'2034-01-02T18:35:00Z',end_at:'2034-01-02T21:00:00Z',status:'published'}]
    if(stage==='unknown'&&key==='inventory_items'&&method==='GET')
     json=[{id:caseId,name:'Fictieve voorraad',missing_quantity:3,damaged_quantity:0}]
    if(stage==='rich'&&key==='timesheets'&&method==='GET'){
     json=[{id:caseId,event_id:caseId,user_id:actorId,submitted_at:'2034-01-02T18:35:00Z'}]
     headers['content-range']='*/1'
    }
    if(stage==='rich'&&key==='events'&&method==='GET')
     json=[{id:caseId,name:'Fictief programma stond klaar',start_at:'2034-01-02T18:35:00Z',end_at:'2034-01-02T21:00:00Z',status:'published'}]
    if(stage==='rich'&&key==='upt_administration_timesheet_labels'){
     labelReads++
     assert.deepEqual(r.request().postDataJSON(),{p_timesheet_ids:[caseId]})
     await new Promise(resolve=>{releaseLabels=resolve;markLabels()})
     json=[{user_id:actorId,crew_name:'Fictieve naam bij uren',event_id:caseId,event_name:'Fictieve naam bij evenement'}]
    }
    if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
    return r.fulfill({status:200,json,headers})
   })
   const page=await ctx.newPage()
   page.setDefaultTimeout(9500)
   const url=origin+'/portals/administration'
   await evidence?.start(page)
   if(malformedOverviewOnly){
    for(const malformed of ['malformed','malformed-array']){
     stage=malformed;await page.goto(url,{waitUntil:'domcontentloaded'})
     const home=page.locator('[data-administration-overview-ready]')
     await home.waitFor()
     const events=home.locator('section').filter({has:page.locator('a[href="/portals/administration/modules/events"]')}).first()
     const automations=home.locator('[data-administration-priority="automations"]')
     await events.getByText(unavailable,{exact:true}).waitFor()
     await automations.getByText(unavailable,{exact:true}).waitFor()
     assert.equal(await home.getByText(allClear,{exact:true}).count(),0)
     await home.locator('[data-administration-priority="rosters"]').getByText('0',{exact:true}).waitFor()
     stage='ready'
     await home.getByRole('button',{name:retry,exact:true}).click()
     await events.getByText('Fictieve planning',{exact:true}).waitFor()
     await automations.getByText('0',{exact:true}).waitFor()
     assert.equal(page.url(),url)
    }
    assert.equal(writes,0)
    console.log('PASS invalid event and automation data recover without hiding other statuses',locale,mobile?'mobile':'desktop')
    await evidence?.finish(page)
    continue
   }
   await page.goto(url+'?slowCore=1',{waitUntil:'domcontentloaded'})
   await page.waitForFunction(()=>window.fixturePausedFinanceReads===1)
   const early=page.locator('[data-administration-overview-partial="true"]')
   await early.locator('[data-administration-priority="inventory"]').getByText('Fictieve voorraad',{exact:false}).waitFor({timeout:2200})
   const pendingFinance=early.locator('[data-administration-priority="finance"]')
   assert.equal(await pendingFinance.getByText('—',{exact:true}).count(),1)
   assert.equal(await pendingFinance.getByText(unavailable,{exact:true}).count(),0)
   assert.equal(await early.getByText(allClear,{exact:true}).count(),0)
   assert.equal(await early.locator('[data-administration-priority]').count(),7)
   assert.equal(await page.locator('[data-administration-overview-ready]').count(),0)
   stage='ready'
   await page.evaluate(()=>window.fixtureReleaseFinance())
   await page.locator('[data-administration-overview-ready] [data-administration-priority="finance"]').getByText('0',{exact:true}).waitFor()
   assert.equal(await early.count(),0)
   assert.equal(writes,0)
   console.log('PASS slow finance status does not block verified inventory or mark the overview settled early',locale,mobile?'mobile':'desktop')
   if(slowCoreOnly){await evidence?.finish(page);continue}
   stage='unknown'
   await page.goto(url,{waitUntil:'domcontentloaded'})
   const home=page.locator('[data-administration-overview-ready]')
   const finance=home.locator('[data-administration-priority="finance"]')
   const notices=home.locator('[data-administration-priority="notifications"]')
   const reload=home.getByRole('button',{name:retry,exact:true})
   await home.waitFor().catch(async error=>{console.error(page.url(),(await page.locator("body").innerText()).slice(0,2000));throw error})
   await finance.getByText(unavailable,{exact:true}).waitFor()
   await notices.getByText(unavailable,{exact:true}).waitFor()
   assert.equal(await finance.getByText('—',{exact:true}).count(),1)
   assert.equal(await home.getByText('Fictieve voorraad',{exact:false}).count(),1)
   assert.equal(await home.getByText(allClear,{exact:true}).count(),0)
   await page.evaluate(()=>{window.fixturePauseFinance=true})
   await (mobile?reload.tap():reload.click())
   await page.waitForFunction(()=>window.fixturePausedFinanceReads===1)
   await reload.and(home.locator('button:not([disabled])')).waitFor()
   await finance.getByText(unavailable,{exact:true}).waitFor()
   await home.getByText('Fictieve voorraad',{exact:false}).waitFor()
   assert.equal(await finance.getByText('—',{exact:true}).count(),1)
   assert.equal(await home.getByText(allClear,{exact:true}).count(),0)
   assert.equal(await home.locator('[data-administration-priority]').count(),7)
   await page.evaluate(()=>{window.fixturePauseFinance=false;window.fixturePauseAllStatus=true})
   await (mobile?reload.tap():reload.click())
   const loading=page.locator('[data-administration-overview-loading]')
   const recover=loading.getByRole('button',{name:retry,exact:true})
   await recover.waitFor()
   assert.equal(await loading.locator('[data-administration-priority]').count(),7)
   assert.equal(await home.count(),0)
   await page.evaluate(()=>{window.fixturePauseAllStatus=false})
   await (mobile?recover.tap():recover.click())
   await reload.waitFor()
   await home.getByText('Fictieve voorraad',{exact:false}).waitFor()
   const initial=financeReads
   stage='broken'
   await (mobile?reload.tap():reload.click())
   await reload.and(home.locator('button:not([disabled])')).waitFor()
   assert.ok(financeReads>initial)
   await finance.getByText(unavailable,{exact:true}).waitFor()
   stage='ready'
   await (mobile?reload.tap():reload.click())
   await home.getByText(allClear,{exact:true}).waitFor()
   assert.equal(await finance.getByText('0',{exact:true}).count(),1)
   assert.equal(await notices.getByText('0',{exact:true}).count(),1)
   assert.equal(await reload.count(),0)
   assert.equal(new URL(page.url()).pathname,'/portals/administration')
   stage='rich'
   await page.goto(url+'?slowLabels=1',{waitUntil:'domcontentloaded'})
   try{
    await Promise.race([labelsAsked,page.waitForTimeout(5000).then(()=>{throw Error('Missing optional label request')})])
    await home.waitFor({timeout:1800})
    assert.equal(await home.locator('[data-administration-priority]').count(),7)
    assert.equal(await home.locator('[data-administration-priority="timesheets"]').getByText('1',{exact:true}).count(),1)
    assert.equal(await home.getByText('Fictieve naam bij uren · Fictieve naam bij evenement',{exact:true}).count(),0)
   }finally{releaseLabels()}
   await home.getByText('Fictieve naam bij uren · Fictieve naam bij evenement',{exact:true}).waitFor()
   const upcoming=home.locator('li').filter({hasText:'Fictief programma stond klaar'})
   await upcoming.getByText(/19:35/).waitFor()
   assert.equal(labelReads,1)
   stage='legacy-admin'
   await page.goto(origin+'/admin',{waitUntil:'domcontentloaded'})
   await page.getByText('Fictieve geplande gebeurtenis',{exact:true}).first().waitFor()
   assert.equal(await page.locator('[data-app-error]').count(),0)
   assert.equal(new URL(page.url()).pathname,'/admin')
   // A hung optional history probe must not block the protected dashboard.
   // Known empty upcoming results remain distinct from unknown past activity.
   stage='stalled-history'
   await page.clock.install()
   const historicalRequest=page.waitForRequest(request=>{
    const loc=new URL(request.url())
    return request.method()==='GET'&&loc.pathname.endsWith('/events')&&loc.searchParams.get('select')==='id'&&loc.searchParams.get('limit')==='1'
   })
   await page.goto(origin+'/admin',{waitUntil:'domcontentloaded'})
   await historicalRequest
   await page.clock.fastForward(4000)
   await page.locator('main h1').waitFor()
   await page.locator('main [role="status"][data-admin-overview-partial]').waitFor()
   assert.equal(await page.getByRole('heading',{name:/Klaar voor je eerste echte evenement|Ready for your first real event|Prêt pour votre premier vrai événement|Bereit für dein erstes echtes Event/}).count(),0,'unknown history must not start first-use onboarding')
   assert.equal(new URL(page.url()).pathname,'/admin')
   assert.equal(writes,0)
   await evidence?.finish(page)
   console.log('PASS Office overview: unknown count, one stalled read preserves other statuses, same-page retry, then confirmed zero',locale,mobile?'mobile':'desktop')
  }finally{await ctx.close()}
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
