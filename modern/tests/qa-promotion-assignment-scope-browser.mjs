import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright'
import {builtBrowserChunkEvidence} from '../tooling/chromium-source-evidence.mjs'

const verifyPublication=process.env.UPT_PROMOTION_PUBLICATION_ONLY==='1'
const fixtureInstagram='https://www.instagram.com/p/fixture-publication/'
const fixtureFacebook='https://www.facebook.com/fixture-publication/posts/1'
const verifyPayload=process.env.UPT_PROMOTION_PAYLOAD_READS==='1'
const reproducePayload=verifyPayload&&process.env.UPT_PROMOTION_PAYLOAD_BEFORE==='1'
const verifyStalledReads=process.env.UPT_PROMOTION_STALLED_READS_ONLY==='1'
const verifyRestrictionReads=process.env.UPT_PROMOTION_RESTRICTION_READS_ONLY==='1'
const reproduceRestrictionReads=verifyRestrictionReads&&process.env.UPT_PROMOTION_RESTRICTION_READS_BEFORE==='1'
const reproduceStalledReads=verifyStalledReads&&process.env.UPT_PROMOTION_STALLED_READS_BEFORE==='1'
const port=verifyRestrictionReads?55436:55435, origin='http://127.0.0.1:'+port, database='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,database,'DISPOSABLE_CI_DATABASE_REQUIRED')
const root=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)

const evidence=process.env.UPT_LOCAL_ROUTE_SOURCE_MAP==='1'?builtBrowserChunkEvidence({
 root:resolve(import.meta.dirname,'../..'),dist:root,origin,fixture:'promotion-assignment-routed',
 tracked:['app/(app)/portals/promotion/tasks/page.tsx',...(verifyPublication?['components/promotion/promotion-publication-links.tsx']:[])],
}):null
const homeEvidence=!verifyPublication&&!verifyStalledReads&&process.env.UPT_LOCAL_ROUTE_SOURCE_MAP==='1'?builtBrowserChunkEvidence({
 root:resolve(import.meta.dirname,'../..'),dist:root,origin,fixture:'promotion-home-read-recovery-routed',
 tracked:['app/(app)/portals/promotion/page.tsx'],
}):null
const recoveryCopy={
 nl:['Bewijsfoto','Je promotietoegang kon niet worden gecontroleerd. Probeer opnieuw voordat je een taak start of bewijs indient.','Opnieuw proberen'],
 en:['Evidence photo','Could not check your promotion access. Try again before starting a task or submitting evidence.','Try again'],
 fr:['Photo justificative','Impossible de vérifier votre accès à la promotion. Réessayez avant de démarrer une tâche ou d’envoyer une preuve.','Réessayer'],
 de:['Nachweisfoto','Dein Promotionzugriff konnte nicht geprüft werden. Versuche es erneut, bevor du eine Aufgabe startest oder einen Nachweis einreichst.','Erneut versuchen'],
}
const actorId='8bf9ce34-a2c7-4a1f-bfff-76b309e31be4', eventId='77aa86bc-306a-4f69-be21-2fcff741642d'
const actor={id:actorId,email:'office@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const profile={id:actorId,role:'staff',effective_role:'staff',approved:true,account_blocked:false,is_owner:false,full_name:'Fictieve medewerker',email:actor.email,verified_email:actor.email}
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
const copies={
 nl:['Promotietaken','Oudere evenementopdracht: type nog niet bevestigd','Oudere open opdrachten zonder bevestigd type','Openstaande opdrachten'],
 fr:['Tâches promotionnelles','Ancienne mission événementielle : type non confirmé','Anciennes missions ouvertes sans type confirmé','Missions en cours'],
 en:['Promotion tasks','Earlier event assignment: type not confirmed','Earlier open assignments with an unconfirmed type','Open assignments'],
 de:['Promotionaufgaben','Älterer Veranstaltungsauftrag: Typ nicht bestätigt','Ältere offene Aufträge ohne bestätigten Typ','Offene Aufgaben'],
}
const readErrors={
 nl:['Taken kunnen momenteel niet worden geladen.','Bewijsstatussen konden niet geladen worden. Controleer je indieningen later opnieuw.'],
 fr:['Impossible de charger les tâches.','Les statuts des preuves sont indisponibles. Réessayez plus tard.'],
 en:['Tasks are currently unavailable.','Evidence statuses are unavailable. Check your submissions again later.'],
 de:['Aufgaben derzeit nicht verfügbar.','Nachweisstatus nicht verfügbar. Bitte später erneut prüfen.'],
}
const path=origin+'/portals/promotion/tasks', home=origin+'/portals/promotion'
const fixtures=[
 {id:'72bc7c55-3b08-49dc-bcf2-bcceaa4c80d8',portal_scope:'promotion',status:'NOT STARTED',title:'QA confirmed event promo',event:eventId},
 {id:'82bc7c55-3b08-49dc-bcf2-bcceaa4c80d8',portal_scope:'event_operations',status:'NOT STARTED',title:'QA crew task',event:eventId},
 {id:'92bc7c55-3b08-49dc-bcf2-bcceaa4c80d8',portal_scope:null,status:'IN PROGRESS',title:'QA older event work',event:eventId},
 {id:'a2bc7c55-3b08-49dc-bcf2-bcceaa4c80d8',portal_scope:null,status:'IN PROGRESS',title:'QA known general promo',event:null},
].map(x=>({...x,confirmed_at:x.title==='QA known general promo'?'2026-01-02T10:00:00Z':null,created_at:'2026-01-01T10:00:00Z',tasks:{id:x.id,title:x.title,description:verifyPublication&&x.title==='QA known general promo'?`Bekijk ${fixtureInstagram} en ${fixtureFacebook}. Controle: https://fixture.example.invalid/ignored`:'',event_id:x.event,updated_at:'2026-01-01T10:00:00Z',promotion_only:x.event===null}}))
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [locale,words] of Object.entries(copies))for(const mobile of [false,true]){
  if(reproducePayload&&(locale!=='nl'||mobile))continue
  const ctx=await browser.newContext({locale,serviceWorkers:'block',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
  try{
   await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
   await ctx.routeWebSocket('**/*',ws=>ws.close())
   let summary=0,lists=0,writes=0,restriction='normal',failure=''
   const pending=[]
   await ctx.route('**/*',async r=>{
    const loc=new URL(r.request().url()), method=r.request().method(), key=loc.pathname.split('/').at(-1)
    if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
    if(verifyPublication&&[fixtureInstagram,fixtureFacebook].includes(loc.href)){
     assert.equal(method,'GET')
     return r.fulfill({contentType:'text/html',body:'<!doctype html><h1>Isolated publication fixture</h1>'})
    }
    if(loc.origin!==database)return r.fulfill({status:404,json:{}})
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
    if(method==='OPTIONS')return r.fulfill({status:204,headers})
    if(key==='task_assignments'){
     assert.equal(method,'GET');assert.equal(loc.searchParams.get('user_id'),'eq.'+actorId)
     assert.equal(loc.searchParams.get('or'),'(portal_scope.is.null,portal_scope.eq.promotion)')
     assert.match(loc.searchParams.get('select'),/tasks!inner/)
     lists++
    }
    if(key==='upt_my_promotion_assignment_summary')summary++
    if(key==='upt_start_promotion_task'||key==='upt_submit_promotion_evidence')writes++
    if((key==='task_assignments'&&failure.startsWith('task-body-'))||(key==='promotion_evidence'&&failure.startsWith('evidence-body-'))){
     return r.fulfill({status:200,body:failure.endsWith('-missing')?'null':'[null]',contentType:'application/json',headers})
    }
    if(key==='upt_promotion_is_blocked'&&restriction==='unknown')return r.fulfill({status:503,json:{code:'PGRST000',message:'PRIVATE diagnostic'},
     headers:{...headers,'retry-after':'0','access-control-expose-headers':'Retry-After'}})
    if((failure==='assignments-stall'&&key==='task_assignments')||(failure==='evidence-stall'&&key==='promotion_evidence')||(failure==='restriction-stall'&&key==='upt_promotion_is_blocked')||(failure==='summary-stall'&&key==='upt_my_promotion_assignment_summary')){
     assert.equal(method,key.startsWith('upt_')?'POST':'GET')
     if(key==='promotion_evidence'){
      assert.equal(loc.searchParams.get('submitted_by'),'eq.'+actorId)
      assert.ok(!loc.searchParams.get('assignment_id').includes(fixtures[1].id))
     }
     return new Promise(resolve=>pending.push(async()=>{await r.abort().catch(()=>{});resolve()}))
    }
    if((failure==='assignments'&&key==='task_assignments')||(failure==='evidence'&&key==='promotion_evidence'))return r.fulfill({status:503,json:{code:'PGRST000',message:'PRIVATE diagnostic'},headers:{...headers,'retry-after':'0','access-control-expose-headers':'Retry-After'}})
    let json=key==='upt_current_session_context'?[profile]:loc.pathname==='/auth/v1/user'?actor:
     key==='upt_is_admin'?false:key==='upt_promotion_is_blocked'?restriction==='blocked':
     key==='upt_my_portal_assignments'?[{portal:'promotion',role:'promoter',approved:true,revoked_at:null},{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]:
     key==='upt_chat_unread_total'||key==='upt_notification_badge_count'?0:
     key==='upt_my_promotion_assignment_summary'?[{not_started:1,in_progress:1,unclassified:1}]:
     key==='task_assignments'?fixtures.filter(x=>x.portal_scope!=='event_operations'):[]
    if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
    return r.fulfill({status:200,json,headers})
   })
   const page=await ctx.newPage();page.setDefaultTimeout(7500)
   if(verifyPublication){
    await evidence?.start(page)
    await page.goto(path,{waitUntil:'domcontentloaded'})
    const assignment=page.locator('li').filter({has:page.getByRole('heading',{name:'QA known general promo',exact:true})})
    assert.equal(await assignment.locator('a[href^="https://fixture.example.invalid/"]').count(),0)
    for(const [label,dest] of [['Instagram',fixtureInstagram],['Facebook',fixtureFacebook]]){
     const link=assignment.getByRole('link',{name:label,exact:true})
     await link.waitFor()
     assert.equal(await link.getAttribute('href'),dest)
     assert.equal(await link.getAttribute('target'),'_blank')
     assert.equal(await link.getAttribute('rel'),'noopener noreferrer')
     const [popup]=await Promise.all([ctx.waitForEvent('page'),mobile?link.tap():link.click()])
     try{
      await popup.getByRole('heading',{name:'Isolated publication fixture',exact:true}).waitFor()
      assert.equal(popup.url(),dest)
      assert.equal(await popup.evaluate(()=>window.opener===null),true)
     }finally{await popup.close()}
     assert.equal(page.url(),path)
    }
    assert.equal(writes,0)
    await evidence?.finish(page)
    console.log('PASS promotion publication links remain scoped to supported public destinations',locale,mobile?'mobile':'desktop')
    continue
   }
   if(verifyPayload){
    const url=path+'?page=2'
    const task=page.getByRole('heading',{name:'QA known general promo',exact:true})
    for(const stage of reproducePayload?['task-body-missing','evidence-body-broken']:['task-body-missing','task-body-broken','evidence-body-missing','evidence-body-broken']){
     failure=stage
     await evidence?.start(page)
     await page.goto(url,{waitUntil:'domcontentloaded'})
     const assignment=stage.startsWith('task-')
     const warning=page.getByRole('alert').getByText(readErrors[locale][assignment?0:1],{exact:true})
     const retry=page.getByRole('link',{name:recoveryCopy[locale][2],exact:true})
     if(reproducePayload){
      await assert.rejects(warning.waitFor({timeout:2600}),{name:'TimeoutError'})
      assert.equal(await retry.count(),0)
      console.log('REPRO: malformed promotion task/evidence read has no same-page retry',stage)
      continue
     }
     await warning.waitFor()
     if(assignment){
      assert.equal(await task.count(),0)
      assert.equal(await page.locator('form input[name=assignment_id]').count(),0)
     }else{
      await task.waitFor()
      assert.equal(await page.locator('form input[name=assignment_id]').count(),3)
     }
     failure=''
     await (mobile?retry.tap():retry.click())
     await task.waitFor()
     await warning.waitFor({state:'detached'})
     assert.equal(page.url(),url)
     await evidence?.finish(page)
    }
    assert.equal(writes,0)
    if(!reproducePayload)console.log('PASS invalid Promotion data can be refreshed without losing page',locale,mobile?'mobile':'desktop')
    continue
   }
   if(verifyRestrictionReads){
    const summaryErrors={
     nl:'Het takenoverzicht kon niet worden geladen.',
     fr:'Impossible de charger les tâches.',
     en:'Could not load assignments.',
     de:'Aufgaben konnten nicht geladen werden.',
    }
    const task=page.getByRole('heading',{name:'QA known general promo',exact:true})
    const count=page.getByRole('region',{name:words[3],exact:true})
    for(const [url,stage] of [[path+'?page=2','restriction-stall'],[home,'restriction-stall'],[home,'summary-stall']]){
     const tasks=url!==home
     failure=stage
     await (tasks?evidence:homeEvidence)?.start(page)
     await page.goto(url,{waitUntil:'domcontentloaded'})
     for(let i=0;!pending.length&&i<120;i++)await new Promise(r=>setTimeout(r,25))
     assert.ok(pending.length)
     if(reproduceRestrictionReads){
      await assert.rejects((tasks?task:count).waitFor({timeout:1100}),{name:'TimeoutError'})
     }else{
      const localized=stage==='restriction-stall'?recoveryCopy[locale][1]:summaryErrors[locale]
      const warning=page.getByRole('alert').getByText(localized,{exact:true})
      await warning.waitFor()
      if(tasks){
       await task.waitFor()
       assert.equal(await page.locator('form input[name=assignment_id]').count(),0)
      }else{
       await count.waitFor()
       assert.equal(await count.getByText('2',{exact:true}).count(),stage==='restriction-stall'?1:0)
       assert.equal(await count.getByText('—',{exact:true}).count(),stage==='summary-stall'?3:0)
      }
      failure=''
      const retry=page.getByRole('link',{name:recoveryCopy[locale][2],exact:true})
      await (mobile?retry.tap():retry.click())
      await warning.waitFor({state:'detached'})
      if(tasks){
       await task.waitFor()
       assert.equal(await page.locator('form input[name=assignment_id]').count(),3)
      }else await count.getByText('2',{exact:true}).waitFor()
      assert.equal(page.url(),url)
     }
     assert.equal(writes,0)
     await Promise.all(pending.splice(0).map(stop=>stop()))
     await (tasks?evidence:homeEvidence)?.finish(page)
     console.log(reproduceRestrictionReads?'REPRO stalled read blocks promotion route':'PASS promotion keeps scope and recovers from held restriction or summary',stage,tasks?'tasks':'home',locale,mobile?'mobile':'desktop')
    }
    continue
   }
   if(verifyStalledReads){
    const url=path+'?page=2'
    for(const [stage,text] of [['assignments-stall',readErrors[locale][0]],['evidence-stall',readErrors[locale][1]]]){
     failure=stage
     await evidence?.start(page)
     await page.goto(url,{waitUntil:'domcontentloaded'})
     for(let i=0;!pending.length&&i<120;i++)await new Promise(r=>setTimeout(r,25))
     assert.ok(pending.length)
     const heading=page.getByRole('heading',{name:words[0],exact:true})
     const task=page.getByRole('heading',{name:'QA known general promo',exact:true})
     if(reproduceStalledReads){
      await assert.rejects(heading.waitFor({timeout:4200}),{name:'TimeoutError'})
     }else{
      await heading.waitFor({timeout:5000})
      const warning=page.getByRole('alert').getByText(text,{exact:true})
      await warning.waitFor()
      if(stage==='assignments-stall'){
       assert.equal(await task.count(),0)
       assert.equal(await page.locator('form input[name=assignment_id]').count(),0)
      }else{
       await task.waitFor()
       assert.equal(await page.locator('form input[name=assignment_id]').count(),3)
      }
      failure=''
      const retry=page.getByRole('link',{name:recoveryCopy[locale][2],exact:true})
      await (mobile?retry.tap():retry.click())
      await task.waitFor()
      await warning.waitFor({state:'detached'})
      assert.equal(page.url(),url)
     }
     assert.equal(writes,0)
     await Promise.all(pending.splice(0).map(stop=>stop()))
     await evidence?.finish(page)
     console.log(reproduceStalledReads?'REPRO stalled read blocks promotion tasks':'PASS promotion tasks keep same page and distinguish unavailable data',stage,locale,mobile?'mobile':'desktop')
    }
    continue
   }
   await homeEvidence?.start(page)
   await page.goto(home,{waitUntil:'domcontentloaded'})
   await page.getByText(words[2]+': 1',{exact:true}).waitFor()
   const count=page.getByRole('region',{name:words[3],exact:true})
   assert.equal(await count.getByText('2',{exact:true}).count(),1)
   await homeEvidence?.finish(page)
   await evidence?.start(page)
   await page.locator('a[href="/portals/promotion/tasks"]').last().click()
   await page.waitForURL(path)
   await page.getByRole('heading',{name:words[0],exact:true}).waitFor()
   for(const name of ['QA confirmed event promo','QA older event work','QA known general promo'])await page.getByRole('heading',{name,exact:true}).waitFor()
   assert.equal(await page.getByRole('heading',{name:'QA crew task',exact:true}).count(),0)
   assert.equal(await page.getByText(words[1],{exact:true}).count(),1)
   assert.equal(await page.locator('form input[name=assignment_id]').count(),3)
   assert.ok(summary>0&&lists>0)
   assert.equal(writes,0)
   const [photo,notVerified,retryLabel]=recoveryCopy[locale]
   const upload=page.getByLabel(photo,{exact:true})
   await upload.waitFor()
   assert.ok(await upload.getAttribute('aria-describedby'))
   assert.equal(await upload.evaluate(node=>node.validity.valueMissing),true)
   await evidence?.finish(page)
   restriction='unknown'
   await evidence?.start(page)
   await page.reload()
   await page.getByRole('alert').getByText(notVerified,{exact:true}).waitFor()
   const retry=page.getByRole('link',{name:retryLabel,exact:true})
   assert.equal(await page.locator('form input[name=assignment_id]').count(),0)
   assert.doesNotMatch(await page.getByRole('alert').innerText(),/PRIVATE/)
   await evidence?.finish(page)
   restriction='normal'
   await (mobile?retry.tap():retry.click())
   await upload.waitFor()
   assert.equal(page.url(),path)
   restriction='blocked'
   await evidence?.start(page)
   await page.reload()
   await page.getByRole('alert').waitFor()
   assert.equal(await retry.count(),0)
   assert.equal(await page.locator('form input[name=assignment_id]').count(),0)
   assert.equal(await page.getByRole('alert').getByText(notVerified,{exact:true}).count(),0)
   assert.equal(writes,0)
   await evidence?.finish(page)
   restriction='unknown'
   await homeEvidence?.start(page)
   await page.goto(home,{waitUntil:'domcontentloaded'})
   await page.getByText(notVerified,{exact:true}).waitFor()
   assert.equal(await retry.count(),1)
   restriction='normal'
   await homeEvidence?.finish(page)
   await homeEvidence?.start(page)
   await (mobile?retry.tap():retry.click())
   await page.getByRole('region',{name:words[3],exact:true}).waitFor()
   assert.equal(await page.getByText(notVerified,{exact:true}).count(),0)
   assert.equal(await retry.count(),0)
   await homeEvidence?.finish(page)
   for(const stage of ['assignments','evidence']){
    failure=stage
    const url=path+'?page=2'
    await evidence?.start(page)
    await page.goto(url,{waitUntil:'domcontentloaded'})
    await page.getByRole('alert').getByText(readErrors[locale][stage==='assignments'?0:1],{exact:true}).waitFor()
    assert.equal(await retry.count(),1)
    if(stage==='assignments')assert.equal(await page.locator('form input[name=assignment_id]').count(),0)
    await evidence?.finish(page)
    failure=''
    await evidence?.start(page)
    await (mobile?retry.tap():retry.click())
    await upload.waitFor()
    assert.equal(page.url(),url)
    assert.equal(await retry.count(),0)
    await evidence?.finish(page)
   }
   assert.equal(writes,0)
   console.log(JSON.stringify({locale,mobile,scopedList:true,knownGeneral:true,legacyClearlySeparate:true,countsExcludeCrew:true}))
  }finally{await ctx.close()}
 }
 evidence?.write()
 homeEvidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
