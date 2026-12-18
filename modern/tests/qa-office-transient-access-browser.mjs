import {officeDraftControls as draft} from './office-draft-controls.mjs'
// Run against the locally built Main candidate with VITE_SUPABASE_URL set to
// http://127.0.0.1:55321 and a synthetic publishable key. All DB requests are
// intercepted so no credentials, live Supabase, mutation, or provider is used.
import {chromium} from 'playwright'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
const origin='http://127.0.0.1:55320'
const database=process.env.UPT_UI_FIXTURE_DB_ORIGIN||'http://127.0.0.1:55321'
assert.ok(['http://127.0.0.1:55321','http://127.0.0.1:54321'].includes(database),'ISOLATED_UI_FIXTURE_DATABASE_ONLY')
if(database.endsWith(':54321'))assert.equal(process.env.BOT_SUPABASE_URL,database,'DISPOSABLE_CI_DATABASE_REQUIRED')
const id='41c1d478-d738-4648-8824-f9ccf21ca701',eventId='d4e22682-f91f-4d6e-85ea-677123ef9161', expires_at=Math.floor(Date.now()/1000)+3600
const actor={id,email:'head@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const profile={id,role:'staff',effective_role:'staff',approved:true,account_blocked:false,is_owner:false,full_name:'Fictieve beheerder',email:actor.email,verified_email:actor.email}
const encode=o=>Buffer.from(JSON.stringify(o)).toString('base64url')
const session={access_token:encode({alg:'HS256'})+'.'+encode({sub:id,exp:expires_at,role:'authenticated',aal:'aal1'})+'.fixture',token_type:'bearer',refresh_token:'fixture-refresh',expires_at,expires_in:3600,user:actor}
const root=process.env.QA_OFFICE_STATIC_ROOT||fileURLToPath(new URL('../dist',import.meta.url))
const server=createServer(async(req,res)=>{
 const {pathname}=new URL(req.url,origin)
 const file=pathname.startsWith('/assets/')||pathname.includes('.')?pathname:'/index.html'
 const types={js:'application/javascript',css:'text/css',html:'text/html',json:'application/json'}
 try{res.setHeader('content-type',types[file.split('.').at(-1)]||'application/octet-stream');res.end(await readFile(root+file))}
 catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(55320,'127.0.0.1',r))
let browser
try {
browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
const draftOnly=process.argv.includes('--draft-only')
const promotionOnly=process.argv.includes('--promotion-tasks-only')
const inventoryOnly=process.argv.includes('--inventory-only')
const paths=draftOnly||promotionOnly||inventoryOnly||process.argv.includes('--inbox-only')?[]:['rosters','counterparties','finance','modules/ai','modules/artists/new','modules/artists/'+eventId,'modules/artists/'+eventId+'/agreement','modules/invoices/'+eventId]
const titles={nl:'Administratie tijdelijk niet beschikbaar',fr:'Administration temporairement indisponible',en:'Administration temporarily unavailable',de:'Verwaltung vorübergehend nicht verfügbar'}
for(const [locale,title] of Object.entries(titles))for(const mobile of [false,true])for(const path of paths){
 const ctx=await browser.newContext({locale:locale==='en'?'en-GB':locale+'-BE',serviceWorkers:'block',...(mobile?{viewport:{width:390,height:844},hasTouch:true,isMobile:true}:{})})
 try{
  await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
  let reads=0,passed=0,failed=0,protectedReads=0
  await ctx.route('**/*',async r=>{
   const loc=new URL(r.request().url()), method=r.request().method()
   if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
   if(loc.origin!==database)return r.fulfill({status:404,body:'{}'})
   const key=loc.pathname.split('/').at(-1)
   if(/^\/rest\/v1\/(admin_roster_proposals|admin_counterparties|admin_artist_bookings|admin_financial_documents|admin_artist_agreement_versions|rpc\/upt_administration_finance_summary)$/.test(loc.pathname))protectedReads++
   let status=200
   let json=key==='upt_current_session_context'?[profile]:loc.pathname==='/auth/v1/user'?actor:[]
   if(key==='upt_my_portal_assignments'){
    reads++
    if(reads===1){ passed++; json=[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}] }
    else{failed++;status=400;json={code:'PGRST000',message:'fixture role read temporarily unavailable'}}
   }
   await r.fulfill({status,json,headers:{'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}})
  })
  const page=await ctx.newPage(),target=origin+'/portals/administration/'+path
  await page.goto(target,{waitUntil:'domcontentloaded'})
  await page.getByRole('heading',{name:title,exact:true}).waitFor({state:'visible',timeout:8500})
  assert.equal(page.url(),target)
  assert.ok(passed===1&&failed===1)
  assert.equal(protectedReads,0,'protected content must not load before the detail-page check')
  assert.equal(await page.locator('main[ data-no-translate ] [role="alert"] a').count(),1)
  console.log('PASS',locale,mobile?'mobile':'desktop',path,reads)
 }finally{await ctx.close()}
}
const inboxLabels={
 nl:['Alles als gelezen (alle pagina’s)','Alle meldingen verwijderen','Annuleren','Ongelezen'],
 fr:['Tout marquer comme lu (toutes les pages)','Supprimer toutes les notifications','Annuler','Non lues'],
 en:['Mark all as read (all pages)','Remove all notifications','Cancel','Unread'],
 de:['Alle als gelesen markieren (alle Seiten)','Alle Mitteilungen entfernen','Abbrechen','Ungelesen'],
}
for(const [locale,[readAll,removeAll,cancel,unreadLabel]] of draftOnly||promotionOnly||inventoryOnly?[]:Object.entries(inboxLabels))for(const mobile of [false,true]){
 const ctx=await browser.newContext({locale,serviceWorkers:'block',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
 try{
  await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
  await ctx.routeWebSocket('**/*',ws=>ws.close())
  let boxes=0,samples=0,writes=0,unread=true,validCount=false
  const requests=[]
  const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
  await ctx.route('**/*',async r=>{
   const loc=new URL(r.request().url()),method=r.request().method(),key=loc.pathname.split('/').at(-1)
   if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
   if(method==='POST'&&(loc.pathname.startsWith('/api/')||key==='upt_manage_own_notification_inbox'))writes++
   if(loc.origin!==database)return r.fulfill({status:404,body:'{}'})
   if(method==='OPTIONS')return r.fulfill({status:204,headers})
   requests.push([method,key,loc.searchParams.get('select')])
   const officeInbox=key==='crew_notifications'&&loc.searchParams.get('kind')==='neq.error_report'
   if(key==='upt_notification_badge_count')return r.fulfill({status:validCount?200:503,json:validCount?Number(unread):{code:'PGRST000',message:'fixture badge temporarily unavailable'},headers})
   let json=key==='upt_current_session_context'?[profile]:loc.pathname==='/auth/v1/user'?actor:key==='upt_can_manage_administration'?true:
    key==='upt_my_portal_assignments'?[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]:[]
   if(officeInbox){
    assert.equal(loc.searchParams.get('user_id'),'eq.'+id)
    assert.equal(loc.searchParams.get('kind'),'neq.error_report')
    const row={id:eventId,title:'Fixture notification',body:null,kind:'briefing',link:null,created_at:'2026-01-01T10:00:00Z',read_at:unread?null:'2026-01-01T10:00:00Z'}
    if(loc.searchParams.get('select')==='read_at'){samples++;json=[{read_at:row.read_at}]}
    else{boxes++;json=Number(loc.searchParams.get('offset'))>0?[]:[row]}
   }
   if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
   return r.fulfill({status:200,json,headers})
  })
  const page=await ctx.newPage(),path=origin+'/portals/administration/modules/notifications'
  page.setDefaultTimeout(7500)
  const read=page.getByRole('button',{name:readAll,exact:true})
  const remove=page.getByRole('button',{name:removeAll,exact:true})
  const tap=target=>mobile?target.tap():target.click()
  await page.goto(path)
  await remove.waitFor().catch(async error=>{console.error({boxes,samples,requests,url:page.url(),body:(await page.locator('body').innerText()).slice(0,2000)});throw error})
  await page.getByRole('link',{name:unreadLabel,exact:true}).waitFor()
  assert.equal(await read.isVisible(),true,'an unavailable count must not hide an action for a visible unread item')
  await page.goto(path+'?page=9&scope=administration')
  await remove.waitFor()
  assert.equal(await read.isVisible(),true,'an out-of-range page must not hide actions for existing unread items')
  assert.equal(await page.getByText('Fixture notification',{exact:true}).count(),0)
  await tap(remove)
  await tap(page.getByRole('button',{name:cancel,exact:true}))
  await remove.waitFor()
  assert.equal(writes,0,'cancel may not start an inbox write')
  unread=false
  validCount=true
  await page.goto(path+'?page=9&scope=administration')
  await remove.waitFor()
  await page.getByRole('link',{name:unreadLabel+' (0)',exact:true}).waitFor()
  assert.equal(await read.count(),0,'confirmed zero unread must hide the mark-all control')
  assert.equal(page.url(),path+'?page=9&scope=administration')
  assert.ok(samples>=2&&boxes>=3)
  console.log('PASS Office inbox recovery',locale,mobile?'mobile':'desktop')
 }finally{await ctx.close()}
}

const clockLabels={
 nl:[/tijdzone van je toestel/,'Eerste keer','Tweede keer'],
 fr:[/fuseau horaire/,'Première fois','Deuxième fois'],
 en:[/device’s time zone/,'First occurrence','Second occurrence'],
 de:[/Zeitzone deines Geräts/,'Erstes Vorkommen','Zweites Vorkommen'],
}
for(const [locale,[gapMessage,firstLabel,secondLabel]] of promotionOnly||inventoryOnly?[]:Object.entries(clockLabels))for(const mobile of [false,true]){
 const ctx=await browser.newContext({locale,timezoneId:'Europe/Brussels',serviceWorkers:'block',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
 try{
  await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
  await ctx.routeWebSocket('**/*',ws=>ws.close())
  const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
  const oldDraft={id:eventId,name:'Existing synthetic draft',status:'draft',start_at:'2034-10-29T01:30:00Z',end_at:'2034-10-29T02:30:00Z',venue:'Existing hall',created_by:id}
  let actionPosts=0
  const geocodes=[]
  await ctx.route('**/*',async r=>{
   const url=new URL(r.request().url()),method=r.request().method(),key=url.pathname.split('/').at(-1)
   if(url.origin===origin&&!url.pathname.startsWith('/api'))return r.continue()
   if(url.origin===origin&&url.pathname==='/api/geocode/autocomplete'){
    geocodes.push([url.searchParams.get('q'),url.searchParams.get('lang')])
    return r.fulfill({status:200,json:{results:[{id:'office-fixture',name:'Synthetic lookup hall',addressLine1:'Synthetic road',formatted:'Synthetic road, 1000',latitude:50.8,longitude:4.3}]}})
   }
   if(url.origin===origin&&url.pathname==='/api/migration/actions'&&method==='POST')actionPosts++
   if(url.origin!==database)return r.fulfill({status:404,json:{}})
   if(method==='OPTIONS')return r.fulfill({status:204,headers})
   let json=key==='upt_current_session_context'?[profile]:url.pathname==='/auth/v1/user'?actor:key==='upt_can_manage_administration'?true:
    key==='upt_my_portal_assignments'?[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]:key==='events'?[oldDraft]:[]
   if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
   return r.fulfill({status:200,json,headers})
  })
  const page=await ctx.newPage(),path=origin+'/portals/administration/modules/events'
  await page.goto(path)
  await page.getByText(oldDraft.name,{exact:true}).waitFor()
  const disclosure=page.locator(draft.summary)
  await (mobile?disclosure.tap():disclosure.click())
  assert.equal(await page.locator('input[name="venue"]').count(),2,'reproduce ambiguous document-wide selector')
  assert.equal(await page.locator(draft.form).count(),1)
  for(const [selector,value] of [[draft.name,'New synthetic draft'],[draft.venue,'New hall'],[draft.starts,'2034-01-03T19:00'],[draft.ends,'2034-01-03T21:00']]){
   const field=page.locator(selector)
   assert.equal(await field.count(),1)
   assert.ok(await field.isEnabled())
   await field.fill(value)
   assert.equal(await field.inputValue(),value)
  }
  const start=page.locator(draft.starts)
  await start.fill('2034-03-26T02:30')
  assert.equal(await start.inputValue(),'2034-03-26T02:30')
  assert.equal(await start.getAttribute('aria-invalid'),'true')
  assert.match(await page.locator(draft.form).getByRole('alert').innerText(),gapMessage)
  assert.equal(await page.locator(draft.form+' input[name="start_at"]').inputValue(),'')
  const save=page.locator(draft.save)
  await (mobile?save.tap():save.click())
  assert.equal(await page.locator(draft.form).evaluate(form=>form.checkValidity()),false)
  assert.equal(actionPosts,0)
  await start.fill('2034-10-29T02:30')
  assert.equal(await start.getAttribute('aria-invalid'),null)
  assert.equal(await page.locator(draft.form).getByRole('alert').count(),0)
  const occurrence=page.locator(draft.form).getByRole('combobox').filter({has:page.getByRole('option',{name:secondLabel,exact:true})})
  const hiddenStart=page.locator(draft.form+' input[name="start_at"]')
  await occurrence.waitFor()
  assert.equal(await hiddenStart.inputValue(),'')
  assert.equal(await page.locator(draft.form).evaluate(form=>form.checkValidity()),false)
  await occurrence.selectOption({label:secondLabel})
  assert.equal(await hiddenStart.inputValue(),'2034-10-29T01:30:00.000Z')
  assert.equal(await page.locator(draft.form).evaluate(form=>form.checkValidity()),true)
  await occurrence.selectOption({label:firstLabel})
  assert.equal(await hiddenStart.inputValue(),'2034-10-29T00:30:00.000Z')
  await start.fill('2034-01-03T19:00')
  await occurrence.waitFor({state:'detached'})
  const input=await page.locator(draft.form).evaluate(node=>Object.fromEntries(new FormData(node)))
  for(const [key,value] of Object.entries({name:'New synthetic draft',venue:'New hall',start_at:'2034-01-03T18:00:00.000Z',end_at:'2034-01-03T20:00:00.000Z'}))assert.equal(input[key],value)
  assert.ok(!input.event_id,'create must not update the existing fixture')
  assert.equal(await page.locator('input[name="venue"]').last().inputValue(),oldDraft.venue)
  assert.equal(await page.locator('input[name="start_at"]').last().inputValue(),oldDraft.start_at)
  assert.ok(await page.locator(draft.save).isEnabled())
  assert.equal(actionPosts+geocodes.length,0)
  const venue=page.locator(draft.venue)
  await page.locator(draft.form).getByRole('checkbox').check()
  await venue.focus()
  await venue.evaluate(input=>{input.blur();input.focus()})
  await venue.fill('Synthetic office venue')
  const suggestion=page.locator(draft.form).getByRole('option',{name:/Synthetic road, 1000/})
  await suggestion.waitFor()
  await (mobile?suggestion.tap():suggestion.click())
  assert.equal(await venue.inputValue(),'Synthetic lookup hall')
  assert.equal(await page.locator('input[name="venue"]').last().inputValue(),oldDraft.venue)
  assert.deepEqual(geocodes,[['Synthetic office venue',locale]])
  assert.equal(actionPosts,0)
  assert.equal(page.url(),path)
  console.log('PASS isolated signed draft controls with venue lookup, existing editable draft and both clock transitions',locale,mobile?'mobile':'desktop')
 }finally{await ctx.close()}
}

const promoWords={
 nl:['Evenementnaam niet beschikbaar','Zoek promotietaken','Type taak','Zoeken','Wissen','Bewijzen, strikes en blokkeringen','Terug naar Marketing'],
 fr:['Nom de l’événement indisponible','Rechercher des tâches','Type de tâche','Rechercher','Effacer','Preuves et restrictions','Retour au marketing'],
 en:['Event name unavailable','Search promotion tasks','Task type','Search','Clear','Evidence, strikes and restrictions','Back to Marketing'],
 de:['Eventname nicht verfügbar','Promotionsaufgaben suchen','Aufgabentyp','Suchen','Löschen','Nachweise und Sperren','Zurück zum Marketing'],
}
for(const [locale,[unavailable,search,kind,find,clear,review,back]] of draftOnly||inventoryOnly?[]:Object.entries(promoWords))for(const mobile of [false,true]){
 const ctx=await browser.newContext({locale,serviceWorkers:'block',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
 try{
  await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
  await ctx.routeWebSocket('**/*',ws=>ws.close())
  const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
  const hidden='f2a92356-1930-4b2d-9433-93269e0b370d'
  const tasks=[
   {id:'eaa71172-c3b9-4247-a42b-4be634097287',title:'Fixture launch',event_id:eventId,workplace_id:null,description:null,updated_at:'2034-01-03T14:00:00Z',created_at:'2034-01-03T14:00:00Z',promotion_only:true},
   {id:'46c19c2c-d978-4ed8-bd60-50aa848ca60b',title:'Fixture hidden event',event_id:hidden,workplace_id:null,description:null,updated_at:'2034-01-03T13:00:00Z',created_at:'2034-01-03T13:00:00Z',promotion_only:true},
  ]
  let boundedReads=0,writes=0,filterQueries=0
  await ctx.route('**/*',async r=>{
   const url=new URL(r.request().url()),method=r.request().method(),key=url.pathname.split('/').at(-1)
   if(url.origin===origin&&!url.pathname.startsWith('/api'))return r.continue()
   if(url.origin!==database){if(method==='POST')writes++;return r.fulfill({status:404,json:{}})}
   if(method==='OPTIONS')return r.fulfill({status:204,headers})
   let json=key==='upt_current_session_context'?[profile]:url.pathname==='/auth/v1/user'?actor:key==='upt_can_manage_administration'?true:
    key==='upt_my_portal_assignments'?[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]:[]
   if(key==='tasks'){
    const filtered=url.searchParams.get('title')?.includes('Fixture launch')
    if(filtered&&url.searchParams.get('event_id')==='not.is.null')filterQueries++
    json=filtered?tasks.slice(0,1):tasks
   }
   if(key==='events'&&url.searchParams.get('select')==='id,name'){
    const ids=url.searchParams.get('id')
    assert.ok(ids==='in.('+eventId+','+hidden+')'||ids==='in.('+eventId+')','only request event references from the visible task page')
    boundedReads++
    // Simulate signed authorization for only one name (not service-role visibility).
    json=[{id:eventId,name:'Fixture evening'}]
   }
   if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
   return r.fulfill({status:200,json,headers})
  })
  const page=await ctx.newPage(),path=origin+'/portals/administration/promotion-tasks'
  const tap=target=>mobile?target.tap():target.click()
  await page.goto(path)
  await page.getByText('Fixture evening',{exact:false}).waitFor()
  await page.getByText(unavailable,{exact:false}).waitFor()
  assert.equal(await page.getByRole('main').count(),1)
  const region=page.locator('section[aria-labelledby="promotion-tasks-title"]')
  const visibleText=await region.innerText()
  assert.ok(!visibleText.includes(hidden)&&!visibleText.includes(eventId))
  await page.getByRole('textbox',{name:search,exact:true}).fill('Fixture launch')
  await page.getByRole('combobox',{name:kind,exact:true}).selectOption('event')
  await tap(page.getByRole('button',{name:find,exact:true}))
  await page.waitForURL(u=>u.pathname==='/portals/administration/promotion-tasks'&&u.searchParams.get('q')==='Fixture launch'&&u.searchParams.get('scope')==='event')
  await page.getByRole('link',{name:clear,exact:true}).waitFor()
  await page.getByText('Fixture evening',{exact:false}).waitFor()
  assert.equal(await page.getByText('Fixture hidden event',{exact:true}).count(),0)
  assert.ok(filterQueries>0)
  await tap(page.getByRole('link',{name:clear,exact:true}))
  await page.waitForURL(path)
  await page.getByText(unavailable,{exact:false}).waitFor()
  await tap(page.getByRole('link',{name:review,exact:true}))
  await page.waitForURL(origin+'/portals/administration/promotion-discipline')
  await page.goto(path)
  await tap(page.getByRole('link',{name:back,exact:false}))
  await page.waitForURL(origin+'/portals/administration/modules/marketing')
  assert.ok(boundedReads>=3)
  assert.equal(writes,0)
  console.log('PASS Office promotion task context, filters and in-portal links',locale,mobile?'mobile':'desktop')
 }finally{await ctx.close()}
}

const inventoryWords={
 nl:['Alle evenementen','Volgende','Vorige','Dit evenement is niet beschikbaar.','Afwijkingstotalen zijn tijdelijk niet beschikbaar.'],
 fr:['Tous les événements','Suivante','Précédente','Cet événement n’est pas disponible.','Les totaux des écarts sont temporairement indisponibles.'],
 en:['All events','Next','Previous','This event is unavailable.','Discrepancy totals are temporarily unavailable.'],
 de:['Alle Veranstaltungen','Weiter','Zurück','Diese Veranstaltung ist nicht verfügbar.','Abweichungssummen sind vorübergehend nicht verfügbar.'],
}
for(const [locale,[all,next,previous,unavailable,missingTotals]] of draftOnly||promotionOnly?[]:Object.entries(inventoryWords))for(const mobile of [false,true]){
 const ctx=await browser.newContext({locale,serviceWorkers:'block',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
 try{
  await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
  await ctx.routeWebSocket('**/*',ws=>ws.close())
  const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
  const older='2d6d4f8e-ebd8-458a-be8d-4c0aeada4b60',denied='6b185edd-102a-4999-8c48-6d395bb2ac42'
  const visible={id:eventId,name:'Fixture active event'},old={id:older,name:'Fixture older event'}
  const reads=[]
  let writes=0,summaryFails=false
  await ctx.route('**/*',async r=>{
   const url=new URL(r.request().url()),method=r.request().method(),key=url.pathname.split('/').at(-1)
   if(url.origin===origin&&!url.pathname.startsWith('/api'))return r.continue()
   if(url.origin!==database){if(method==='POST')writes++;return r.fulfill({status:404,json:{}})}
   if(method==='OPTIONS')return r.fulfill({status:204,headers})
   let json=key==='upt_current_session_context'?[profile]:url.pathname==='/auth/v1/user'?actor:key==='upt_can_manage_administration'?true:
    key==='upt_my_portal_assignments'?[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]:[]
   if(key==='events'){
    const exact=url.searchParams.get('id')
    json=exact==='eq.'+denied?[]:exact==='eq.'+older||exact==='in.('+older+')'?[old]:[visible]
    if((r.request().headers().prefer||'').includes('count=exact'))
     return r.fulfill({status:200,json,headers:{...headers,'content-range':json.length?'0-0/1':'*/0','access-control-expose-headers':'Content-Range'}})
   }
   if(key==='upt_administration_inventory_discrepancy_summary'){
    const scope=url.searchParams.get('p_event')
    assert.ok(scope!==denied)
    reads.push(['summary',scope])
    if(summaryFails)return r.fulfill({status:503,json:{code:'PGRST000'},headers})
    const group={event_id:scope??eventId,event_name:scope===older?old.name:visible.name,items:'101',missing:'3',damaged:'1'}
    json={total_items:'101',groups:[group]}
   }
   if(key==='inventory_items'){
    const scope=url.searchParams.get('event_id')
    const offset=url.searchParams.get('offset')??'0'
    assert.ok(scope!=='eq.'+denied)
    reads.push(['detail',scope,offset])
    json=[{id:'75ec6f4f-2ba1-475c-8a12-3d1667f54e15',name:'Fixture items page '+offset,missing_quantity:3,damaged_quantity:1,event_id:scope==='eq.'+older?older:eventId}]
   }
   if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
   return r.fulfill({status:200,json,headers})
  })
  const page=await ctx.newPage(),path=origin+'/portals/administration/modules/inventory'
  const tap=target=>mobile?target.tap():target.click()
  await page.goto(path)
  await page.getByText('Fixture items page 0',{exact:false}).first().waitFor()
  await tap(page.getByRole('link',{name:visible.name,exact:true}))
  await page.waitForURL(path+'?event='+eventId)
  await page.getByRole('link',{name:visible.name,exact:true}).and(page.locator('[aria-current=page]')).waitFor()
  await tap(page.getByRole('link',{name:next,exact:true}))
  await page.waitForURL(path+'?page=2&event='+eventId)
  await page.getByText('Fixture items page 100',{exact:false}).first().waitFor()
  await tap(page.getByRole('link',{name:previous,exact:true}))
  await page.waitForURL(path+'?page=1&event='+eventId)
  await page.goto(path+'?event='+older.toUpperCase())
  const olderLink=page.getByRole('link',{name:old.name,exact:true})
  await olderLink.waitFor()
  assert.equal(await olderLink.getAttribute('aria-current'),'page')
  assert.ok(reads.some(([type,scope])=>type==='summary'&&scope===older))
  summaryFails=true
  await page.goto(path+'?event='+eventId)
  await page.getByText(missingTotals,{exact:false}).waitFor()
  await page.getByText('Fixture items page 0',{exact:false}).first().waitFor()
  const prior=reads.length
  await page.goto(path+'?event='+denied)
  await page.getByText(unavailable,{exact:false}).waitFor()
  assert.equal(reads.length,prior)
  assert.equal(await page.getByRole('link',{name:all,exact:true}).getAttribute('aria-current'),null)
  assert.equal(await page.getByText('Fixture items page 0',{exact:false}).count(),0)
  summaryFails=false
  await tap(page.getByRole('link',{name:all,exact:true}))
  await page.waitForURL(path)
  await page.getByText('Fixture items page 0',{exact:false}).first().waitFor()
  assert.equal(writes,0)
  console.log('PASS Office inventory signed filters, pages and unavailable event isolation',locale,mobile?'mobile':'desktop')
 }finally{await ctx.close()}
}
}finally{await browser?.close();server.close()}
