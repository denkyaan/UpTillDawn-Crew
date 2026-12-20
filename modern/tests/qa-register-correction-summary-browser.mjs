// Built candidate /sales or Administration Sales; synthetic cookies and loopback RPCs only.
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {chromium} from 'playwright'

const site='http://127.0.0.1:55335'
const db=process.env.UPT_UI_FIXTURE_DB_ORIGIN||'http://127.0.0.1:55321'
assert.ok(['http://127.0.0.1:55321','http://127.0.0.1:54321'].includes(db))
if(db.endsWith(':54321'))assert.equal(process.env.BOT_SUPABASE_URL,db)
const root=(process.env.QA_OFFICE_STATIC_ROOT||fileURLToPath(new URL('../dist',import.meta.url))).replace(/\/$/,'')
const uid='41c1d478-d738-4648-8824-f9ccf21ca701',event='d4e22682-f91f-4d6e-85ea-677123ef9161'
const workplace='c3da1df0-9ba7-4eaf-92d0-f050092c479c',foreign='e8b3b0ae-1d3b-4ccd-a23b-63823a16b239'
const receipt='e8b3b0ae-1d3b-4ccd-a23b-63823a16b239',caseId='25705707-da2e-4498-83be-2a54e5e6f3a4'
const rowId=n=>'f3500000-0000-4000-8000-'+String(n).padStart(12,'0')
const pageRows=(page=0)=>Array.from({length:10},(_,i)=>({caseId:rowId(page*10+i+1),receiptId:rowId(page*10+i+40),eventId:event,workplaceId:workplace,
 station:'merch',requestedAt:'2026-12-06T16:30:'+String(12-page).padStart(2,'0')+'.12345'+(9-i)+'+00:00',reason:'wrong_items'}))
const pagingWords={
 nl:['Oudere kassameldingen','Vorige pagina'],en:['Older register cases','Previous page'],
 fr:['Signalements de caisse antérieurs','Page précédente'],de:['Ältere Kassenmeldungen','Vorherige Seite'],
}
const detailWords={
 nl:['Recente meldingen','De meldingen zelf zijn niet bevestigd. Laad het rapport opnieuw.','Bonreferentie'],
 en:['Recent cases','The case details could not be confirmed. Reload the report.','Receipt reference'],
 fr:['Signalements récents','Les signalements n’ont pas pu être confirmés. Rechargez le rapport.','Référence du reçu'],
 de:['Neueste Meldungen','Die Meldungen konnten nicht bestätigt werden. Lade den Bericht erneut.','Belegreferenz'],
}
const expires=Math.floor(Date.now()/1000)+3600
const encode=x=>Buffer.from(JSON.stringify(x)).toString('base64url')
const actor={id:uid,email:'fixture@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[]}
const session={access_token:encode({alg:'HS256'})+'.'+encode({sub:uid,exp:expires,role:'authenticated',aal:'aal1'})+'.fixture',
 token_type:'bearer',refresh_token:'fixture-refresh',expires_at:expires,expires_in:3600,user:actor}
const salesEvent={id:event,name:'Fictieve verkoop',status:'completed',start_at:'2026-01-01T22:00:00Z'}
const zero={receiptCount:0,originalCashSalesCents:0,bookedCashCents:0,issuedHalfUnits:0,redeemedHalfUnits:0}
const merch={...zero,receiptCount:1,originalCashSalesCents:1238,bookedCashCents:1240}
const words={
 nl:['Open eigen kassarapport','Open kassacorrecties konden niet worden bevestigd.','Geen open kassacorrecties.','Opnieuw laden','Sluit rapport'],
 en:['Open own register report','Pending register corrections could not be confirmed.','No pending register corrections.','Reload','Close report'],
 fr:['Ouvrir le rapport de la caisse interne','Impossible de confirmer les corrections de caisse en attente.','Aucune correction de caisse en attente.','Recharger','Fermer le rapport'],
 de:['Internen Kassenbericht öffnen','Offene Kassenkorrekturen konnten nicht bestätigt werden.','Keine offenen Kassenkorrekturen.','Neu laden','Bericht schließen'],
}
const server=createServer(async(req,res)=>{
 const {pathname}=new URL(req.url,site)
 const file=pathname.startsWith('/assets/')||pathname.includes('.')?pathname:'/index.html'
 const types={js:'application/javascript',css:'text/css',html:'text/html',json:'application/json'}
 try{res.setHeader('content-type',types[file.split('.').at(-1)]||'application/octet-stream');res.end(await readFile(root+file))}
 catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(55335,'127.0.0.1',r))
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [locale,[open,unknown,empty,retry,close]] of Object.entries(words))for(const mobile of [false,true]){
  const admin=(locale==='nl'||locale==='fr')!==mobile
  const path=admin?'/sales':'/portals/administration/sales'
  const context=await browser.newContext({locale,viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'})
  try{
   const role=admin?'admin':'staff'
   const profile={id:uid,role,effective_role:role,approved:true,account_blocked:false,is_owner:false,full_name:'Fictieve medewerker',email:actor.email,verified_email:actor.email}
   const portal=[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]
   await context.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:site},
    {name:'uptilldawn-language',value:locale,url:site},{name:'uptilldawn-language-source',value:'account',url:site}])
   await context.routeWebSocket('**/*',ws=>ws.close())
   let mode='unknown'
   const reports=[],writes=[],pageRequests=[]
   await context.route('**/*',async r=>{
    const loc=new URL(r.request().url()),key=loc.pathname.split('/').at(-1),method=r.request().method()
    if(loc.origin===site&&!loc.pathname.startsWith('/api'))return r.continue()
    if(loc.origin!==db)return r.fulfill({status:404,body:'{}'})
    const headers={'access-control-allow-origin':site,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
    if(method==='OPTIONS')return r.fulfill({status:204,headers})
    if(!loc.pathname.includes('/rpc/')&&['POST','PATCH','DELETE'].includes(method))writes.push(key)
    let json=key==='upt_current_session_context'?[profile]:loc.pathname==='/auth/v1/user'?actor:
     key==='upt_can_manage_administration'?true:key==='upt_my_portal_assignments'?portal:key==='event_members'?[{event_id:event}]:
     key==='events'?[salesEvent]:key==='workplaces'?[{id:workplace,name:'Fictieve Merch',is_active:false,event_id:event}]:[]
    if(key==='sales_transactions')headers['content-range']='*/0'
    if(key==='upt_own_register_admin_report'){
     const scope=r.request().postDataJSON();reports.push(scope)
     const filtered=!!scope.p_workplace
     json={status:'confirmed',report:{source:'own-register-receipts',scope:filtered?'workplace':'event',eventId:event,
      workplaceId:filtered?workplace:null,workSessionId:null,...merch,outstandingHalfUnits:filtered?null:0,stations:{tokens:zero,bar:zero,merch}}}
     if(mode!=='unknown')json.correctionSummary={total:mode==='empty'?0:1,wrong_items:mode==='empty'?0:1,
      wrong_tender:0,duplicate_suspected:0,other_discrepancy:0}
     if(mode==='positive'||mode==='foreign_detail'||mode==='invalid_calendar')json.recentCorrections=[{caseId,receiptId:receipt,eventId:event,
       workplaceId:mode==='foreign_detail'?foreign:workplace,station:'merch',requestedAt:mode==='invalid_calendar'?'2026-02-29T16:30:12.123456+00:00':'2026-12-06T16:30:12.123456+00:00',reason:'wrong_items'}]
     if(mode==='misordered'||mode==='ordered'){
      const rows=pageRows()
      const bulk={...merch,receiptCount:22,originalCashSalesCents:1240}
      json.report={...json.report,...bulk,stations:{tokens:zero,bar:zero,merch:bulk}}
      json.correctionSummary={...json.correctionSummary,total:22,wrong_items:22}
      json.recentCorrections=mode==='ordered'?rows:[rows[1],rows[0],...rows.slice(2)]
     }
     if(mode==='empty')json.recentCorrections=[]
    }
    if(key==='upt_own_register_admin_review_page'){
     const scope=r.request().postDataJSON();pageRequests.push(scope)
     const [first,second]=[rowId(10),rowId(20)]
     assert.deepEqual(scope,{p_event:event,p_after_case:pageRequests.length===1?first:second,p_workplace:workplace})
     if(scope.p_after_case===first)json={eventId:event,workplaceId:workplace,afterCase:first,cases:pageRows(1),hasOlder:true}
     else return r.fulfill({status:503,headers,json:{code:'FIXTURE_UNAVAILABLE'}})
    }
    if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
    return r.fulfill({status:200,json,headers})
   })
   const page=await context.newPage()
   page.setDefaultTimeout(7500)
   const tap=target=>mobile?target.tap():target.click()
   const report=page.locator('[data-own-register-report]'),corrections=page.locator('[data-own-register-corrections]')
   const scoped=site+path+'?event='+event+'&workplace='+workplace
   await page.goto(scoped,{waitUntil:'domcontentloaded'})
   const openLink=report.getByRole('link',{name:open,exact:true})
   await openLink.waitFor()
   assert.deepEqual(reports,[],'no correction reads until the report is opened')
   await tap(openLink)
   await corrections.getByText(unknown,{exact:true}).waitFor()
   assert.deepEqual(reports,[{p_event:event,p_workplace:workplace}])
   assert.match(await report.textContent(),/12[.,]40/)
   assert.equal(new URL(page.url()).pathname,path)
   mode='positive'
   await tap(report.getByRole('button',{name:retry,exact:true}))
   await corrections.locator('[data-own-corrections-total]').waitFor()
   assert.equal(await corrections.locator('[data-own-corrections-total]').textContent(),'1')
   assert.equal(await corrections.locator('[data-own-correction-reason="wrong_items"]').textContent(),'1')
   assert.equal(await corrections.locator('[data-own-correction-reason="duplicate_suspected"]').textContent(),'0')
   assert.equal(await corrections.getByRole('button').count(),0)
   const [casesHeading,caseError,receiptLabel]=detailWords[locale]
   const caseRow=corrections.locator('[data-own-correction-case]')
   await corrections.getByRole('heading',{name:casesHeading,exact:true}).waitFor()
   assert.match(await caseRow.textContent(),new RegExp(receiptLabel))
   assert.equal(await caseRow.locator('code').textContent(),receipt)
   assert.equal(await caseRow.locator('time').getAttribute('datetime'),'2026-12-06T16:30:12.123456+00:00')
   mode='foreign_detail'
   await tap(report.getByRole('button',{name:retry,exact:true}))
   await corrections.getByText(caseError,{exact:true}).waitFor()
   assert.equal(await caseRow.count(),0,'wrong workplace case never displayed')
   assert.equal(await corrections.locator('[data-own-corrections-total]').textContent(),'1')
   assert.match(await report.textContent(),/12[.,]40/)
   assert.equal(new URL(page.url()).searchParams.get('workplace'),workplace)
   mode='invalid_calendar'
   await Promise.all([page.waitForEvent('framenavigated',{predicate:frame=>frame===page.mainFrame()}),
    tap(report.getByRole('button',{name:retry,exact:true}))])
   await corrections.getByText(caseError,{exact:true}).waitFor()
   assert.equal(await caseRow.count(),0,'impossible dates never show a correction')
   assert.equal(await corrections.locator('[data-own-corrections-total]').textContent(),'1')
   assert.match(await report.textContent(),/12[.,]40/)
   mode='misordered'
   await tap(report.getByRole('button',{name:retry,exact:true}))
   await corrections.getByText(caseError,{exact:true}).waitFor()
   assert.equal(await caseRow.count(),0,'unverified order never creates a pagination cursor')
   assert.equal(await corrections.getByRole('button').count(),0)
   assert.equal(await corrections.locator('[data-own-corrections-total]').textContent(),'22')
   assert.match(await report.textContent(),/12[.,]40/)
   mode='ordered'
   await tap(report.getByRole('button',{name:retry,exact:true}))
   await caseRow.nth(9).waitFor()
   assert.equal(await caseRow.count(),10)
   assert.equal(await corrections.getByRole('button').count(),1)
   const [olderLabel,previousLabel]=pagingWords[locale]
   const paging=corrections.locator('[data-own-correction-older]')
   const older=paging.getByRole('button',{name:olderLabel,exact:true})
   const previous=paging.getByRole('button',{name:previousLabel,exact:true})
   await tap(older)
   await paging.locator('[data-own-correction-case]').nth(9).waitFor()
   assert.equal(await caseRow.count(),20)
   await tap(older)
   await paging.locator('[data-own-correction-older-error]').waitFor()
   assert.equal(await caseRow.count(),20,'a failed request preserves confirmed rows')
   assert.equal(await previous.isEnabled(),true,'a failed older page must not strand the user')
   await tap(previous)
   assert.equal(await caseRow.count(),10)
   assert.equal(await paging.locator('[data-own-correction-older-error]').count(),0)
   assert.equal(pageRequests.length,2,'return to the first page does not repeat the failed request')
   assert.equal(new URL(page.url()).pathname,path)
   await tap(report.getByRole('link',{name:close,exact:true}))
   await openLink.waitFor()
   mode='empty'
   await tap(openLink)
   await corrections.getByText(empty,{exact:true}).waitFor()
   assert.deepEqual(reports,Array(7).fill({p_event:event,p_workplace:workplace}))
   await page.goto(scoped.replace(workplace,foreign)+'&registerReport=1',{waitUntil:'domcontentloaded'})
   await page.locator('[data-sales-report]').waitFor()
   assert.equal(await report.count(),0)
   assert.equal(reports.length,7,'foreign worksite cannot read any report')
   assert.deepEqual(writes,[])
   console.log(JSON.stringify({locale,mobile,portal:admin?'admin':'administration',unknown:true,positive:true,invalidCalendarRejected:true,confirmedEmpty:true,orderedCursorRecovered:true,writes:0}))
  }finally{await context.close()}
 }
}finally{await browser?.close();await new Promise(r=>server.close(r))}
