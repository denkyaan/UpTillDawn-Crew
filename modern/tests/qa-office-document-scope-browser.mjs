import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright'
import {builtBrowserChunkEvidence} from '../tooling/chromium-source-evidence.mjs'

const chosenLocale=process.env.UPT_DOCUMENT_SCOPE_BROWSER_LOCALE
const shardLocales=['nl','en','fr','de']
const port=chosenLocale?Number(process.env.UPT_DOCUMENT_SCOPE_BROWSER_PORT):55415
if(chosenLocale&&(!shardLocales.includes(chosenLocale)||port!==55620+shardLocales.indexOf(chosenLocale)))
 throw Error('DOCUMENT_SCOPE_SHARD_INVALID')
const origin='http://127.0.0.1:'+port, database='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,database,'DISPOSABLE_CI_DATABASE_REQUIRED')
const root=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)
const evidence=process.env.UPT_LOCAL_ROUTE_SOURCE_MAP==='1'?builtBrowserChunkEvidence({
 root:resolve(import.meta.dirname,'../..'),dist:root,origin,resetOnNavigation:true,fixture:'office-documents-admin-inventory-routed',
 tracked:['app/(app)/portals/administration/modules/[slug]/page.tsx'],
}):null

const actorId='8bf9ce34-a2c7-4a1f-bfff-76b309e31be4', eventId='77aa86bc-306a-4f69-be21-2fcff741642d'
const actor={id:actorId,email:'office@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const profile={id:actorId,role:'staff',effective_role:'staff',approved:true,account_blocked:false,is_owner:false,full_name:'Fictieve medewerker',email:actor.email,verified_email:actor.email}
const encode=o=>Buffer.from(JSON.stringify(o)).toString('base64url')
const expires_at=Math.floor(Date.now()/1000)+3600
const session={access_token:encode({alg:'HS256'})+'.'+encode({sub:actorId,exp:expires_at,role:'authenticated',aal:'aal1'})+'.fixture',token_type:'bearer',refresh_token:'fixture-refresh',expires_at,expires_in:3600,user:actor}
const server=createServer(async(req,res)=>{
 const {pathname}=new URL(req.url,origin)
 const asset=pathname.startsWith('/assets/')||pathname.includes('.')?pathname:'/index.html'
 const types={js:'application/javascript; charset=utf-8',css:'text/css; charset=utf-8',html:'text/html; charset=utf-8',json:'application/json'}
 try{res.setHeader('content-type',types[asset.split('.').at(-1)]||'application/octet-stream');res.end(await readFile(join(root,asset)))}
 catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(port,'127.0.0.1',r))
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 const copies={
  nl:['Eventdocumenten en bijlagen','Het gekozen evenement is niet beschikbaar. Kies een ander evenement of probeer het opnieuw.'],
  fr:['Documents d’événement et pièces jointes','L’événement sélectionné est indisponible. Choisissez un autre événement ou réessayez.'],
  en:['Event documents and attachments','The selected event is unavailable. Choose another event or try again.'],
  de:['Veranstaltungsdokumente und Anhänge','Die ausgewählte Veranstaltung ist nicht verfügbar. Wähle eine andere Veranstaltung oder versuche es erneut.'],
 }
 const retryCopy={nl:'Opnieuw proberen',fr:'Réessayer',en:'Try again',de:'Erneut versuchen'}
 const filterCopy={
  nl:['Alle evenementen','Volgende','Vorige'],fr:['Tous les événements','Suivante','Précédente'],
  en:['All events','Next','Previous'],de:['Alle Veranstaltungen','Weiter','Zurück'],
 }
 const listedId='2398592a-cb8d-4c43-b2b7-bb070754d5cf', forbiddenId='39b5abdd-744e-44cf-afb5-027a14cabf7e'
 const catalogueOnly=process.env.UPT_DOCUMENT_EVENT_CATALOGUE_ONLY==='1'
 const deadlineOnly=process.env.UPT_DOCUMENT_DEADLINE_ONLY==='1'
 const completeEvents=Array.from({length:501},(_,n)=>n===500?{id:eventId,name:'Fictief ouder'}:{id:n===0?listedId:'fixture-event-'+n,name:'Fixture event '+n})
 const eventError={nl:'Evenementen konden niet worden geladen.',en:'Unable to load events.',fr:'Impossible de charger les événements.',de:'Veranstaltungen konnten nicht geladen werden.'}
 const path=origin+'/portals/administration/modules/documents'
 for(const [locale,[title,unavailable]] of Object.entries(copies).filter(([lang])=>!chosenLocale||lang===chosenLocale))for(const mobile of [false,true]){
  const ctx=await browser.newContext({locale,serviceWorkers:'block',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
  try{
   await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
   await ctx.routeWebSocket('**/*',ws=>ws.close())
   const exactReads=[],docReads=[],workplaceReads=[],inventoryReads=[]
   let writes=0, failure='', adminMode=false, catalogue=false,brokenTail=false,hanging=''
   await ctx.route('**/*',async r=>{
    const loc=new URL(r.request().url()), method=r.request().method(), key=loc.pathname.split('/').at(-1)
    if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
    if(loc.origin===origin&&loc.pathname==='/api/migration/view-data'&&method==='POST'){
     assert.equal(r.request().postDataJSON().id,'external-services')
     return r.fulfill({status:200,json:{value:[]}})
    }
    if(!['GET','HEAD','OPTIONS'].includes(method)&&(loc.pathname.startsWith('/api/')||(loc.pathname.startsWith('/rest/v1/')&&!loc.pathname.includes('/rpc/'))))writes++
    if(loc.origin!==database)return r.fulfill({status:404,json:{}})
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
    if(method==='OPTIONS')return r.fulfill({status:204,headers})
    const exact=key==='events'?loc.searchParams.get('id'):null
    if(exact)exactReads.push(exact)
    if(key==='workplaces')workplaceReads.push(loc.searchParams.get('event_id'))
    if(key==='event_documents')docReads.push(loc.searchParams.get('event_id'))
    if(key==='inventory_items')inventoryReads.push(loc.searchParams.get('event_id'))
    if(hanging&&(hanging==='finance'&&key==='admin_financial_documents'||hanging==='workplaces'&&key==='workplaces'||
      hanging==='catalogue'&&key==='events'&&!exact||hanging==='exact'&&key==='events'&&exact))return
    if((key==='events'&&(failure==='events'&&exact===null||failure==='exact'&&Boolean(exact)))||
       (key==='workplaces'&&failure==='workplaces')||(key==='admin_financial_documents'&&failure==='finance'))
      return r.fulfill({status:503,json:{code:'PGRST000',message:'PRIVATE diagnostic'},headers:{...headers,'retry-after':'0','access-control-expose-headers':'Retry-After'}})
    if(key==='events'&&exact===null&&loc.searchParams.get('select')==='id,name'&&loc.searchParams.get('order')?.startsWith('start_at')){
     const offset=Number(loc.searchParams.get('offset')||0),limit=Number(loc.searchParams.get('limit')||100)
     const list=catalogue?completeEvents:[{id:listedId,name:'Fictief recent'}]
     const rows=list.slice(offset,offset+limit)
     if(brokenTail&&offset>0)return r.fulfill({status:503,json:{code:'PGRST000',message:'PRIVATE diagnostic'},
      headers:{...headers,'retry-after':'0','access-control-expose-headers':'Retry-After'}})
     return r.fulfill({json:rows,headers:{...headers,'access-control-expose-headers':'Content-Range',
      'content-range':(rows.length?`${offset}-${offset+rows.length-1}`:'*')+'/'+list.length}})
    }
    const offset=Number(loc.searchParams.get('offset')||0),limit=Number(loc.searchParams.get('limit')||101)
    const inventoryRows=key==='inventory_items'?Array.from({length:101},(_,i)=>({id:actorId.slice(0,-4)+String(i).padStart(4,'0'),name:'Material fixture '+i,event_id:listedId,missing_quantity:0,damaged_quantity:0})).slice(offset,offset+limit):[]
    let json=key==='upt_current_session_context'?[adminMode?{...profile,role:'admin',effective_role:'admin'}:profile]:loc.pathname==='/auth/v1/user'?actor:
     key==='upt_is_admin'?adminMode:key==='upt_can_manage_administration'?true:
     key==='upt_my_portal_assignments'?[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]:
     key==='upt_chat_unread_total'||key==='upt_notification_badge_count'?0:
     key==='inventory_items'?inventoryRows:key==='events'?(exact===null?[{id:listedId,name:'Fictief recent'}]:exact==='eq.'+eventId?[{id:eventId,name:'Fictief ouder'}]:[]):[]
    if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
    return r.fulfill({status:200,json,headers})
   })
   const page=await ctx.newPage()
   page.setDefaultTimeout(7500)
   const select=page.locator('select[name="event"]')
   const panel=page.getByRole('heading',{name:title,exact:true})
   const runCatalogue=async()=>{
    catalogue=true
    const routes=['/portals/administration/modules/documents','/admin/management/documents','/portals/administration/modules/inventory','/admin/management/inventory']
    for(const target of routes){
     adminMode=target.startsWith('/admin/')
     const isInventory=target.endsWith('/inventory')
     const base=origin+target
     const scoped=base+'?event='+eventId
     const choice=isInventory?page.locator('form[data-inventory-event-picker] select[name="event"]'):select
     await page.goto(base,{waitUntil:'domcontentloaded'})
     await choice.waitFor({timeout:12000})
     assert.equal(await choice.locator(`option[value="${eventId}"]`).count(),1,'older events must be directly selectable')
     await choice.selectOption(eventId)
     const form=isInventory?page.locator('form[data-inventory-event-picker]'):page.locator('form').filter({has:choice})
     await (mobile?form.getByRole('button').tap():form.getByRole('button').click())
     await page.waitForURL(scoped)
     if(isInventory)await page.getByRole('link',{name:'Fictief ouder',exact:true}).and(page.locator('[aria-current="page"]')).waitFor()
     else await panel.waitFor()
     brokenTail=true
     await page.reload({waitUntil:'domcontentloaded'})
     const retryLink=(isInventory?page.getByRole('alert').filter({hasText:eventError[locale]}).locator('..'):page)
      .getByRole('link',{name:retryCopy[locale],exact:true})
     await retryLink.waitFor()
     assert.equal(await page.getByText('PRIVATE diagnostic').count(),0)
     if(isInventory){
      await page.getByRole('alert').filter({hasText:eventError[locale]}).waitFor()
      assert.equal(await choice.count(),0)
      await page.getByRole('link',{name:'Fictief ouder',exact:true}).and(page.locator('[aria-current="page"]')).waitFor()
     }else{
      await panel.waitFor()
      assert.equal(await choice.inputValue(),eventId)
      assert.equal(await choice.locator('option:not([value=""])').count(),1)
     }
     brokenTail=false
     await (mobile?retryLink.tap():retryLink.click())
     await choice.waitFor()
     assert.equal(await choice.locator(`option[value="${eventId}"]`).count(),1)
     assert.equal(page.url(),scoped)
     assert.equal(writes,0)
     console.log('PASS older catalogue and scoped fallback',target,locale,mobile?'mobile':'desktop')
    }
    catalogue=false;adminMode=false
    exactReads.length=0;docReads.length=0;workplaceReads.length=0;inventoryReads.length=0
   }
   const runDeadlines=async()=>{
    await page.clock.install()
    for(const admin of [false,true])for(const stage of ['finance','catalogue','exact','workplaces']){
     adminMode=admin
     hanging=stage
     const target=(admin?origin+'/admin/management/documents':path)+'?event='+eventId
     const docStart=docReads.length
     const paperworkExpected=stage==='finance'||stage==='catalogue'
     const paperwork=paperworkExpected?page.waitForRequest(request=>{
      const loc=new URL(request.url())
      return request.method()==='GET'&&loc.origin===database&&loc.pathname.endsWith('/event_documents')&&loc.searchParams.get('event_id')==='eq.'+eventId
     }).catch(()=>null):null
     const prerequisite=page.waitForResponse(response=>response.request().method()==='GET'&&new URL(response.url()).pathname.endsWith(stage==='finance'?'/workplaces':'/admin_financial_documents')).catch(()=>null)
     const paused=page.waitForRequest(request=>{
      if(request.method()!=='GET')return false
      const loc=new URL(request.url()),key=loc.pathname.split('/').at(-1)
      if(loc.origin!==database)return false
      const id=loc.searchParams.get('id')
      return stage==='finance'?key==='admin_financial_documents':stage==='workplaces'?key==='workplaces':
       key==='events'&&(stage==='catalogue'?!id:id==='eq.'+eventId)
     })
     await evidence?.start(page)
     await page.goto(target,{waitUntil:'domcontentloaded'})
     await paused
     assert.ok(await prerequisite,'other authorized section finished before advancing the clock')
     await page.clock.fastForward(stage==='catalogue'?7000:5500)
     await panel.waitFor()
     const retry=page.getByRole('link',{name:retryCopy[locale],exact:true})
     await retry.waitFor()
     assert.equal(await retry.count(),1)
     assert.equal(await page.getByText(unavailable,{exact:true}).count(),0,'unconfirmed is not inaccessible')
     assert.equal(page.url(),target)
     if(paperwork)assert.ok(await paperwork,'the selected documents were read after optional data stalled')
     assert.deepEqual(docReads.slice(docStart),paperworkExpected?['eq.'+eventId]:[])
     assert.equal(await select.inputValue(),stage==='exact'?'':eventId)
     hanging=''
     await (mobile?retry.tap():retry.click())
     await retry.waitFor({state:'detached'})
     await page.locator('select[name="event"] option:checked').filter({hasText:'Fictief ouder'}).waitFor({state:'attached'})
     assert.equal(await select.inputValue(),eventId)
     assert.equal(page.url(),target)
     assert.equal(writes,0)
     await evidence?.finish(page)
     console.log('PASS stalled document read and same-page retry',stage,admin?'admin':'administration',locale,mobile?'mobile':'desktop')
    }
    adminMode=false
   }
   if(deadlineOnly){await runDeadlines();continue}
   await evidence?.start(page)
   await runCatalogue()
   await evidence?.finish(page)
   if(catalogueOnly)continue
   const opened=path+'?event='+eventId.toUpperCase()
   await evidence?.start(page)
   await page.goto(opened,{waitUntil:'domcontentloaded'})
   await panel.waitFor()
   await page.getByText('Fictief ouder',{exact:true}).waitFor({state:'attached'})
   assert.equal(await select.inputValue(),eventId)
   assert.equal(page.url(),opened)
   assert.deepEqual(exactReads,['eq.'+eventId])
   assert.deepEqual(workplaceReads,['eq.'+eventId])
   assert.deepEqual(docReads,['eq.'+eventId])
   assert.equal(await page.getByText(unavailable,{exact:true}).count(),0)
   const missing=path+'?event='+forbiddenId
   await evidence?.finish(page)
   await evidence?.start(page)
   await page.goto(missing,{waitUntil:'domcontentloaded'})
   await page.getByRole('alert').getByText(unavailable,{exact:true}).waitFor()
   assert.equal(await select.inputValue(),'')
   assert.equal(page.url(),missing)
   assert.deepEqual(exactReads,['eq.'+eventId,'eq.'+forbiddenId])
   assert.deepEqual(workplaceReads,['eq.'+eventId])
   assert.deepEqual(docReads,['eq.'+eventId])
   await evidence?.finish(page)
   await evidence?.start(page)
   await page.goto(path+'?event=invalid',{waitUntil:'domcontentloaded'})
   await page.getByRole('alert').getByText(unavailable,{exact:true}).waitFor()
   assert.deepEqual(exactReads,['eq.'+eventId,'eq.'+forbiddenId])
   assert.deepEqual(workplaceReads,['eq.'+eventId])
   assert.deepEqual(docReads,['eq.'+eventId])
   const retry=page.getByRole('link',{name:retryCopy[locale],exact:true})
   assert.equal(await retry.count(),0,'invalid event is not a temporary outage')
   for(const stage of ['events','exact','workplaces','finance']){
    failure=stage
    const url=stage==='events'?path:opened
    const before=docReads.length
    await evidence?.finish(page)
    await evidence?.start(page)
    await page.goto(url,{waitUntil:'domcontentloaded'})
    await retry.waitFor()
    assert.equal(await retry.count(),1)
    assert.equal(await page.getByText('PRIVATE diagnostic',{exact:false}).count(),0)
    assert.equal(await page.getByText(unavailable,{exact:true}).count(),0)
    if(stage!=='finance')assert.equal(docReads.length,before)
    failure=''
    await evidence?.finish(page)
    await evidence?.start(page)
    await (mobile?retry.tap():retry.click())
    await panel.waitFor()
    await select.waitFor()
    assert.equal(await select.inputValue(),stage==='events'?'':eventId)
    assert.equal(page.url(),url)
    assert.equal(await retry.count(),0)
   }
   await evidence?.finish(page)
   await runDeadlines()
   adminMode=true
   const adminInventory='/admin/management/inventory'
   const [allEvents,next,previous]=filterCopy[locale]
   const followed=page.getByRole('link',{name:'Fictief recent',exact:true})
   const all=page.getByRole('link',{name:allEvents,exact:true})
   await evidence?.start(page)
   await page.goto(origin+adminInventory,{waitUntil:'domcontentloaded'})
   await followed.waitFor()
   assert.equal(await all.getAttribute('href'),adminInventory)
   const scoped=origin+adminInventory+'?event='+listedId
   await (mobile?followed.tap():followed.click())
   await page.waitForURL(scoped)
   await followed.and(page.locator('[aria-current="page"]')).waitFor()
   const nextLink=page.getByRole('link',{name:next,exact:true})
   await nextLink.waitFor()
   assert.equal(await nextLink.getAttribute('href'),adminInventory+'?page=2&event='+listedId)
   const second=origin+adminInventory+'?page=2&event='+listedId
   await (mobile?nextLink.tap():nextLink.click())
   await page.waitForURL(second)
   const previousLink=page.getByRole('link',{name:previous,exact:true})
   await previousLink.waitFor()
   await page.locator('#administration-live-records').getByText(/^Material fixture 100/).waitFor()
   assert.equal(await nextLink.count(),0,'the genuine final item does not offer a third page')
   await (mobile?previousLink.tap():previousLink.click())
   await page.waitForURL(origin+adminInventory+'?page=1&event='+listedId)
   await all.waitFor()
   await (mobile?all.tap():all.click())
   await page.waitForURL(origin+adminInventory)
   await followed.waitFor()
   assert.ok(inventoryReads.includes('eq.'+listedId))
   assert.equal(await followed.getAttribute('href'),adminInventory+'?event='+listedId)
   assert.equal(writes,0)
   await evidence?.finish(page)
   console.log('PASS Document denial, scoped read recovery and Admin inventory filters/pagination:',locale,mobile?'mobile':'desktop')
  }finally{await ctx.close()}
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
