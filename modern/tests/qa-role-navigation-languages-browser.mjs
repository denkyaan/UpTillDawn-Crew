// Compiled-application interaction checks with disposable signed-data fixtures.
// Run after VITE_SUPABASE_URL=http://127.0.0.1:55351 npm run build in modern.
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {chromium} from 'playwright'
import {observedBrowserBundleEvidence} from '../tooling/chromium-source-evidence.mjs'
const origin='http://127.0.0.1:55350'
const database=process.env.UPT_UI_FIXTURE_DB_ORIGIN||'http://127.0.0.1:55351'
assert.ok(['http://127.0.0.1:55351','http://127.0.0.1:54321'].includes(database),'ISOLATED_UI_FIXTURE_DATABASE_ONLY')
if(database.endsWith(':54321'))assert.equal(process.env.BOT_SUPABASE_URL,database,'DISPOSABLE_CI_DATABASE_REQUIRED')
const dist=process.env.QA_OFFICE_STATIC_ROOT||fileURLToPath(new URL('../dist',import.meta.url))
const profileRecovery=process.env.UPT_SESSION_PROFILE_RECOVERY_ONLY==='1'
const profileRecoveryBefore=profileRecovery&&process.env.UPT_SESSION_PROFILE_RECOVERY_BEFORE==='1'
const assignmentShape=process.env.UPT_PROMOTION_ASSIGNMENT_SHAPE_ONLY==='1'
const assignmentShapeBefore=assignmentShape&&process.env.UPT_PROMOTION_ASSIGNMENT_SHAPE_BEFORE==='1'
const evidence=process.env.UPT_LOCAL_ROUTE_SOURCE_MAP==='all'?observedBrowserBundleEvidence({
 root:fileURLToPath(new URL('../..',import.meta.url)),dist,origin,fixture:'role-navigation-languages',
}):null
const server=createServer(async(req,res)=>{
 const {pathname}=new URL(req.url,origin)
 const file=pathname.startsWith('/assets/')||pathname.includes('.')?pathname:'/index.html'
 const mime={js:'application/javascript',css:'text/css',html:'text/html',json:'application/json'}
 try{
  res.setHeader('content-type',mime[file.split('.').at(-1)]||'application/octet-stream')
  res.end(await readFile(dist+file))
 }catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(55350,'127.0.0.1',r))
const id='41c1d478-d738-4648-8824-f9ccf21ca701'
const promotionEvent='41c1d478-d738-4648-8824-f9ccf21ca702'
const promotionDesk='41c1d478-d738-4648-8824-f9ccf21ca703'
const signedUser={id,email:'fixture@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const encode=value=>Buffer.from(JSON.stringify(value)).toString('base64url')
const expires_at=Math.floor(Date.now()/1000)+3600
const session={access_token:encode({alg:'HS256'})+'.'+encode({sub:id,exp:expires_at,role:'authenticated',aal:'aal1'})+'.fixture',token_type:'bearer',refresh_token:'fixture-refresh',expires_at,expires_in:3600,user:signedUser}
const labels={
 nl:{events:'Evenementen',promo:'Promotienavigatie',team:'Personeel',teamTitle:'Promotiepersoneel',tasks:'Taken',tasksTitle:'Promotietaken',retry:'Opnieuw proberen',error:'Promotie tijdelijk niet beschikbaar'},
 fr:{events:'Événements',promo:'Navigation promotion',team:'Équipe',teamTitle:'Équipe promotion',tasks:'Tâches',tasksTitle:'Tâches promotionnelles',retry:'Réessayer',error:'Promotion temporairement indisponible'},
 en:{events:'Events',promo:'Promotion navigation',team:'Staff',teamTitle:'Promotion team',tasks:'Tasks',tasksTitle:'Promotion tasks',retry:'Try again',error:'Promotion temporarily unavailable'},
 de:{events:'Veranstaltungen',promo:'Promotionnavigation',team:'Team',teamTitle:'Promotionsteam',tasks:'Aufgaben',tasksTitle:'Promotionaufgaben',retry:'Erneut versuchen',error:'Promotion vorübergehend nicht verfügbar'},
}
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [language,copy] of Object.entries(labels))for(const mobile of [false,true])for(const role of (profileRecovery?['staff']:assignmentShape?['promotion']:['staff','responsible_lead','promotion'])){
  if(profileRecoveryBefore&&(language!=='nl'||mobile))continue
  if(assignmentShapeBefore&&(language!=='nl'||mobile))continue
  const ctx=await browser.newContext({locale:language==='en'?'en-GB':language+'-BE',serviceWorkers:'block',viewport:mobile?{width:390,height:844}:{width:1366,height:900},...(mobile?{isMobile:true,hasTouch:true}:{})})
  try{
   await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},{name:'uptilldawn-language',value:language,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
   await ctx.routeWebSocket('**/*',socket=>socket.close())
   let profileUnavailable=profileRecovery,unavailable=false,brokenAssignment=false,assignmentReads=0,directoryReads=0,activePromotionShift=false
   const userRole=role==='promotion'?'staff':role
   const profile={id,role:userRole,effective_role:userRole,full_name:'Fictieve medewerker',approved:true,account_blocked:false,is_owner:false,verified_email:signedUser.email}
   await ctx.route('**/*',async r=>{
    const loc=new URL(r.request().url()),method=r.request().method()
    if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
    if(loc.origin!==database)return r.fulfill({status:404,body:'{}'})
    const key=loc.pathname.split('/').at(-1)
    if(key==='upt_promotion_directory')directoryReads++
    if(key==='upt_my_portal_assignments')assignmentReads++
    let status=200
    let response=key==='upt_current_session_context'?[profile]:loc.pathname==='/auth/v1/user'?signedUser:key==='upt_promotion_is_blocked'?false:key==='upt_my_portal_assignments'&&role==='promotion'?[{portal:'promotion',role:'promoter',approved:true,revoked_at:null}]:[]
    if(role==='promotion'){
     if(key==='upt_own_profile_details')response=[{...profile,home_address:'Fixture Street 42',email:signedUser.email}]
     if(key==='upt_own_workplace_preference')response=promotionDesk
     if(key==='upt_profile_workplace_options')response=[{id:promotionDesk,name:'Fictional floor'}]
     if(key==='upt_current_profile_completion')response=[{required:false,completed:true}]
     if(activePromotionShift&&key==='shifts')response=[{id:promotionDesk,event_id:promotionEvent,workplace_id:promotionDesk,
      scheduled_start:'2026-01-01T00:00:00Z',scheduled_end:'2099-01-01T00:00:00Z',events:{name:'Fictional event'},workplaces:{name:'Fictional floor'}}]
     if(activePromotionShift&&key==='events')response=[{id:promotionEvent,name:'Fictional event',address:''}]
     if(activePromotionShift&&key==='upt_current_work_context')response=[{event_id:promotionEvent,workplace_id:promotionDesk,
      event_name:'Fictional event',workplace_name:'Fictional floor'}]
    }
    if(profileUnavailable&&key==='upt_current_session_context'){status=403;response={code:'fixture_read_failed'}}
    if(brokenAssignment&&key==='upt_my_portal_assignments')response={status:'temporarily-incomplete'}
    if(unavailable&&key==='upt_my_portal_assignments'){status=503;response={code:'PGRST000',message:'fixture unavailable'}}
    if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(response))response=response[0]??null
    return r.fulfill({status,json:response,headers:{'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS','content-range':'0-0/0'}})
   })
   const page=await ctx.newPage()
   await evidence?.start(page)
   page.setDefaultTimeout(7500)
   const tapOrClick=locator=>mobile?locator.tap():locator.click()
   const app=page.locator('[data-app-shell-ready]')
   if(profileRecovery){
    const target=origin+'/god-mode'
    await page.goto(target)
    if(profileRecoveryBefore){
     await page.waitForURL(origin+'/unauthorized')
     console.log('REPRO failed profile read incorrectly reports that God Mode access was denied')
     continue
    }
    const recovery=page.locator('[data-session-profile-recovery]')
    await recovery.waitFor({state:'visible'})
    assert.equal(page.url(),target,'a failed read must preserve the Maker route')
    assert.equal(await app.count(),0,'no protected content on an unconfirmed role')
    profileUnavailable=false
    await tapOrClick(recovery.getByRole('button',{name:copy.retry,exact:true}))
    await page.waitForURL(origin+'/unauthorized')
    await evidence?.finish(page)
    console.log('PASS profile unavailable is not access denied; retry confirms ordinary account',language,mobile?'mobile':'desktop')
    continue
   }
   if(assignmentShape){
    activePromotionShift=true
    for(const [section,marker] of [['profile','[data-own-profile-form]'],['help','[data-action="incident-submit"]']]){
     brokenAssignment=true
     const initial=assignmentReads
     const url=origin+'/portals/promotion/'+section+'?fixture=assignments'
     await Promise.all([page.waitForResponse(r=>new URL(r.url()).pathname.endsWith('/upt_my_portal_assignments')),page.goto(url)])
     assert.ok(assignmentReads>initial)
     if(assignmentShapeBefore){
      assert.equal(await page.getByRole('heading',{name:copy.error,exact:true}).count(),0)
      console.log('REPRO incomplete assignment read does not offer promotion recovery',section)
      continue
     }
     await page.getByRole('heading',{name:copy.error,exact:true}).waitFor()
     assert.equal(page.url(),url)
     assert.equal(await page.locator(marker).count(),0)
     brokenAssignment=false
     await tapOrClick(page.getByRole('link',{name:copy.retry,exact:true}))
     await page.locator(marker).waitFor()
     assert.equal(page.url(),url)
     assert.equal(await page.getByRole('heading',{name:copy.error,exact:true}).count(),0)
     console.log('PASS promotion assignment read recovers in place',section,language,mobile?'mobile':'desktop')
    }
    await evidence?.finish(page)
    continue
   }
   if(role==='promotion'){
    await page.goto(origin+'/portals/promotion')
    const nav=page.getByRole('navigation',{name:copy.promo,exact:true})
    const team=nav.getByRole('link',{name:copy.team,exact:true})
    await team.waitFor({state:'visible'})
    assert.equal(await nav.getByRole('link').count(),4,'one responsive navigation only')
    await tapOrClick(team)
    await page.waitForURL(origin+'/portals/promotion/staff')
    await page.getByRole('heading',{name:copy.teamTitle,exact:true}).waitFor()
    assert.equal(await team.getAttribute('aria-current'),'page')
    await tapOrClick(nav.getByRole('link',{name:copy.tasks,exact:true}))
    await page.waitForURL(origin+'/portals/promotion/tasks')
    await page.getByRole('heading',{name:copy.tasksTitle,exact:true}).waitFor()
    const before=directoryReads
    unavailable=true
    const saved=origin+'/portals/promotion/staff?view=retry'
    await page.goto(saved)
    await page.getByRole('heading',{name:copy.error,exact:true}).waitFor()
    assert.equal(page.url(),saved)
    assert.equal(directoryReads,before,'unverified access cannot read the directory')
    unavailable=false
    await tapOrClick(page.getByRole('link',{name:copy.retry,exact:true}))
    await page.getByRole('heading',{name:copy.teamTitle,exact:true}).waitFor()
    assert.equal(page.url(),saved,'retry preserves the selected path and query')
    const profilePath='/portals/promotion/profile'
    if(mobile)await page.goto(origin+profilePath)
    else await page.locator('header a[href="'+profilePath+'"]').click()
    await page.waitForURL(origin+profilePath)
    await page.locator('[data-own-profile-form]').waitFor()
    assert.equal(await page.locator('[data-own-profile-form] input[name="address"]').inputValue(),'Fixture Street 42')
    activePromotionShift=true
    await page.goto(origin+'/portals/promotion')
    const helpPath='/portals/promotion/help'
    if(mobile)await page.locator('a[href="'+helpPath+'"]').tap()
    else await page.goto(origin+helpPath)
    await page.waitForURL(origin+helpPath)
    await page.locator('[data-action="incident-submit"]').waitFor()
    assert.equal(await page.locator('form select[name="event"]').inputValue(),promotionEvent)
    assert.equal(await page.locator('form select[name="workplace"]').inputValue(),promotionDesk)
    assert.equal(await page.locator('a[href="/incidents"]').count(),0)
    await app.waitFor()
    await page.evaluate(()=>{
     // The offline event alone does not alter navigator.onLine in a fixture.
     // Keep the loopback transport available to verify the recovery link.
     Object.defineProperty(navigator,'onLine',{configurable:true,value:false})
     window.dispatchEvent(new Event('offline'))
    })
    await tapOrClick(page.locator('[data-sync-state="offline"] a[href="/portals/promotion/sync"]'))
    await page.waitForURL(origin+'/portals/promotion/sync')
   }else{
    await page.goto(origin+'/events')
    const btn=page.locator('button[data-role-category=events]:visible')
    await btn.waitFor()
    await page.waitForFunction(label=>[...document.querySelectorAll('button[data-role-category=events]')].some(b=>b.getClientRects().length&&b.textContent===label),copy.events)
    await tapOrClick(btn)
    const link=page.locator('a[data-layout-key=events]:visible')
    await link.waitFor()
    assert.equal(await link.getAttribute('aria-current'),'page')
    if(mobile){
     const region=page.locator('#role-navigation-subtabs')
     await link.focus()
     await page.keyboard.press('Escape')
     await region.waitFor({state:'detached'})
     assert.equal(await btn.evaluate(node=>document.activeElement===node),true)
     await tapOrClick(btn)
     await tapOrClick(link)
     await region.waitFor({state:'detached'})
    }else{
     await link.focus()
     await page.keyboard.press('Enter')
    }
    await page.waitForURL(origin+'/events')
   }
   await app.waitFor()
   assert.equal(await page.locator('html').getAttribute('lang'),language)
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+4),'no horizontal page overflow')
   await evidence?.finish(page)
   console.log('PASS',language,mobile?'mobile':'desktop',role)
  }finally{await ctx.close()}
 }
 evidence?.write()
}finally{await browser?.close();server.close()}
