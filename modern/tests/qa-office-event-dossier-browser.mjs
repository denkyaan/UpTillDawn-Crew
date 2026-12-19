import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright'
import {decode} from '../../lib/migration/wire.ts'

const verifyDossierStalls=process.env.UPT_DOSSIER_STALL_ONLY==='1'
const reproduceDossierStalls=verifyDossierStalls&&process.env.UPT_DOSSIER_STALL_BEFORE==='1'
const port=55413, origin='http://127.0.0.1:'+port, database='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,database,'DISPOSABLE_CI_DATABASE_REQUIRED')
const root=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)

const actorId='8bf9ce34-a2c7-4a1f-bfff-76b309e31be4', eventId='77aa86bc-306a-4f69-be21-2fcff741642d'
const actor={id:actorId,email:'office@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const profile={id:actorId,role:'admin',effective_role:'admin',approved:true,account_blocked:false,is_owner:false,full_name:'Fictieve medewerker',email:actor.email,verified_email:actor.email}
const encode=o=>Buffer.from(JSON.stringify(o)).toString('base64url')
const expires_at=Math.floor(Date.now()/1000)+3600
const session={access_token:encode({alg:'HS256'})+'.'+encode({sub:actorId,exp:expires_at,role:'authenticated',aal:'aal1'})+'.fixture',token_type:'bearer',refresh_token:'fixture-refresh',expires_at,expires_in:3600,user:actor}
const server=createServer(async(req,res)=>{
 const {pathname}=new URL(req.url,origin)
 const asset=pathname.startsWith('/assets/')||pathname.includes('.')?pathname:'/index.html'
 const types={js:'application/javascript',css:'text/css',html:'text/html',json:'application/json'}
 try{res.setHeader('content-type',types[asset.split('.').at(-1)]||'application/octet-stream');res.end(await readFile(join(root,asset)))}
 catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(port,'127.0.0.1',r))
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 const record={id:eventId,name:'Fictief evenement',status:'closed',startAt:'2025-01-01T10:00:00Z',endAt:'2025-01-01T12:00:00Z',ended:true,registrationDeadline:null,maxJoiners:null}
 const snapshot={event:record,staffing:{workplaces:0,responsibles:0,targetStaff:0,scheduledCrew:0,confirmedMembers:0,waitlist:0},briefing:{required:0,acknowledged:0},checklists:{openingTotal:0,openingCompleted:0,closingTotal:0,closingCompleted:0},inventory:{items:0,lowStock:0,missing:0,damaged:0,assets:0,consumables:0},operations:{openIncidents:0,activeSessions:0,guestlistEntries:0,guestSpots:0,guestCheckedIn:0},sales:{netCents:0,merchCents:0,tokenCents:0},readiness:{responsiblesReady:false,staffingReady:false,briefingReady:false,openingReady:false,inventoryReady:false,noOpenIncidents:true}}
 const station=(receiptCount,originalCashSalesCents,bookedCashCents,issuedHalfUnits,redeemedHalfUnits)=>({receiptCount,originalCashSalesCents,bookedCashCents,issuedHalfUnits,redeemedHalfUnits})
 const report={source:'own-register-receipts',scope:'event',eventId,workplaceId:null,workSessionId:null,...station(3,4473,4475,20,7),outstandingHalfUnits:13,
  stations:{tokens:station(1,3235,3235,20,0),bar:station(1,0,0,0,7),merch:station(1,1238,1240,0,0)}}
 const labels={
  nl:['Administratie tijdelijk niet beschikbaar','Opnieuw proberen','Post-event rapport','Niet beschikbaar'],
  fr:['Administration temporairement indisponible','Réessayer','Rapport après événement','Indisponible'],
  en:['Administration temporarily unavailable','Try again','Post-event report','Unavailable'],
  de:['Verwaltung vorübergehend nicht verfügbar','Erneut versuchen','Veranstaltungsbericht','Nicht verfügbar'],
 }
 const closeText={
  nl:['Geforceerd afsluiten','Reden voor geforceerd afsluiten','Evenement afsluiten','Status opnieuw laden'],
  fr:['Forcer la clôture','Motif de la clôture forcée','Clôturer l’événement','Recharger le statut'],
  en:['Force closure','Reason for forced closure','Close event','Reload event status'],
  de:['Abschluss erzwingen','Grund für den erzwungenen Abschluss','Veranstaltung abschließen','Status neu laden'],
 }
 for(const [locale,[temporary,retry,reportTitle,unknown]] of Object.entries(labels))for(const mobile of [false,true]){
  const ctx=await browser.newContext({locale,serviceWorkers:'block',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
  try{
   await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
   await ctx.routeWebSocket('**/*',ws=>ws.close())
   const correctionLabels={nl:['Open kassacorrecties','Bekijk kassacorrecties','Geen open kassacorrecties.'],fr:['Corrections de caisse en attente','Voir les corrections de caisse','Aucune correction de caisse en attente.'],en:['Pending register corrections','View register corrections','No pending register corrections.'],de:['Offene Kassenkorrekturen','Kassenkorrekturen ansehen','Keine offenen Kassenkorrekturen.']}[locale]
   let stage='snapshot-down',writes=0,closeRequests=0,reportReads=new Set(),alertRole='admin',alertReads=0,registerReads=0
   const pending=[]
   const stall=r=>new Promise(resolve=>pending.push(async()=>{await r.abort().catch(()=>{});resolve()}))
   const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
   await ctx.route('**/*',async r=>{
    const loc=new URL(r.request().url()), method=r.request().method(), key=loc.pathname.split('/').at(-1)
    if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
    if(method==='POST'&&loc.pathname==='/api/migration/actions'&&r.request().headers()['x-uptilldawn-action-hint']==='lib/actions/events.ts#closeEvent'){
     closeRequests++
     const body=await new Response(r.request().postDataBuffer(),{headers:{'content-type':r.request().headers()['content-type']}}).formData()
     assert.equal(body.get('_id'),'lib/actions/events.ts#closeEvent')
     const [fields]=decode(JSON.parse(body.get('_args')),body)
     assert.equal(fields.get('event_id'),eventId)
     assert.equal(fields.get('force'),'on')
     assert.equal(fields.get('reason'),'Fictieve sluitreden')
     if(stage==='close-rejected')return r.fulfill({status:422,json:{error:'PRIVATE fixture value must not be shown'}})
     assert.equal(stage,'close-success')
     stage='verified-empty'
     return r.fulfill({status:200,json:{value:['undefined'],refresh:true}})
    }
    if(method==='POST'&&(loc.pathname==='/api/migration/actions'||key==='upt_admin_event_lifecycle_set'))writes++
    if(loc.origin!==database)return r.fulfill({status:404,json:{}})
    if(method==='OPTIONS')return r.fulfill({status:204,headers})
    if(key==='upt_own_register_admin_report'){
     registerReads++
     assert.equal(alertRole,'admin')
     assert.ok(!stage.startsWith('close-')&&!['snapshot-down','denied','register-archived'].includes(stage),'no register read outside the authorized closed dossier')
     const input=r.request().postDataJSON()
     assert.deepEqual(input,stage==='register-correction'&&Object.hasOwn(input,'p_workplace')?{p_event:eventId,p_workplace:null}:{p_event:eventId})
     if(stage==='register-stalled')return stall(r)
     if(stage==='register-down')return r.fulfill({status:503,json:{code:'PGRST000',message:'PRIVATE diagnostic'},headers:{...headers,'retry-after':'0','access-control-expose-headers':'Retry-After'}})
     const empty=station(0,0,0,0,0)
     const entry=stage==='register-paper-mismatch'?{...report,outstandingHalfUnits:null,paperBalance:{state:'review',recordedIssuedVouchers:11,legacyCollectedVouchers:1}}:stage==='register-wrong-event'?{...report,eventId:actorId}:stage==='register-zero'?{...report,...empty,outstandingHalfUnits:0,stations:{tokens:empty,bar:empty,merch:empty}}:report
     const correctionSummary=stage==='register-zero'?{total:0,wrong_items:0,wrong_tender:0,duplicate_suspected:0,other_discrepancy:0}:
      stage==='register-correction'?{total:2,wrong_items:1,wrong_tender:1,duplicate_suspected:0,other_discrepancy:0}:null
     const json=stage.startsWith('register-')?{status:'confirmed',report:entry,correctionSummary}:{status:'not_active'}
     return r.fulfill({status:200,json,headers})
    }
    if(key==='upt_event_command_snapshot'){
     if(stage==='snapshot-down')return r.fulfill({status:503,json:{code:'PGRST000',message:'fixture snapshot interrupted'},headers:{...headers,'retry-after':'0','access-control-expose-headers':'Retry-After'}})
     if(stage==='denied')return r.fulfill({status:403,json:{code:'42501',message:'fixture denied'},headers})
     if(stage==='legacy-denied')return r.fulfill({status:400,json:{code:'P0001',message:'Geen toegang.'},headers})
     if(stage==='snapshot-wrong')return r.fulfill({status:200,json:{...snapshot,event:{...record,id:actorId,name:'Verkeerd evenement mag niet zichtbaar zijn'}},headers})
     if(stage==='snapshot-partial')return r.fulfill({status:200,json:{...snapshot,operations:{}},headers})
     return r.fulfill({status:200,json:stage.startsWith('close-')?{...snapshot,event:{...record,status:'end',ended:true}}:stage==='register-archived'?{...snapshot,event:{...record,status:'archived'}}:stage.startsWith('register-')?{...snapshot,sales:{...snapshot.sales,netCents:1400}}:snapshot,headers})
    }
    if(key==='upt_operational_alerts'){
     alertReads++
     assert.ok(['admin','responsible_lead'].includes(alertRole))
     assert.equal(method,'GET')
     assert.equal(loc.searchParams.get('event_id'),'eq.'+eventId)
     assert.match(r.request().headers().prefer,/count=exact/)
     const alert={id:'65a4977a-4b9b-4373-b97c-ff16936e3064',event_id:eventId,kind:'understaffed',
      detected_at:record.startAt,workplace_id:null,active_staff:2,minimum_staff:null,observed_minutes:null,threshold_minutes:null}
     if(stage==='alerts-stalled')return stall(r)
     if(stage==='alerts-down')return r.fulfill({status:503,json:{code:'PGRST000',message:'PRIVATE diagnostic'},headers:{...headers,'retry-after':'0','access-control-expose-headers':'Retry-After'}})
     const rows=stage==='alerts-ready'||stage==='alerts-partial'?[alert]:
      stage==='alerts-foreign'?[{...alert,event_id:'696dc3a6-d4a7-4292-9eef-f9200dcad539'}]:[]
     const count=stage==='alerts-partial'?2:rows.length
     return r.fulfill({status:200,json:rows,headers:{...headers,'access-control-expose-headers':'content-range','content-range':count?`0-0/${count}`:'*/0'}})
    }
    const reportSource=['shifts','work_sessions','incidents'].includes(key)&&loc.searchParams.get('event_id')==='eq.'+eventId
    if(reportSource){
     reportReads.add(key)
     if(stage==='report-down')return r.fulfill({status:503,json:{code:'PGRST000',message:'fixture report interrupted'},headers:{...headers,'retry-after':'0','access-control-expose-headers':'Retry-After'}})
     let count=0,json=[]
     if(stage==='truncated'&&key==='work_sessions'){
      count=2;json=[{id:'11804090-c83c-453f-a5e7-52b424a62ce0',event_id:eventId,user_id:actorId,started_at:record.startAt,ended_at:record.endAt}]
     }
     if(stage==='truncated'&&key==='incidents')count=4
     if(key==='work_sessions'&&(stage==='open-session'||stage==='gross-total')){
      count=2
      json=[{id:'11804090-c83c-453f-a5e7-52b424a62ce0',event_id:eventId,user_id:actorId,started_at:'2025-01-01T10:00:00Z',ended_at:'2025-01-01T10:00:29Z'},
       {id:'99e5730e-bea7-42db-9798-78a2ed844074',event_id:eventId,user_id:actorId,started_at:'2025-01-01T11:00:00Z',ended_at:stage==='open-session'?null:'2025-01-01T11:00:29Z'}]
     }
     const responseHeaders={...headers,'access-control-expose-headers':'content-range','content-range':count?`0-${Math.max(0,method==='HEAD'?count-1:json.length-1)}/${count}`:'*/0'}
     if(method==='HEAD')return r.fulfill({status:200,headers:responseHeaders})
     return r.fulfill({status:200,json,headers:responseHeaders})
    }
    let json=key==='upt_current_session_context'?[{...profile,role:alertRole,effective_role:alertRole}]:loc.pathname==='/auth/v1/user'?actor:
     key==='upt_is_admin'||key==='upt_can_manage_administration'?alertRole==='admin':
     key==='upt_my_portal_assignments'?[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]:
     key==='upt_chat_unread_total'||key==='upt_notification_badge_count'?0:
     key==='upt_admin_event_lifecycle_get'?{}:
     key==='upt_event_readiness_details'?stage==='details-partial'?{missingResponsibles:[]}:{
      missingResponsibles:[],missingBriefings:[],missingOpeningChecklists:[] }:
     key==='events'?[{id:eventId,name:record.name,status:record.status,created_by:actorId,start_at:record.startAt,end_at:record.endAt,venue:'Fictieve zaal'}]:[]
    if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
    return r.fulfill({status:200,json,headers})
   })
   const page=await ctx.newPage(),path=origin+'/portals/administration/modules/events/'+eventId+'/command'
   page.setDefaultTimeout(15000)
   const crewSalesHref='/sales?event='+eventId
   const officeSalesHref='/portals/administration/sales?event='+eventId
   const salesInDossier=href=>page.locator('main header a[href="'+href+'"]')
   if(process.env.UPT_DOSSIER_SALES_LINKS_ONLY==='1'){
    stage='verified-empty'
    const crew=origin+'/events/'+eventId+'/command'
    for(const [target,href] of [[path,officeSalesHref],[crew,crewSalesHref]]){
     await page.goto(target,{waitUntil:'domcontentloaded'})
     await page.getByRole('heading',{name:record.name,exact:true}).waitFor()
     const link=salesInDossier(href)
     assert.equal(await link.count(),1,'authorized sales link stays in the active portal')
     await (mobile?link.tap():link.click())
     await page.waitForURL(origin+href)
    }
    await page.goto(crew,{waitUntil:'domcontentloaded'})
    for(const role of ['responsible_lead','staff']){
     alertRole=role
     await page.reload({waitUntil:'domcontentloaded'})
     await page.getByRole('heading',{name:record.name,exact:true}).waitFor()
     assert.equal(page.url(),crew)
     assert.equal(await salesInDossier(crewSalesHref).count(),0,role+' must not see an admin-only sales link')
    }
    assert.equal(writes,0)
    console.log('PASS dossier Sales link only appears in authorized workspace',locale,mobile?'mobile':'desktop')
    continue
   }
   if(process.env.UPT_END_REPORT_RETRY_ONLY==='1'){
    for(const target of [path,origin+'/events/'+eventId+'/command']){
     stage='truncated'
     await page.goto(target,{waitUntil:'domcontentloaded'})
     const panel=page.locator('[data-event-end-report]')
     await panel.getByRole('heading',{name:reportTitle,exact:true}).waitFor()
     await panel.getByRole('status').waitFor()
     assert.deepEqual((await panel.locator('b').allTextContents()).slice(0,4),['0',unknown,unknown,'4'])
     const retryReport=panel.getByRole('link',{name:retry,exact:true})
     await retryReport.waitFor({timeout:4000})
     assert.equal(new URL(await retryReport.getAttribute('href'),origin).href,target)
     stage='verified-empty'
     await (mobile?retryReport.tap():retryReport.click())
     await panel.getByRole('heading',{name:reportTitle,exact:true}).waitFor()
     assert.deepEqual((await panel.locator('b').allTextContents()).slice(0,4).map(v=>v.match(/\d+/g)),[['0'],['0'],['0','0'],['0']])
     assert.equal(await retryReport.count(),0)
     assert.equal(page.url(),target)
     assert.equal(writes,0)
     stage='open-session'
     await page.reload({waitUntil:'domcontentloaded'})
     await panel.locator('[data-event-report-time]').getByRole('status').waitFor()
     assert.equal(await retryReport.count(),0,'open session is not an outage')
     console.log('PASS end report reload stays in dossier',target,locale,mobile?'mobile':'desktop')
    }
    continue
   }
   if(verifyDossierStalls){
    for(const [suffix,scenario,unconfirmed,restored] of [
     ['/portals/administration/modules/events/','register-stalled','[data-event-register-total="unavailable"]','[data-event-register-total="verified"]'],
     ['/events/','alerts-stalled','[data-event-alerts="unverified"]','[data-event-alerts="verified"]'],
    ]){
     stage=scenario
     const target=origin+suffix+eventId+'/command'
     await page.goto(target,{waitUntil:'domcontentloaded'})
     for(let i=0;!pending.length&&i<120;i++)await new Promise(r=>setTimeout(r,25))
     assert.ok(pending.length)
     const heading=page.getByRole('heading',{name:record.name,exact:true})
     if(reproduceDossierStalls){
      await assert.rejects(heading.waitFor({timeout:4200}),{name:'TimeoutError'})
     }else{
      await heading.waitFor({timeout:5000})
      await page.getByRole('heading',{name:reportTitle,exact:true}).waitFor()
      const warning=page.locator(unconfirmed)
      await warning.getByRole('status').waitFor()
      assert.equal(await page.locator(restored).count(),0)
      const recover=warning.getByRole('link')
      assert.equal(new URL(await recover.getAttribute('href'),origin).href,target)
      stage=scenario==='register-stalled'?'register-verified':'alerts-ready'
      await (mobile?recover.tap():recover.click())
      await page.locator(restored).waitFor()
      assert.equal(page.url(),target)
      assert.equal(await warning.count(),0)
     }
     await Promise.all(pending.splice(0).map(stop=>stop()))
     assert.equal(writes,0)
     console.log(reproduceDossierStalls?'REPRO optional read hides dossier':'PASS dossier stays open and scoped retry restores delayed section',scenario,locale,mobile?'mobile':'desktop')
    }
    continue
   }
   await page.goto(path,{waitUntil:'domcontentloaded'})
   await page.getByRole('heading',{name:temporary,exact:true}).waitFor()
   assert.equal(page.url(),path)
   assert.equal(reportReads.size,0,'temporary snapshot outage may not start end-report reads')
   assert.equal(registerReads,0)
   const retryLink=page.getByRole('link',{name:retry,exact:true})
   for(const broken of ['snapshot-wrong','snapshot-partial']){
    stage=broken
    await (mobile?retryLink.tap():retryLink.click())
    await page.getByRole('heading',{name:temporary,exact:true}).waitFor()
    assert.equal(page.url(),path)
    assert.equal(await page.getByText('Verkeerd evenement mag niet zichtbaar zijn',{exact:true}).count(),0)
    assert.equal(await page.locator('[data-event-end-report], [data-event-close]').count(),0)
    assert.equal(reportReads.size,0)
    assert.equal(registerReads,0)
   }
   stage='details-partial'
   await (mobile?retryLink.tap():retryLink.click())
   const unknownDetails=page.locator('[data-event-workplace-details="unavailable"]')
   await unknownDetails.getByRole('status').waitFor()
   assert.equal(await page.getByRole('heading',{name:record.name,exact:true}).count(),1)
   stage='verified-empty'
   await (mobile?unknownDetails.getByRole('link',{name:retry,exact:true}).tap():unknownDetails.getByRole('link',{name:retry,exact:true}).click())
   await page.getByRole('heading',{name:record.name,exact:true}).waitFor()
   assert.equal(await unknownDetails.count(),0)
   stage='snapshot-down'
   await page.reload()
   await page.getByRole('heading',{name:temporary,exact:true}).waitFor()
   stage='report-down'
   await (mobile?retryLink.tap():retryLink.click())
   const panel=page.locator('[data-event-end-report]')
   await panel.getByRole('heading',{name:reportTitle,exact:true}).waitFor()
   await panel.getByRole('status').waitFor()
   assert.equal(page.url(),path)
   assert.deepEqual((await panel.locator('b').allTextContents()).slice(0,4),[unknown,unknown,unknown,unknown])
   assert.deepEqual([...reportReads].sort(),['incidents','shifts','work_sessions'])
   stage='truncated'
   await page.reload()
   await panel.getByRole('status').waitFor()
   const partial=(await panel.locator('b').allTextContents()).slice(0,4)
   assert.deepEqual(partial,['0',unknown,unknown,'4'])
   stage='verified-empty'
   await page.reload()
   await panel.getByRole('heading',{name:reportTitle,exact:true}).waitFor()
   assert.equal(await panel.getByRole('status').count(),0)
   assert.deepEqual((await panel.locator('b').allTextContents()).slice(0,4).map(v=>v.match(/\d+/g)),[['0'],['0'],['0','0'],['0']])
   const time=panel.locator('[data-event-report-time]')
   const netNotes={nl:'Inclusief pauzes.',fr:'Pauses comprises.',en:'Includes breaks.',de:'Einschließlich Pausen.'}
   stage='open-session'
   await page.reload()
   await time.getByRole('status').waitFor()
   assert.equal(await time.locator('b').textContent(),unknown)
   assert.ok((await time.textContent()).includes(netNotes[locale]))
   assert.deepEqual((await panel.locator('b').allTextContents()).slice(0,2),['0','1'],'open sessions still count for attendance')
   stage='gross-total'
   await page.reload()
   await time.locator('b').waitFor()
   assert.deepEqual((await time.locator('b').textContent()).match(/\d+/g),['0','1'],'round total 58 seconds once, not every separate 29-second session')
   assert.equal(await time.getByRole('status').count(),0)
   assert.equal(await panel.getByRole('status').count(),0)
   const register=panel.locator('[data-event-register-total]')
   await panel.locator('[data-event-register-total="inactive"]').waitFor()
   const money=(cents)=>new Intl.NumberFormat({nl:'nl-BE',fr:'fr-BE',en:'en-GB',de:'de-DE'}[locale],{style:'currency',currency:'EUR'}).format(cents/100)
   const voucher=(amount)=>new Intl.NumberFormat({nl:'nl-BE',fr:'fr-BE',en:'en-GB',de:'de-DE'}[locale]).format(amount)
   const registerRetry={nl:'Kassasaldo opnieuw laden',fr:'Recharger le solde de caisse',en:'Reload register balance',de:'Kassensaldo neu laden'}[locale]
   for(const eventPath of [path,origin+'/events/'+eventId+'/command']){
    stage='register-down'
    await page.goto(eventPath,{waitUntil:'domcontentloaded'})
    await panel.locator('[data-event-register-total="unavailable"]').waitFor()
    assert.equal(await register.locator('dd').count(),0)
    assert.doesNotMatch(await register.textContent(),/PRIVATE/)
    stage='register-verified'
    const retryRegister=register.getByRole('link',{name:registerRetry,exact:true})
    await (mobile?retryRegister.tap():retryRegister.click())
    await panel.locator('[data-event-register-total="verified"]').waitFor()
    assert.equal(page.url(),eventPath)
    assert.equal(await register.locator('[data-register-booked]').textContent(),money(4475))
    assert.equal(await register.locator('[data-register-before-rounding]').textContent(),money(4473))
    assert.equal(await register.locator('[data-register-issued]').textContent(),voucher(10))
    assert.equal(await register.locator('[data-register-redeemed]').textContent(),voucher(3.5))
    assert.equal(await register.locator('[data-register-outstanding]').textContent(),voucher(6.5))
    assert.match((await panel.locator('b').allTextContents())[4],/14/,'existing net total remains separate')
    const correction=register.locator('[data-register-closeout-corrections]')
    await register.locator('[data-register-closeout-corrections="unknown"]').waitFor()
    assert.equal(await correction.getByRole('status').count(),1)
    stage='register-paper-mismatch'
    await page.reload()
    const balanceWarning=register.locator('[data-paper-balance-review]')
    await balanceWarning.waitFor()
    assert.deepEqual(await balanceWarning.locator('dd').allTextContents(),['11','1'])
    assert.equal(await register.locator('[data-register-outstanding]').count(),0)
    assert.equal(await register.locator('[data-register-booked]').textContent(),money(4475))
    stage='register-correction'
    await page.reload()
    await correction.getByText(correctionLabels[0]+': 2',{exact:true}).waitFor()
    const review=correction.getByRole('link',{name:correctionLabels[1],exact:true})
    const sales=(eventPath===path?'/portals/administration/sales':'/sales')+'?event='+eventId+'&registerReport=1#own-register-report'
    assert.equal(await review.getAttribute('href'),sales)
    await (mobile?review.tap():review.click())
    await page.waitForURL(origin+sales)
    const reviewed=page.locator('[data-own-corrections-total]')
    await reviewed.waitFor()
    assert.equal(await reviewed.textContent(),'2')
    stage='register-zero'
    await page.goto(eventPath,{waitUntil:'domcontentloaded'})
    await panel.locator('[data-event-register-total="verified"]').waitFor()
    assert.equal(await register.locator('[data-register-booked]').textContent(),money(0))
    await correction.getByText(correctionLabels[2],{exact:true}).waitFor()
    assert.equal(await correction.getByRole('link').count(),0)
    stage='register-wrong-event'
    await page.reload()
    await panel.locator('[data-event-register-total="unavailable"]').waitFor()
    assert.equal(await register.locator('dd').count(),0)
    stage='register-archived'
    const beforeArchive=registerReads
    await page.reload()
    await panel.locator('[data-event-register-total="archived"]').waitFor()
    assert.equal(registerReads,beforeArchive)
   }
   const alerts=page.locator('[data-event-alerts]')
   const copy={nl:['Meldingen opnieuw laden','Niet bevestigd'],fr:['Recharger les alertes','Non confirmé'],
    en:['Reload alerts','Not confirmed'],de:['Meldungen neu laden','Nicht bestätigt']}[locale]
   for(const eventPath of [path,origin+'/events/'+eventId+'/command']){
    stage='alerts-down'
    await page.goto(eventPath,{waitUntil:'domcontentloaded'})
    await alerts.getByRole('status').waitFor()
    assert.doesNotMatch(await alerts.textContent(),/PRIVATE/)
    stage='alerts-ready'
    const reloadAlerts=alerts.getByRole('link',{name:copy[0],exact:true})
    await (mobile?reloadAlerts.tap():reloadAlerts.click())
    await page.locator('[data-event-alerts="verified"]').waitFor()
    assert.equal(page.url(),eventPath)
    assert.ok((await alerts.textContent()).includes(copy[1]),'missing threshold must not display zero')
    assert.doesNotMatch(await alerts.textContent(),/2\s*\/\s*0/)
    for(const broken of ['alerts-partial','alerts-foreign']){
     stage=broken
     await page.reload()
     await alerts.getByRole('status').waitFor()
     assert.equal(await alerts.locator('article').count(),0)
    }
    stage='verified-empty'
    await page.reload()
    await page.getByRole('heading',{name:record.name,exact:true}).waitFor()
    assert.equal(await alerts.count(),0,'only a confirmed empty query may suppress alerts')
   }
   const crewPath=origin+'/events/'+eventId+'/command'
   const crewUnavailable={nl:'Evenementdossier niet beschikbaar',fr:'Dossier événement indisponible',
    en:'Event case unavailable',de:'Veranstaltungsakte nicht verfügbar'}[locale]
   const beforeWrongCrew=registerReads
   stage='snapshot-wrong'
   await page.goto(crewPath,{waitUntil:'domcontentloaded'})
   await page.getByRole('heading',{name:crewUnavailable,exact:true}).waitFor()
   assert.equal(page.url(),crewPath)
   assert.equal(await panel.count(),0)
   assert.equal(registerReads,beforeWrongCrew)
   stage='verified-empty'
   await (mobile?retryLink.tap():retryLink.click())
   await panel.waitFor()
   assert.equal(page.url(),crewPath)
   assert.equal(await salesInDossier(crewSalesHref).count(),1)
   await page.goto(path,{waitUntil:'domcontentloaded'})
   await panel.waitFor()
   assert.equal(await salesInDossier(officeSalesHref).count(),1)
   const closePanel=page.locator('[data-event-close]')
   assert.equal(await closePanel.count(),0,'already closed events cannot be closed again')
   assert.equal(await page.locator('dialog form input[name="event_id"][value="'+eventId+'"]').count(),1)
   const [forceText,reasonText,submitText,checkText]=closeText[locale]
   const tap=target=>mobile?target.tap():target.click()
   stage='close-rejected'
   await page.reload()
   await closePanel.waitFor()
   const force=closePanel.getByRole('checkbox',{name:forceText,exact:true})
   const reason=closePanel.getByRole('textbox',{name:reasonText,exact:true})
   const submit=closePanel.getByRole('button',{name:submitText,exact:true})
   assert.equal(await reason.count(),0)
   await tap(force)
   await reason.waitFor()
   const helpId=await reason.getAttribute('aria-describedby')
   assert.ok(helpId)
   assert.ok((await closePanel.locator('[id='+JSON.stringify(helpId)+']').textContent()).includes('5'))
   assert.equal(await submit.isEnabled(),false)
   await reason.fill('    x   ')
   assert.equal(await submit.isEnabled(),false)
   assert.equal(closeRequests,0)
   await reason.fill('Fictieve sluitreden')
   await tap(submit)
   const alert=closePanel.getByRole('alert')
   await alert.waitFor()
   assert.doesNotMatch(await alert.textContent(),/PRIVATE/)
   assert.equal(await reason.inputValue(),'Fictieve sluitreden')
   assert.equal(await submit.isEnabled(),false,'ambiguous response cannot be resubmitted without rechecking status')
   assert.equal(page.url(),path)
   assert.equal(closeRequests,1)
   stage='close-success'
   await tap(closePanel.getByRole('button',{name:checkText,exact:true}))
   await closePanel.waitFor()
   assert.equal(closeRequests,1,'status reload only reads')
   await tap(force)
   await reason.fill('Fictieve sluitreden')
   await tap(submit)
   await panel.waitFor()
   assert.equal(await closePanel.count(),0)
   assert.equal(closeRequests,2)
   assert.equal(page.url(),path)
   stage='denied'
   reportReads.clear()
   const beforeDeny=registerReads
   await page.reload()
   await page.waitForURL(origin+'/portals/administration/modules/events')
   assert.equal(reportReads.size,0,'confirmed denial must not start end-report reads')
   assert.equal(registerReads,beforeDeny)
   stage='legacy-denied'
   await page.goto(path,{waitUntil:'domcontentloaded'})
   await page.waitForURL(origin+'/portals/administration/modules/events')
   assert.equal(reportReads.size,0,'legacy SQL denial must not be presented as a temporary error')
   assert.equal(registerReads,beforeDeny)
   assert.equal(writes,0)
   stage='alerts-ready'
   alertRole='responsible_lead'
   await page.goto(origin+'/events/'+eventId+'/command',{waitUntil:'domcontentloaded'})
   await page.locator('[data-event-alerts="verified"]').waitFor()
   assert.equal(await page.locator('[data-event-end-report]').count(),0)
   assert.equal(await salesInDossier(crewSalesHref).count(),0,'responsible must not see an admin-only sales link')
   alertRole='staff'
   const previousReads=alertReads,previousRegisterReads=registerReads
   await page.reload()
   await page.getByRole('heading',{name:record.name,exact:true}).waitFor()
   assert.equal(alertReads,previousReads,'staff must not query the operational alerts RPC')
   assert.equal(await alerts.count(),0)
   assert.equal(registerReads,previousRegisterReads)
   assert.equal(await salesInDossier(crewSalesHref).count(),0,'staff must not see an admin-only sales link')
   console.log('PASS Office / Admin / Responsible alerts and event register with read retry; staff receives no privileged reads',locale,mobile?'mobile':'desktop')
  }finally{await ctx.close()}
 }
}finally{await browser?.close();await new Promise(r=>server.close(r))}
