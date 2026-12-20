import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright'
import {builtBrowserChunkEvidence} from '../tooling/chromium-source-evidence.mjs'
import {adminAdministrationLabel} from '../../lib/admin-administration-navigation.ts'

const port=55419, origin='http://127.0.0.1:'+port, database='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,database,'DISPOSABLE_CI_DATABASE_REQUIRED')
const root=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)

const actorId='8bf9ce34-a2c7-4a1f-bfff-76b309e31be4', eventId='77aa86bc-306a-4f69-be21-2fcff741642d'
const actor={id:actorId,email:'admin@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const profile={id:actorId,role:'admin',effective_role:'admin',approved:true,account_blocked:false,is_owner:false,full_name:'Fictieve beheerder',email:actor.email,verified_email:actor.email}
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
 const salesEvidence=process.env.UPT_TICKET_IMPORT_ONLY==='1'&&process.env.UPT_LOCAL_ROUTE_SOURCE_MAP==='1'?
  builtBrowserChunkEvidence({root:resolve(import.meta.dirname,'../..'),dist:root,origin,
   fixture:'normalized-ticket-import-recovery',tracked:['components/administration/ticket-import-preview.tsx']}):null
 const copies={
  nl:['Eventdocumenten en bijlagen','Het gekozen evenement is niet beschikbaar. Kies een ander evenement of probeer het opnieuw.'],
  fr:['Documents d’événement et pièces jointes','L’événement sélectionné est indisponible. Choisissez un autre événement ou réessayez.'],
  en:['Event documents and attachments','The selected event is unavailable. Choose another event or try again.'],
  de:['Veranstaltungsdokumente und Anhänge','Die ausgewählte Veranstaltung ist nicht verfügbar. Wähle eine andere Veranstaltung oder versuche es erneut.'],
 }
 const salesBefore=process.env.UPT_TICKET_IMPORT_BEFORE==='1',salesOnly=salesBefore||process.env.UPT_TICKET_IMPORT_ONLY==='1'
 const salesCopy={
  nl:['Ticketverkoop opslaan is niet bevestigd','Opnieuw proberen met dezelfde gegevens','Opgeslagen'],
  fr:['L’import des ventes n’est pas confirmé','Réessayer avec les mêmes données','Enregistrées'],
  en:['Ticket import was not confirmed','Retry with the same details','Saved'],
  de:['Der Ticketimport ist nicht bestätigt','Mit denselben Angaben erneut versuchen','Gespeichert'],
 }
 const catalogueBefore=process.env.UPT_TICKETING_EVENT_CATALOGUE_BEFORE==='1'
 const catalogueOnly=catalogueBefore||process.env.UPT_TICKETING_EVENT_CATALOGUE_ONLY==='1'
 const fileRecovery=process.env.UPT_TICKET_FILE_RECOVERY_ONLY==='1'
 const fileBefore=fileRecovery&&process.env.UPT_TICKET_FILE_RECOVERY_BEFORE==='1'
 const fileCopy={
  nl:'Het CSV-bestand kon niet gelezen worden. Selecteer het opnieuw.',
  fr:'Le fichier CSV n’a pas pu être lu. Sélectionnez-le à nouveau.',
  en:'The CSV file could not be read. Select it again.',
  de:'Die CSV-Datei konnte nicht gelesen werden. Wähle sie erneut aus.',
 }
 const mapping={id:'806a68d2-bcca-4361-81c7-21b8cdbed3fe',provider:'eventix',external_event_id:'EXT-FIXTURE',event_id:'2398592a-cb8d-4c43-b2b7-bb070754d5cf',enabled:true}
 const exportOnly=process.env.UPT_TICKET_EXPORT_RECOVERY_ONLY==='1'
 const exportCopy={
  nl:'CSV kon niet worden opgehaald. Probeer opnieuw.',
  fr:'Impossible de récupérer le CSV. Réessayez.',
  en:'Could not download the CSV. Try again.',
  de:'Die CSV konnte nicht geladen werden. Versuche es erneut.',
 }

 const oldest='77aa86bc-306a-4f69-be21-2fcff741642e'
 const catalogue=Array.from({length:501},(_,n)=>({id:n===500?oldest:'ticket-fixture-'+n,name:'Fixture ticket event '+n,status:'draft',start_at:'2034-01-02T10:00:00Z'}))
 const recovery={
  nl:['Evenementen konden niet worden geladen.','Opnieuw proberen'],
  fr:['Impossible de charger les événements.','Réessayer'],
  en:['Unable to load events.','Try again'],
  de:['Veranstaltungen konnten nicht geladen werden.','Erneut versuchen'],
 }
 const listedId='2398592a-cb8d-4c43-b2b7-bb070754d5cf', forbiddenId='39b5abdd-744e-44cf-afb5-027a14cabf7e'
 const path=origin+'/admin/management/documents'
 const profiles=Object.entries(copies).filter(([locale])=>!(fileBefore||catalogueBefore)||locale==='nl').flatMap(([locale,[title,unavailable]])=>[false,true].map(mobile=>({locale,title,unavailable,mobile})))
 const runProfile=async({locale,title,unavailable,mobile})=>{
  const ctx=await browser.newContext({locale,serviceWorkers:'block',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
  try{
   await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
   await ctx.routeWebSocket('**/*',ws=>ws.close())
   const exactReads=[],docReads=[],workplaceReads=[]
   const ticketPath=origin+'/admin/management/ticketing'
   const seenPortals=[]
   let writes=0,ticketCatalogue=false,brokenTail=false,heldTail=false,salesMode='stall'
   const sales=[]
   let exportFailure=true
   const exports=[]
   await ctx.route('**/*',async r=>{
    const loc=new URL(r.request().url()), method=r.request().method(), key=loc.pathname.split('/').at(-1)
    if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
    if(loc.origin===origin&&loc.pathname==='/api/migration/view-data'&&method==='POST'){
     assert.equal(r.request().postDataJSON().id,'external-services')
     return r.fulfill({status:200,json:{value:[]}})
    }
    if(exportOnly&&loc.origin===origin&&/\/ticketing\/(?:export|event-summary)$/.test(loc.pathname)){
     assert.equal(method,'GET')
     exports.push([key,loc.searchParams.get('event')])
     if(exportFailure==='malformed')return r.fulfill({status:200,json:{unexpected:true}})
     if(exportFailure)return r.fulfill({status:503,json:{error:'report_unavailable'}})
     return r.fulfill({status:200,body:'"event_id";"quantity"\r\n"'+listedId+'";"2"\r\n',
      contentType:'text/csv; charset=utf-8',headers:{'content-disposition':'attachment; filename="'+(key==='event-summary'?'ticket-event-summary.csv':'ticket-sales.csv')+'"'}})
    }
    if(salesOnly&&loc.origin===origin&&loc.pathname.endsWith('/ticketing/import')){
     assert.equal(method,'POST')
     const req=new Request(loc,{method,headers:r.request().headers(),body:r.request().postDataBuffer()})
     const form=await req.formData(),file=form.get('file')
     sales.push({eventId:form.get('eventId'),source:form.get('source'),filename:file.name,contents:await file.text()})
     if(salesMode==='stall')return
     return r.fulfill({status:200,json:{result:{id:listedId,inserted:salesMode==='invalid'?-1:0,skipped:salesMode==='invalid'?2:1}}})
    }
    if(method==='POST'&&(loc.pathname==='/api/migration/actions'||loc.pathname.endsWith('/ticketing/import')||key==='event_documents'))writes++
    if(loc.origin===origin&&loc.pathname.endsWith('/provider-mappings')&&method==='GET')return r.fulfill({status:200,json:{mappings:fileRecovery?[mapping]:[]}})
    if(loc.origin!==database)return r.fulfill({status:404,json:{}})
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
    if(method==='OPTIONS')return r.fulfill({status:204,headers})
    if(key==='events'&&loc.searchParams.get('select')==='id,name,status,start_at'){
     const offset=Number(loc.searchParams.get('offset')||0),limit=Number(loc.searchParams.get('limit')||50)
     const list=ticketCatalogue?catalogue:[{id:listedId,name:'Fictief recent',status:'draft',start_at:'2034-01-02T10:00:00Z'}]
     const rows=list.slice(offset,offset+limit)
     if(heldTail&&offset>0)return
     if(brokenTail&&offset>0)return r.fulfill({status:503,json:{code:'PGRST000',message:'PRIVATE diagnostic'},
      headers:{...headers,'retry-after':'0','access-control-expose-headers':'Retry-After'}})
     return r.fulfill({status:200,json:rows,headers:{...headers,'access-control-expose-headers':'Content-Range',
      'content-range':(rows.length?`${offset}-${offset+rows.length-1}`:'*')+'/'+list.length}})
    }
    const exact=key==='events'?loc.searchParams.get('id'):null
    if(exact&&!exactReads.includes(exact.toLowerCase()))exactReads.push(exact.toLowerCase())
    if(key==='workplaces')workplaceReads.push(loc.searchParams.get('event_id'))
    if(key==='event_documents')docReads.push(loc.searchParams.get('event_id'))
    let json=key==='upt_current_session_context'?[profile]:loc.pathname==='/auth/v1/user'?actor:
     key==='upt_is_admin'?true:key==='upt_can_manage_administration'?true:
     key==='upt_my_portal_assignments'?[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]:
     key==='upt_chat_unread_total'||key==='upt_notification_badge_count'?0:
     exportOnly&&key==='upt_ticket_sales_summary'?[{event_id:listedId,source:'Weeztix',sale_rows:'1',quantity:'2',gross_cents:'2405'}]:
     key==='events'?(exact===null?[{id:listedId,name:'Fictief recent'}]:exact==='eq.'+eventId?[{id:eventId,name:'Fictief ouder'}]:[]):[]
    if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
    if(key==='events'&&exact===null&&Array.isArray(json))
     return r.fulfill({status:200,json,headers:{...headers,'access-control-expose-headers':'Content-Range','content-range':(json.length?`0-${json.length-1}`:'*')+'/'+json.length}})
    return r.fulfill({status:200,json,headers})
   })
   const page=await ctx.newPage()
   page.setDefaultTimeout(12000)
   page.on('framenavigated',frame=>{if(frame===page.mainFrame()&&frame.url().startsWith(origin+'/portals/'))seenPortals.push(frame.url())})
   const select=page.locator('select[name="event"]')
   const panel=page.getByRole('heading',{name:title,exact:true})
   const checkCatalogue=async()=>{
    ticketCatalogue=true
    const [warn,retry]=recovery[locale]
    for(const target of ['/admin/management/ticketing','/portals/administration/modules/ticketing']){
     const location=origin+target+'?fixture=tickets'
     const section=page.locator('section').filter({has:page.locator('a[download="ticket-sales-example.csv"]')})
     const eventSelect=section.locator('select')
     await page.goto(location,{waitUntil:'domcontentloaded'})
     await eventSelect.waitFor()
     assert.equal(await eventSelect.locator(`option[value="${oldest}"]`).count(),1,'older ticket events must remain selectable')
     const options=page.locator(`select:has(option[value="${oldest}"])`)
     assert.equal(await options.count(),2,'import and provider mapping offer the same verified event list')
     await eventSelect.selectOption(oldest)
     assert.equal(await eventSelect.inputValue(),oldest)
     const row='external_id,event_id,quantity,gross_amount,currency,sold_at\nFIXTURE-OLDER,'+oldest+',2,30.00,EUR,2026-10-30T20:00:00+01:00\n'
     await section.locator('input[type="file"]').setInputFiles({name:'fixture.csv',mimeType:'text/csv',buffer:Buffer.from(row)})
     await section.getByRole('button').and(section.locator('button:not(:disabled)')).waitFor()
     brokenTail=true
     await page.reload({waitUntil:'domcontentloaded'})
     await page.getByRole('alert').filter({hasText:warn}).waitFor()
     assert.equal(await eventSelect.count(),0)
     assert.equal(await options.count(),0)
     assert.equal(await page.getByText('PRIVATE diagnostic').count(),0)
     brokenTail=false
     const retryLink=page.getByRole('link',{name:retry,exact:true})
     await (mobile?retryLink.tap():retryLink.click())
     await eventSelect.waitFor()
     assert.equal(await options.count(),2)
     assert.equal(page.url(),location)
     assert.equal(writes,0)
     heldTail=true
     await page.reload({waitUntil:'domcontentloaded'})
     await page.getByRole('alert').filter({hasText:warn}).waitFor({timeout:7500})
     assert.equal(await eventSelect.count(),0,'incomplete event pages must not remain selectable')
     assert.equal(writes,0)
     heldTail=false
     await (mobile?retryLink.tap():retryLink.click())
     await eventSelect.waitFor()
     assert.equal(await options.count(),2)
     assert.equal(page.url(),location)
     console.log('PASS ticket event catalogue and same-portal retry',target,locale,mobile?'mobile':'desktop')
    }
    seenPortals.length=0
    ticketCatalogue=false
   }
   if(fileRecovery){
    await page.addInitScript(()=>{
     const original=File.prototype.text
     File.prototype.text=function(){
      if(this.name!=='held.csv')return original.call(this)
      return new Promise(resolve=>{window.finishHeldTicketCsv=()=>original.call(this).then(resolve)})
     }
    })
    await page.clock.install()
    for(const target of ['/admin/management/ticketing','/portals/administration/modules/ticketing']){
     await page.goto(origin+target,{waitUntil:'domcontentloaded'})
     for(const mapped of [false,true]){
      const marker=mapped?'mapped-ticket-sales-example.csv':'ticket-sales-example.csv'
      const section=page.locator('section').filter({has:page.locator('a[download="'+marker+'"]')})
      const input=section.locator('input[type=file]')
      const save=section.locator('button').last()
      const valid='external_id,'+(mapped?'external_event_id':'event_id')+',quantity,gross_amount,currency,sold_at\nSALE-1,'+
       (mapped?mapping.external_event_id:listedId)+',2,5.00,EUR,2026-01-03T19:00:00Z\n'
      const choose=(name,body=valid)=>input.setInputFiles({name,mimeType:'text/csv',buffer:Buffer.from(body)})
      const invalid=valid.replace('2026-01-03T19:00:00Z','0001-01-01T00:00:00+01:00')
      await choose('held.csv',invalid)
      await page.waitForFunction(()=>typeof window.finishHeldTicketCsv==='function')
      await page.clock.fastForward(6500)
      const error=section.getByText(fileCopy[locale],{exact:true})
      if(fileBefore){
       assert.equal(await error.count(),0)
       assert.match(await input.inputValue(),/held\.csv$/)
       assert.ok(await save.isDisabled())
       console.log('Reproduced held ticket CSV without any recovery feedback',target,locale)
       return
      }
      await error.waitFor()
      assert.equal(await input.inputValue(),'')
      assert.ok(await save.isDisabled())
      await choose('invalid-date.csv',invalid)
      await section.getByRole('status').filter({hasText:/\(2\)/}).waitFor()
      assert.ok(await save.isDisabled())
      await choose('valid.csv')
      await save.and(section.locator('button:not([disabled])')).waitFor()
      await page.evaluate(async()=>{await window.finishHeldTicketCsv();delete window.finishHeldTicketCsv})
      await page.clock.runFor(50)
      assert.match(await input.inputValue(),/valid\.csv$/)
      assert.equal(await save.isDisabled(),false)
      assert.equal(await error.count(),0)
      assert.equal(page.url(),origin+target)
      assert.equal(writes,0)
      console.log('PASS ticket file deadline and valid retry',target,mapped?'mapped':'direct',locale,mobile?'mobile':'desktop')
     }
    }
    return
   }
   await checkCatalogue()
   if(exportOnly){
    let downloaded=0
    page.on('download',()=>downloaded++)
    for(const [target,key,failure] of [
     ['/admin/management/ticketing','event-summary',true],
     ['/portals/administration/modules/ticketing','export','malformed']
    ]){
     const path=origin+target+'?source=fixture'
     await page.goto(path,{waitUntil:'domcontentloaded'})
     const targetHref='/api/administration/ticketing/'+key+(key==='export'?'?event='+listedId:'')
     const link=page.locator('a[href="'+targetHref+'"]').first()
     const block=link.locator('..')
     const click=()=>mobile?link.tap():link.click()
     const count=exports.length
     exportFailure=failure
     await click()
     await block.getByRole('alert').getByText(exportCopy[locale],{exact:true}).waitFor()
     assert.equal(downloaded,count/2)
     assert.equal(page.url(),path)
     assert.deepEqual(exports.slice(count),[[key,key==='export'?listedId:null]])
     exportFailure=false
     const accepted=page.waitForEvent('download')
     await click()
     const file=await accepted
     assert.equal(file.suggestedFilename(),key==='export'?'ticket-sales.csv':'ticket-event-summary.csv')
     await block.getByRole('alert').waitFor({state:'detached'})
     assert.equal(page.url(),path)
     assert.equal(writes,0)
     console.log('PASS ticket CSV same-portal retry',target,locale,mobile?'mobile':'desktop')
    }
    return
   }
   if(salesOnly){
    const [unknown,retry,saved]=salesCopy[locale]
    const section=page.locator('section').filter({has:page.locator('a[download="ticket-sales-example.csv"]')})
    const chooser=section.locator('select'),source=section.locator('input:not([type=file])'),file=section.locator('input[type=file]')
    const csv='external_id,event_id,quantity,gross_amount,currency,sold_at\nFIXTURE-001,'+listedId+',2,30.00,EUR,2026-10-30T20:00:00+01:00\n'
    const tap=x=>mobile?x.tap():x.click()
    const until=async count=>{for(let i=0;i<80&&sales.length<count;i++)await page.waitForTimeout(25);assert.equal(sales.length,count)}
    page.on('dialog',dialog=>dialog.accept())
    await page.clock.install()
    await salesEvidence?.start(page)
    for(const target of ['/admin/management/ticketing','/portals/administration/modules/ticketing']){
     await page.goto(origin+target+'?source=fixture',{waitUntil:'domcontentloaded'})
     await chooser.selectOption(listedId)
     await file.setInputFiles({name:'ticket-fixture.csv',mimeType:'text/csv',buffer:Buffer.from(csv)})
     const save=section.locator('button').first()
     await save.and(section.locator('button:not([disabled])')).waitFor()
     const before=sales.length
     salesMode='stall'
     await tap(save)
     await until(before+1)
     await page.clock.fastForward(31000)
     if(salesBefore){
      assert.equal(await file.isDisabled(),true)
      assert.equal(await section.getByRole('alert').count(),0)
      console.log('Reproduced ticket import frozen after response loss',target,locale,mobile?'mobile':'desktop')
      return
     }
     const warning=section.getByRole('alert').filter({hasText:unknown})
     await warning.waitFor()
     const again=section.getByRole('button',{name:retry,exact:true})
     assert.equal(await file.isDisabled(),true)
     assert.equal(await chooser.isDisabled(),true)
     assert.equal(await source.isDisabled(),true)
     assert.equal(await file.evaluate(e=>e.files[0]?.name),'ticket-fixture.csv')
     salesMode='invalid'
     await tap(again)
     await until(before+2)
     await again.and(section.locator('button:not([disabled])')).waitFor()
     await warning.waitFor()
     salesMode='valid'
     await tap(again)
     await until(before+3)
     await section.getByRole('status').filter({hasText:saved}).waitFor()
     assert.deepEqual(sales.slice(before),Array(3).fill({eventId:listedId,source:'eventix',filename:'ticket-fixture.csv',contents:csv}))
     assert.equal(page.url(),origin+target+'?source=fixture')
     assert.equal(writes,0)
     console.log('PASS ticket import deadline and exact manual retry',target,locale,mobile?'mobile':'desktop')
    }
    await salesEvidence?.finish(page)
    return
   }
   if(catalogueOnly)return
   const opened=path+'?event='+eventId.toUpperCase()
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
   await page.goto(missing,{waitUntil:'domcontentloaded'})
   await page.getByRole('alert').getByText(unavailable,{exact:true}).waitFor()
   assert.equal(await select.inputValue(),'')
   assert.equal(page.url(),missing)
   assert.deepEqual(exactReads,['eq.'+eventId,'eq.'+forbiddenId])
   assert.deepEqual(workplaceReads,['eq.'+eventId])
   assert.deepEqual(docReads,['eq.'+eventId])
   await page.goto(path+'?event=invalid',{waitUntil:'domcontentloaded'})
   await page.getByRole('alert').getByText(unavailable,{exact:true}).waitFor()
   assert.deepEqual(exactReads,['eq.'+eventId,'eq.'+forbiddenId])
   assert.deepEqual(workplaceReads,['eq.'+eventId])
   assert.deepEqual(docReads,['eq.'+eventId])
   await select.selectOption(listedId)
   const docForm=page.locator('form').filter({has:select})
   await docForm.locator('button').click()
   await page.waitForURL(u=>u.pathname==='/admin/management/documents'&&u.searchParams.get('event')===listedId)
   await panel.waitFor()
   await page.goto(origin+'/admin',{waitUntil:'domcontentloaded'})
   await page.locator('main h1.font-black').waitFor({state:'visible'})
   const nav=mobile?page.locator('nav').filter({has:page.locator('#role-navigation-subtabs')}):page.locator('aside nav')
   const tap=target=>mobile?target.tap():target.click()
   await tap(page.locator('nav [data-role-category="manage"]:visible'))
   const ticketLink=nav.getByRole('link',{name:adminAdministrationLabel('admin-ticketing',locale),exact:true})
   assert.equal(await ticketLink.getAttribute('href'),'/admin/management/ticketing')
   await tap(ticketLink)
   await page.waitForURL(ticketPath)
   const file=page.locator('input[type="file"]').first()
   await file.waitFor({state:'visible'})
   const section=page.locator('section').filter({has:page.locator('a[download="ticket-sales-example.csv"]')})
   const submit=section.locator('button')
   assert.equal(await submit.isEnabled(),false)
   const row='external_id,event_id,quantity,gross_amount,currency,sold_at\nFIXTURE-001,'+listedId+',2,30.00,EUR,2026-10-30T20:00:00+01:00\n'
   await file.setInputFiles({name:'fixture.csv',mimeType:'text/csv',buffer:Buffer.from(row)})
   await page.waitForFunction(()=>[...document.querySelectorAll('section')].some(s=>s.querySelector('a[download="ticket-sales-example.csv"]')&&s.querySelector('button:not(:disabled)')))
   assert.equal(page.url(),ticketPath)
   assert.equal(writes,0)
   assert.deepEqual(seenPortals,[])
   console.log('PASS Admin exact and denied document events, event selector and ticket CSV preview:',locale,mobile?'mobile':'desktop')
  }finally{await ctx.close()}
 }
 // Each profile owns its browser context, cookies, routes and request log.
 // Keep shared diagnostic evidence in one lane for deterministic receipts.
 const workerCount=salesEvidence||process.env.UPT_TICKET_FIXTURE_SERIAL==='1'?1:2
 let next=0
 await Promise.all(Array.from({length:workerCount},async()=>{
  while(next<profiles.length)await runProfile(profiles[next++])
 }))
 salesEvidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
