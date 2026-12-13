import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {chromium} from 'playwright'
import {builtBrowserChunkEvidence} from '../tooling/chromium-source-evidence.mjs'

const database='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,database,'DISPOSABLE_CI_DATABASE_REQUIRED')
const root=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)
const actorId='8bf9ce34-a2c7-4a1f-bfff-76b309e31be4',eventId='77aa86bc-306a-4f69-be21-2fcff741642d'
const previousEventId='79aa86bc-306a-4f69-be21-2fcff741642d'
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
const settlementOnly=process.env.UPT_BANK_SETTLEMENT_ONLY==='1'
const evidence=process.env.UPT_LOCAL_ROUTE_SOURCE_MAP==='1'?await builtBrowserChunkEvidence({
 root:resolve(import.meta.dirname,'../..'),dist:root,origin,fixture:settlementOnly?'provider-settlement-retry-routed':'provider-transaction-report-routed',
 tracked:settlementOnly?['components/administration/provider-bank-settlement-workspace.tsx','lib/request-deadline.ts']:
  ['components/administration/provider-transaction-workspace.tsx','lib/administration/provider-transaction-overview.ts'],
}):null
const settlementCopy={
 nl:['Provideruitbetalingen koppelen aan bank','Vernieuwen','Register onvolledig of niet beschikbaar.','Geen beschikbare bank- of providerregels.'],
 fr:['Rapprocher les virements fournisseurs','Actualiser','Registre incomplet ou indisponible.','Aucune transaction ou crédit disponible.'],
 en:['Match provider payouts to bank credits','Refresh data','Register incomplete or unavailable.','No eligible bank or provider records.'],
 de:['Anbieterauszahlungen mit Bankgutschriften abgleichen','Aktualisieren','Register unvollständig oder nicht verfügbar.','Keine verfügbaren Bank- oder Anbietertransaktionen.'],
}
const labels={nl:'Overzicht opnieuw laden',en:'Reload report',fr:'Recharger le rapport',de:'Bericht neu laden'}
const mapping={id:'09f2211b-304a-4862-949d-fa6ecf150fd9',provider:'eventpay',external_event_id:'RAVE-FIXTURE',event_id:eventId,enabled:true}
const source='transaction_id,external_event_id,category,sale_reference,status,amount,currency,occurred_at\nTEST-1,RAVE-FIXTURE,bar,ORDER-1,paid,8.00,EUR,2026-12-05T12:00:00Z\n'
const totals={bar:800,merch:0,tokens:0,tickets:0,topups:0}
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [locale,retry] of Object.entries(labels))for(const mobile of [false,true]){
  const ctx=await browser.newContext({locale,viewport:{width:mobile?390:1280,height:844},serviceWorkers:'block',isMobile:mobile,hasTouch:mobile})
  const page=await ctx.newPage()
  let releaseSettlement=()=>{}
  try{
   if(settlementOnly)await page.clock.install()
   await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
   await ctx.routeWebSocket('**/*',ws=>ws.close())
   let changes=0,mode='ready',reportReads=0,settlementReads=0
   await ctx.route('**/*',async r=>{
    const loc=new URL(r.request().url()),method=r.request().method(),key=loc.pathname.split('/').at(-1)
    if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
    if(loc.origin===origin&&method==='POST'&&loc.pathname==='/api/migration/view-data'){
     const key=r.request().postDataJSON().id
     return r.fulfill({json:{value:key==='external-services-view'?{access:{ok:false},lookup:{available:false,rows:[]},events:null,oauthStorageReady:false,weeztixReady:false,oauthReady:{sumup:false,peppol:false}}:[]}})
    }
    if(loc.origin===origin&&method==='GET'&&key==='provider-settlements'){
     settlementReads++
     if(settlementOnly&&settlementReads%2===1){
      await new Promise(resolve=>{releaseSettlement=resolve})
      return r.abort().catch(()=>{})
     }
     return r.fulfill({json:{bankStatements:[],transactions:[],settlements:[],canApprove:true}})
    }
    if(loc.origin===origin&&method==='GET'&&key==='provider-mappings')return r.fulfill({json:{mappings:[mapping]}})
    if(loc.origin===origin&&method==='GET'&&key==='provider-transactions'){
     reportReads++
     const exceptions={conflicts:mode==='partial'?null:[],unmatched:[],duplicates:[],pending:[]}
     const report={events:[{eventId,netCents:totals,paidCents:totals,refundedCents:{...totals,bar:0},acceptedTransactions:1}],exceptions,totals,acceptedCount:1}
     return r.fulfill({json:{report,transactionCount:1,eventPayRecordedCoverage:[]}})
    }
    if((loc.origin===origin&&method==='POST')||(loc.origin===database&&(method==='PATCH'||method==='DELETE'||method==='PUT'||method==='POST'&&!loc.pathname.startsWith('/rest/v1/rpc/')))){changes++}
    if(loc.origin!==database)return r.fulfill({status:404,json:{}})
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
    if(method==='OPTIONS')return r.fulfill({status:204,headers})
    let json=key==='upt_current_session_context'?[profile]:loc.pathname==='/auth/v1/user'?actor:
     key==='upt_is_admin'||key==='upt_can_manage_administration'?true:
     key==='upt_chat_unread_total'||key==='upt_notification_badge_count'?0:
     key==='events'?[event,{...event,id:previousEventId,name:'Fictief vorig evenement'}]:[]
    if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
    return r.fulfill({status:200,json,headers})
   })



   for(const path of ['/admin/management/banking','/portals/administration/modules/banking']){
    mode='ready'
    const before=reportReads
    const target=origin+path+'?fixture=finance'
    await evidence?.start(page)
    if(settlementOnly){
     const [title,refresh,unavailable,empty]=settlementCopy[locale]
     const pending=page.waitForRequest(r=>r.url()===origin+'/api/administration/provider-settlements')
     const readsBefore=settlementReads
     await page.goto(target,{waitUntil:'domcontentloaded'})
     await pending
     const section=page.getByRole('region',{name:title,exact:true})
     const reload=section.getByRole('button',{name:refresh,exact:true})
     await section.getByRole('status').waitFor()
     assert.equal(await reload.isDisabled(),true)
     await page.clock.fastForward(9_000)
     await section.getByText(unavailable,{exact:true}).waitFor({timeout:4000})
     assert.equal(await reload.isEnabled(),true)
     assert.equal(settlementReads,readsBefore+1,'never retry a stalled bank request automatically')
     releaseSettlement()
     if(mobile)await reload.tap();else await reload.click()
     await section.getByText(empty,{exact:true}).waitFor()
     assert.equal(await section.getByRole('alert').count(),0)
     assert.equal(settlementReads,readsBefore+2)
     assert.equal(changes,0,'Read recovery must not submit or approve a settlement')
     assert.equal(page.url(),target)
     await evidence?.finish(page)
     console.log('PASS stalled bank settlement register recovers on refresh',path,locale,mobile?'mobile':'desktop')
     continue
    }
    await page.goto(target,{waitUntil:'domcontentloaded'})
    const report=page.locator('[data-provider-report-state]')
    const workspace=report.locator('xpath=ancestor::section[1]')
    const retryReport=report.getByRole('button',{name:retry,exact:true})
    const link=workspace.locator('a[href$="provider-transactions?export=net"]')
    const file=workspace.locator('input[type="file"]')
    const tap=target=>mobile?target.tap({timeout:15000}):target.click({timeout:15000})
    await link.waitFor({timeout:15000})
    await file.setInputFiles({name:'fixture.csv',mimeType:'text/csv',buffer:Buffer.from(source)})
    mode='partial'
    await tap(retryReport)
    await report.getByRole('alert').waitFor({timeout:15000})
    assert.equal(await report.getAttribute('data-provider-report-state'),'failed')
    assert.equal(await link.count(),0)
    assert.match(await file.inputValue(),/fixture\.csv$/)
    mode='ready'
    await tap(retryReport)
    await link.waitFor({timeout:15000})
    assert.equal(await report.getAttribute('data-provider-report-state'),'ready')
    assert.match(await file.inputValue(),/fixture\.csv$/)
    assert.equal(reportReads,before+3)
    assert.equal(page.url(),target)
    assert.equal(changes,0,'Read-only report retries must not import or register transactions')
    await evidence?.finish(page)
    console.log('PASS provider report partial response recovery',path,locale,mobile?'mobile':'desktop')
   }
  }finally{releaseSettlement();await ctx.close()}
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
