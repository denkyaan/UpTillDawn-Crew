import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {chromium} from 'playwright'
import {builtBrowserChunkEvidence} from '../tooling/chromium-source-evidence.mjs'
import {adminAdministrationHref,adminAdministrationLabel} from '../../lib/admin-administration-navigation.ts'

const database='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,database,'DISPOSABLE_CI_DATABASE_REQUIRED')
const root=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)
const actorId='8bf9ce34-a2c7-4a1f-bfff-76b309e31be4',eventId='77aa86bc-306a-4f69-be21-2fcff741642d'
const actor={id:actorId,email:'admin@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const profile={id:actorId,role:'admin',effective_role:'admin',approved:true,account_blocked:false,is_owner:false,full_name:'Fictieve beheerder',email:actor.email,verified_email:actor.email}
const event={id:eventId,name:'Fictief evenement',status:'draft',venue:'Fictieve zaal',created_by:actorId,start_at:'2035-01-01T10:00:00Z',end_at:'2035-01-01T12:00:00Z'}
const encode=o=>Buffer.from(JSON.stringify(o)).toString('base64url')
const expires_at=Math.floor(Date.now()/1000)+3600
const session={access_token:encode({alg:'HS256'})+'.'+encode({sub:actorId,exp:expires_at,role:'authenticated',aal:'aal1'})+'.fixture',token_type:'bearer',refresh_token:'fixture-refresh',expires_at,expires_in:3600,user:actor}
const server=createServer(async(req,res)=>{
 const {pathname}=new URL(req.url,'http://127.0.0.1')
 const asset=pathname.startsWith('/assets/')||pathname.includes('.')?pathname:'/index.html'
 const types={js:'application/javascript',css:'text/css',html:'text/html',json:'application/json'}
 try{res.setHeader('content-type',types[asset.split('.').at(-1)]||'application/octet-stream');res.end(await readFile(resolve(root,'.'+asset)))}
 catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const origin='http://127.0.0.1:'+server.address().port
const receiptEvidence=process.env.UPT_LOCAL_ROUTE_SOURCE_MAP==='1'?builtBrowserChunkEvidence({
 root:resolve(import.meta.dirname,'../..'),dist:root,origin,fixture:'inventory-receipt-routed',
 tracked:['components/administration/inventory-bulk-receipts.tsx','components/administration/inventory-receipts.tsx','lib/administration/inventory-receipt-remaining.ts','lib/administration/inventory-receipt-matching.ts'],
}):null
const caseId='b2750f5e-ca56-4d3e-83cf-63ccaeb2a722'
const receiptOnly=process.env.UPT_INVENTORY_RECEIPT_ONLY==='1'
const fixtureInvoice='cc7e8795-5f8c-4368-b743-30fa3af49539'
const fixtureItem='d9299af3-a024-4acd-be05-aa1e9d8a84bf'
const receiptLabels={
 nl:['Volledig ontvangen.','Geen hele eenheid meer te ontvangen.','Ontvangsten konden niet worden gecontroleerd.'],
 fr:['Réception complète.','Il ne reste aucune unité entière à réceptionner.','Impossible de vérifier les réceptions.'],
 en:['Fully received.','No whole unit remains to receive.','Unable to verify receipts.'],
 de:['Vollständig erhalten.','Keine ganze Einheit mehr offen.','Wareneingänge konnten nicht geprüft werden.'],
}
const receiptLines=[
 {id:'ad031431-5c0c-4c8c-8dd1-2bc0f67edeb1',document_id:fixtureInvoice,description:'Fixture Partly Received',quantity:8},
 {id:'ad031431-5c0c-4c8c-8dd1-2bc0f67edeb2',document_id:fixtureInvoice,description:'Fixture Already Received',quantity:2},
 {id:'ad031431-5c0c-4c8c-8dd1-2bc0f67edeb3',document_id:fixtureInvoice,description:'Fixture Fractional Unit',quantity:0.5},
]
const blankInvoiceLine={id:'ad031431-5c0c-4c8c-8dd1-2bc0f67edeb4',document_id:fixtureInvoice,description:'\u00a0\n',quantity:4}
const olderPurchaseNotice={
 nl:/Oudere facturen zijn niet meegenomen/,
 fr:/Les factures plus anciennes ne sont pas incluses/,
 en:/Older invoices are not included/,
 de:/Ältere Rechnungen sind nicht enthalten/,
}
const openedAt='2034-01-03T14:00:00Z'
const kinds=['permits','logistics']
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const locale of ['nl','fr','en','de'])for(const mobile of [false,true]){
  const context=await browser.newContext({locale,viewport:{width:mobile?390:1280,height:844},serviceWorkers:'block',isMobile:mobile,hasTouch:mobile})
  const page=await context.newPage()
  page.setDefaultTimeout(12_000)
  const writes=[]
  let receiptFixture=receiptOnly, limitedInvoices=false, badReceiptHistory=false, badCataloguePage=false, badBulkDocuments=false, documentReads=0, stalledBulkHistory=false
  const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS','access-control-expose-headers':'Content-Range'}
  try{
   await context.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
   await context.routeWebSocket('**/*',ws=>ws.close())
   await context.route('**/*',async r=>{
    const loc=new URL(r.request().url()),method=r.request().method(),key=loc.pathname.split('/').at(-1)
    if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
    if(loc.origin===origin&&method==='POST'&&loc.pathname==='/api/migration/actions'){
     assert.equal(r.request().headers()['x-uptilldawn-action-hint'],'components/administration/operational-work-queue.tsx#saveCase')
     writes.push(r.request().postData())
     return r.fulfill({status:200,json:{value:['undefined'],refresh:true}})
    }
    if(loc.origin!==database)return r.fulfill({status:404,json:{}})
    if(method==='OPTIONS')return r.fulfill({status:204,headers})
    if(receiptFixture&&key==='inventory_items'&&loc.searchParams.get('select')==='id,event_id,name'){
     const offset=Number(loc.searchParams.get('offset')||0),limit=Number(loc.searchParams.get('limit')||500)
     const all=Array.from({length:501},(_,n)=>({id:n===500?fixtureItem:'other-stock-'+n,event_id:event.id,name:n===500?'Fixture Partly Received':n===0?'\t':'Other stock '+n,is_active:true}))
     if(badCataloguePage&&offset>=500)return r.fulfill({status:503,json:{code:'PGRST000',message:'PRIVATE diagnostic'},headers:{...headers,'retry-after':'0','access-control-expose-headers':'Retry-After'}})
     const rows=all.slice(offset,offset+limit)
     const range=(rows.length?`${offset}-${offset+rows.length-1}`:'*')+'/'+all.length
     return r.fulfill({status:200,json:rows,headers:{...headers,'content-range':range}})
    }
    if(receiptFixture&&limitedInvoices&&key==='admin_financial_documents'&&loc.searchParams.get('select')==='id,document_number,event_id'){
     assert.equal(loc.searchParams.get('limit'),'100')
     const rows=[{id:fixtureInvoice,event_id:event.id,document_number:'Fixture Purchase'},
      ...Array.from({length:99},(_,i)=>({id:'c48fb5bc-1a1e-49d2-a9d5-'+String(i+1).padStart(12,'0'),
       event_id:event.id,document_number:'Recent '+i}))]
     return r.fulfill({status:200,json:rows,headers:{...headers,'content-range':'0-99/101'}})
    }
    if(receiptFixture&&badBulkDocuments&&key==='admin_financial_documents'&&loc.searchParams.get('select')==='id,document_number,event_id'&&++documentReads<=2)
     return r.fulfill({status:400,json:{code:'PGRST000',message:'PRIVATE diagnostic'},headers})
    if(receiptFixture&&stalledBulkHistory&&key==='admin_inventory_receipts'&&loc.searchParams.get('order')==='line_id.asc,request_id.asc'){
     await new Promise(resolve=>{const timer=setTimeout(resolve,30000);timer.unref();page.once('close',()=>{clearTimeout(timer);resolve()})})
     return r.abort().catch(()=>{})
    }
    if(receiptFixture&&badReceiptHistory&&key==='admin_inventory_receipts')return r.fulfill({status:503,json:{code:'PGRST000',message:'PRIVATE diagnostic'},headers:{...headers,'retry-after':'0','access-control-expose-headers':'Retry-After'}})
    let json=key==='upt_current_session_context'?[profile]:loc.pathname==='/auth/v1/user'?actor:
     key==='upt_is_admin'||key==='upt_can_manage_administration'?true:
     key==='upt_chat_unread_total'||key==='upt_notification_badge_count'?0:
     key==='events'?[event]:
     receiptFixture&&key==='admin_financial_documents'?[{id:fixtureInvoice,document_number:'Fixture Purchase',event_id:event.id,kind:'purchase_invoice',status:'approved'}]:
     receiptFixture&&key==='admin_financial_lines'?[...receiptLines,blankInvoiceLine]:
     receiptFixture&&key==='inventory_items'?[{id:fixtureItem,event_id:event.id,name:'Fixture equipment',is_active:true,total_quantity:10,available_quantity:10}]:
     receiptFixture&&key==='admin_inventory_receipts'?[{request_id:'2f4d0dca-394d-4caf-b7f0-d6c94e0548ba',line_id:receiptLines[0].id,quantity:3},{request_id:'2f4d0dca-394d-4caf-b7f0-d6c94e0548bb',line_id:receiptLines[1].id,quantity:2}]:
     key==='admin_operational_obligations'?[{id:caseId,title:'Fixture dossier',status:'open',due_at:openedAt,updated_at:openedAt,created_by:actorId,details:'Fixture'}]:[]
    if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
    return r.fulfill({status:200,json,headers:{...headers,'content-range':key==='admin_operational_obligations'?'0-0/51':Array.isArray(json)?(json.length?`0-${json.length-1}/${json.length}`:'*/0'):'0-0/1'}})
   })
   const tap=target=>mobile?target.tap({timeout:15_000}):target.click({timeout:15_000})
   const path=target=>page.waitForURL(u=>u.pathname===target,{timeout:12_000})
   const nav=mobile?page.locator('nav').filter({has:page.locator('#role-navigation-subtabs')}):page.locator('aside nav')
   const group=key=>page.locator(`nav [data-role-category="${key}"]:visible`)
   const open=async(category,key)=>{
    await tap(group(category))
    const link=nav.getByRole('link',{name:adminAdministrationLabel(key,locale),exact:true})
    assert.equal(await link.getAttribute('href'),adminAdministrationHref(key))
    await tap(link)
    await path(adminAdministrationHref(key))
   }
   const checkReceipt=async target=>{
    receiptFixture=true
    const before=writes.length
    const landing=origin+target+'?fixture=receipt#inventory-receipts'
    await page.goto(landing,{waitUntil:'domcontentloaded'})
    const panel=page.locator('#inventory-receipts')
    const openInvoice=async()=>await tap(panel.locator('summary').filter({hasText:'Fixture Purchase'}))
    const bulkForm=page.locator('form[data-bulk-inventory-receipt]')
    const bulkPanel=bulkForm.locator('xpath=ancestor::section[1]')
    const openBulk=async()=>await tap(bulkPanel.locator('summary').filter({hasText:'Fixture Purchase'}))
    await openBulk()
    assert.equal(await bulkForm.locator('li').count(),1,'blank descriptions must never suggest a bulk receipt')
    assert.equal(await bulkForm.locator('li b').textContent(),'5')
    assert.match(await bulkForm.locator('li').innerText(),/Fixture Partly Received → Fixture Partly Received/)
    await openInvoice()
    const lines=receiptLines.map(line=>panel.getByText(line.description,{exact:false}).locator('..'))
    const quantity=lines[0].locator('input[name="quantity"]')
    await quantity.waitFor()
    assert.equal(await quantity.getAttribute('max'),'5','already received units must not remain bookable')
    const options=lines[0].locator('select[name="item"] option')
    assert.equal(await options.count(),501,'inventory items beyond the first REST page must remain usable')
    assert.equal(await options.filter({hasText:'Fixture Partly Received'}).getAttribute('value'),fixtureItem)
    assert.equal(await lines[1].locator('button').count(),0)
    await lines[1].getByText(receiptLabels[locale][0],{exact:true}).waitFor()
    assert.equal(await lines[2].locator('button').count(),0)
    await lines[2].getByText(receiptLabels[locale][1],{exact:true}).waitFor()
    badReceiptHistory=true
    await page.reload({waitUntil:'domcontentloaded'})
    await panel.getByText(receiptLabels[locale][2],{exact:true}).waitFor()
    assert.equal(await panel.locator('form').count(),0)
    badReceiptHistory=false
    await tap(panel.locator('a').first())
    await panel.waitFor()
    await openInvoice()
    assert.equal(await quantity.getAttribute('max'),'5')
    assert.equal(new URL(page.url()).pathname,target)
    assert.equal(new URL(page.url()).searchParams.get('fixture'),'receipt')
    assert.equal(writes.length,before)
    badCataloguePage=true
    await page.reload({waitUntil:'domcontentloaded'})
    const bulkFailure=page.locator('#inventory-bulk-receipts')
    await bulkFailure.locator('[role="alert"]').waitFor()
    assert.equal(await bulkFailure.locator('form').count(),0)
    assert.equal(await bulkFailure.getByText('PRIVATE diagnostic',{exact:false}).count(),0)
    badCataloguePage=false
    await tap(bulkFailure.locator('a').first())
    await openBulk()
    assert.equal(await bulkForm.locator('li b').textContent(),'5')
    assert.equal(new URL(page.url()).pathname,target)
    assert.equal(new URL(page.url()).searchParams.get('fixture'),'receipt')
    assert.equal(writes.length,before)
    if(process.env.UPT_BULK_RECEIPT_RECOVERY==='1'){
     badBulkDocuments=true
     documentReads=0
     await page.reload({waitUntil:'domcontentloaded'})
     await bulkFailure.locator('[role="alert"]').waitFor()
     assert.equal(await bulkFailure.locator('form').count(),0)
     assert.equal(await bulkFailure.getByText('PRIVATE diagnostic',{exact:false}).count(),0)
     badBulkDocuments=false
     await tap(bulkFailure.locator('a').first())
     await openBulk()
     assert.equal(await bulkForm.locator('li b').textContent(),'5')
     if(locale==='en'&&!mobile&&target.startsWith('/admin/')){
      stalledBulkHistory=true
      await page.reload({waitUntil:'domcontentloaded'})
      await bulkFailure.locator('[role="alert"]').waitFor({timeout:11000})
      assert.equal(await bulkFailure.locator('form').count(),0)
      await openInvoice()
      assert.equal(await quantity.getAttribute('max'),'5','individual receipt remains available')
      stalledBulkHistory=false
      await tap(bulkFailure.locator('a').first())
      await openBulk()
      assert.equal(await bulkForm.locator('li b').textContent(),'5')
     }
     assert.equal(new URL(page.url()).pathname,target)
     assert.equal(new URL(page.url()).searchParams.get('fixture'),'receipt')
     assert.equal(writes.length,before)
    }
    if(process.env.UPT_INVENTORY_RECENT_LIMIT==='1'){
     limitedInvoices=true
     await page.reload({waitUntil:'domcontentloaded'})
     await bulkFailure.getByText(olderPurchaseNotice[locale]).waitFor()
     await openBulk()
     assert.equal(await bulkForm.locator('li b').textContent(),'5')
     assert.equal(new URL(page.url()).pathname,target)
     assert.equal(writes.length,before)
     limitedInvoices=false
     console.log('PASS inventory invoice cap stays explicit',target,locale,mobile?'mobile':'desktop')
    }
    receiptFixture=false
    console.log('PASS inventory partial, fully received, fractional and same-route recovery',target,locale,mobile?'mobile':'desktop')
   }
   if(receiptOnly){
    await receiptEvidence?.start(page)
    await checkReceipt('/admin/management/inventory')
    await checkReceipt('/portals/administration/modules/inventory')
    await receiptEvidence?.finish(page)
    continue
   }
   const otherPortals=[]
   page.on('framenavigated',frame=>{if(frame===page.mainFrame()&&frame.url().startsWith(origin+'/portals/'))otherPortals.push(frame.url())})
   await page.goto(origin+'/admin')
   await page.locator('main h1.font-black').waitFor({state:'visible'})
   for(const kind of kinds){
    const target=adminAdministrationHref('admin-'+kind)
    await open(kind==='permits'?'events':'work','admin-'+kind)
    const queue=page.locator('#administration-work-queue')
    await queue.getByText('Fixture dossier',{exact:true}).waitFor()
    await tap(queue.locator('a[href="'+target+'?page=1&status=open"]'))
    await page.waitForURL(u=>u.pathname===target&&u.searchParams.get('status')==='open')
    await tap(queue.locator('a[href="'+target+'?page=2&status=open"]'))
    await page.waitForURL(u=>u.pathname===target&&u.searchParams.get('page')==='2')
    const form=queue.locator('form').filter({has:page.locator('select[name="event"]')})
    await form.locator('input[name="title"]').fill('Fixture '+kind)
    await form.locator('input[name="deadline"]').fill('2035-02-01')
    const before=writes.length
    const receipt=page.waitForResponse(response=>{
     const request=response.request()
     return response.url()===origin+'/api/migration/actions'&&request.method()==='POST'&&
      request.headers()['x-uptilldawn-action-hint']==='components/administration/operational-work-queue.tsx#saveCase'
    })
    await tap(form.locator('button'))
    const response=await receipt
    assert.equal(response.status(),200)
    assert.equal((await response.json()).refresh,true)
    assert.equal(writes.length,before+1)
    assert.ok(writes.at(-1)?.includes('Fixture '+kind))
    await queue.waitFor()
    assert.equal(new URL(page.url()).pathname,target)
   }
   assert.equal(writes.length,2)
   assert.ok(writes[0].includes('permits')&&writes[1].includes('logistics'))
   const quick=page.locator('[data-qa-control="office-logistics-workspace"]')
   assert.deepEqual(await quick.evaluateAll(links=>links.map(x=>x.getAttribute('href'))),['/operations','/workplaces','/briefings','/guestlist','/incidents'])
   await tap(page.locator('main a[href="/admin/management/inventory"]'))
   await path('/admin/management/inventory')
   await page.locator('#inventory-receipts').waitFor()
   await receiptEvidence?.start(page)
   await checkReceipt('/admin/management/inventory')
   await receiptEvidence?.finish(page)
   await tap(page.locator('main a[href="/admin"]').first())
   await path('/admin')
   assert.deepEqual(otherPortals,[])
   console.log('PASS Admin permits/logistics filter, pagination, save and inventory',locale,mobile?'mobile':'desktop')
  }catch(error){console.error('Admin-only operations fixture failure',locale,mobile?'mobile':'desktop',new URL(page.url()).pathname);throw error}
  finally{await context.close()}
 }
 receiptEvidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
