import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright'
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
 const copies={
  nl:['Eventdocumenten en bijlagen','Het gekozen evenement is niet beschikbaar. Kies een ander evenement of probeer het opnieuw.'],
  fr:['Documents d’événement et pièces jointes','L’événement sélectionné est indisponible. Choisissez un autre événement ou réessayez.'],
  en:['Event documents and attachments','The selected event is unavailable. Choose another event or try again.'],
  de:['Veranstaltungsdokumente und Anhänge','Die ausgewählte Veranstaltung ist nicht verfügbar. Wähle eine andere Veranstaltung oder versuche es erneut.'],
 }
 const listedId='2398592a-cb8d-4c43-b2b7-bb070754d5cf', forbiddenId='39b5abdd-744e-44cf-afb5-027a14cabf7e'
 const path=origin+'/admin/management/documents'
 for(const [locale,[title,unavailable]] of Object.entries(copies))for(const mobile of [false,true]){
  const ctx=await browser.newContext({locale,serviceWorkers:'block',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
  try{
   await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
   await ctx.routeWebSocket('**/*',ws=>ws.close())
   const exactReads=[],docReads=[],workplaceReads=[]
   const ticketPath=origin+'/admin/management/ticketing'
   const seenPortals=[]
   let writes=0
   await ctx.route('**/*',async r=>{
    const loc=new URL(r.request().url()), method=r.request().method(), key=loc.pathname.split('/').at(-1)
    if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
    if(loc.origin===origin&&loc.pathname==='/api/migration/view-data'&&method==='POST'){
     assert.equal(r.request().postDataJSON().id,'external-services')
     return r.fulfill({status:200,json:{value:[]}})
    }
    if(method==='POST'&&(loc.pathname==='/api/migration/actions'||loc.pathname.endsWith('/ticketing/import')||key==='event_documents'))writes++
    if(loc.origin===origin&&loc.pathname.endsWith('/provider-mappings')&&method==='GET')return r.fulfill({status:200,json:{mappings:[]}})
    if(loc.origin!==database)return r.fulfill({status:404,json:{}})
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
    if(method==='OPTIONS')return r.fulfill({status:204,headers})
    const exact=key==='events'?loc.searchParams.get('id'):null
    if(exact&&!exactReads.includes(exact.toLowerCase()))exactReads.push(exact.toLowerCase())
    if(key==='workplaces')workplaceReads.push(loc.searchParams.get('event_id'))
    if(key==='event_documents')docReads.push(loc.searchParams.get('event_id'))
    let json=key==='upt_current_session_context'?[profile]:loc.pathname==='/auth/v1/user'?actor:
     key==='upt_is_admin'?true:key==='upt_can_manage_administration'?true:
     key==='upt_my_portal_assignments'?[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]:
     key==='upt_chat_unread_total'||key==='upt_notification_badge_count'?0:
     key==='events'?(exact===null?[{id:listedId,name:'Fictief recent'}]:exact==='eq.'+eventId?[{id:eventId,name:'Fictief ouder'}]:[]):[]
    if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
    return r.fulfill({status:200,json,headers})
   })
   const page=await ctx.newPage()
   page.setDefaultTimeout(12000)
   page.on('framenavigated',frame=>{if(frame===page.mainFrame()&&frame.url().startsWith(origin+'/portals/'))seenPortals.push(frame.url())})
   const select=page.locator('select[name="event"]')
   const panel=page.getByRole('heading',{name:title,exact:true})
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
}finally{await browser?.close();await new Promise(r=>server.close(r))}
