// Exact built Main candidate with synthetic signed roles and loopback RPCs only.
// No credentials, real records, payments or hosted mutations.
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {fileURLToPath} from 'node:url'
import {readFile} from 'node:fs/promises'
import {chromium} from 'playwright'
import {observedBrowserBundleEvidence} from '../tooling/chromium-source-evidence.mjs'
import {buildXlsx} from '../src/api/worker-xlsx.ts'
import {disposableMainRegisterProfile} from '../scripts/main-writable-release-profile.mjs'

const port=Number(process.env.UPT_SALES_SCOPE_BROWSER_PORT||55324)
assert.ok(Number.isInteger(port)&&port>=55324&&port<=55339)
const malformedScopeOnly=process.env.UPT_SALES_MALFORMED_SCOPE_ONLY==='1'
const malformedScopeBefore=process.env.UPT_SALES_MALFORMED_SCOPE_BEFORE==='1'
const verifyStall=process.env.UPT_SALES_STALLED_READS_ONLY==='1'
const verifyRoutedDrawer=process.env.UPT_ROUTED_DRAWER_PROBE==='1'
const verifyReceiptContinuity=process.env.UPT_SALES_RECEIPT_CONTINUITY_ONLY==='1'
const receiptContinuityBefore=process.env.UPT_SALES_RECEIPT_CONTINUITY_BEFORE==='1'
const verifyLedgerStall=process.env.UPT_SALES_LEDGER_READS_ONLY==='1'
const reproduceStall=verifyStall&&process.env.UPT_SALES_STALLED_READS_BEFORE==='1'
const origin='http://127.0.0.1:'+port
const packaged=process.env.UPT_SALES_PACKAGED_FIXTURE==='1'
if(packaged)assert.equal(process.env.BOT_SUPABASE_URL,'http://127.0.0.1:54321','DISPOSABLE_CI_DATABASE_REQUIRED')
// The packaged assets retain Main's configured database origin. Intercept
// that exact origin and seed its session namespace, without any real traffic.
const fixtureDb=process.env.UPT_UI_FIXTURE_DB_ORIGIN
if(verifyRoutedDrawer)assert.equal(fixtureDb,'http://127.0.0.1:54321','DISPOSABLE_DRAWER_FIXTURE_REQUIRED')
if(fixtureDb)assert.equal(fixtureDb,'http://127.0.0.1:54321','DISPOSABLE_FIXTURE_ORIGIN_REQUIRED')
const database=packaged?disposableMainRegisterProfile().buildEnv.VITE_SUPABASE_URL:fixtureDb||'http://127.0.0.1:55325'
const authCookie='sb-'+new URL(database).hostname.split('.')[0]+'-auth-token'
assert.notEqual(origin,database,'UI fixture and database stand-in must use separate origins')
const id='41c1d478-d738-4648-8824-f9ccf21ca701',eventId='d4e22682-f91f-4d6e-85ea-677123ef9161'
const archived='0bcf6112-51f7-4e98-b6e7-6e9a1f2cfa0d',expires=Math.floor(Date.now()/1000)+3600
const actor={id,email:'head@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const profile={id,role:'admin',effective_role:'admin',approved:true,account_blocked:false,is_owner:false,full_name:'Fictieve beheerder',email:actor.email,verified_email:actor.email}
const encode=o=>Buffer.from(JSON.stringify(o)).toString('base64url')
const session={access_token:encode({alg:'HS256'})+'.'+encode({sub:id,exp:expires,role:'authenticated',aal:'aal1'})+'.fixture',
 token_type:'bearer',refresh_token:'fixture-refresh',expires_at:expires,expires_in:3600,user:actor}
const root=process.env.QA_OFFICE_STATIC_ROOT||fileURLToPath(new URL('../dist',import.meta.url))
const downloadRequests=[]
const server=createServer(async(req,res)=>{
 const {pathname,searchParams}=new URL(req.url,origin)
 if(pathname===salesExportPath){
  const supplied=[...searchParams.entries()]
  downloadRequests.push(supplied)
  if(req.method!=='GET'||JSON.stringify(supplied)!==JSON.stringify([['event',eventId],['workplace',workplace]])){
   res.statusCode=400;res.end();return
  }
  res.setHeader('content-type','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  res.setHeader('content-disposition','attachment; filename="synthetic-workplace.xlsx"')
  res.end(exportBytes);return
 }
 const file=pathname.startsWith('/assets/')||pathname.includes('.')?pathname:'/index.html'
 const types={js:'application/javascript',css:'text/css',html:'text/html',json:'application/json'}
 try{res.setHeader('content-type',types[file.split('.').at(-1)]||'application/octet-stream');res.end(await readFile(root+file))}
 catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(port,"127.0.0.1",r))
const authz=[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]
const event={id:eventId,name:'Synthetic visible event',status:'draft',start_at:'2034-01-03T19:00:00Z'}
const workplace='84359cfb-67c5-4579-8994-efc8b7b589c8'
const recordedAt='2034-01-03T23:30:09Z'
const receiptRef='7b20851b-3560-4924-831c-cb6815bf3ab1',caseRef='fc108939-d9a4-4a81-acaa-6e2958d0d220'
const reviewRows=Array.from({length:22},(_,i)=>({
 caseId:'fc108939-d9a4-4a81-acaa-'+String(i+1).padStart(12,'0'),
 receiptId:'7b20851b-3560-4924-831c-'+String(i+1).padStart(12,'0'),
 eventId,workplaceId:workplace,station:'merch',
 requestedAt:new Date(Date.parse(recordedAt)-i*60000).toISOString(),reason:'wrong_items',
}))
const reviewPaging={
 nl:['Oudere kassameldingen','Vorige pagina'],
 en:['Older register cases','Previous page'],
 fr:['Signalements de caisse antérieurs','Page précédente'],
 de:['Ältere Kassenmeldungen','Vorherige Seite'],
}
const closureButton={nl:'Afsluiten zonder correctie',en:'Close without adjustment',fr:'Clôturer sans correction',de:'Ohne Korrektur abschließen'}
const reviewOpen={nl:'Deze melding staat open voor handmatige controle.',en:'This case is open for manual review.',
 fr:'Ce signalement reste ouvert pour vérification manuelle.',de:'Diese Meldung ist zur manuellen Prüfung offen.'}
const closedTime='2034-01-04T01:03:04Z'
const lookupText={nl:'Bon opzoeken',en:'Find receipt',fr:'Rechercher le reçu',de:'Beleg suchen'}
const receiptLoadWords={
 nl:['Kassabon kon tijdelijk niet worden geladen.','Bon opnieuw laden'],
 en:['The receipt could not be loaded.','Reload receipt'],
 fr:['Impossible de charger le reçu pour le moment.','Recharger le reçu'],
 de:['Der Beleg konnte vorübergehend nicht geladen werden.','Beleg neu laden'],
}
const words={
 nl:['Deze werkplek is niet beschikbaar voor dit evenement.','Werkplekken konden tijdelijk niet worden geladen.','Opnieuw proberen','Open het volledige evenement','Verkopen konden tijdelijk niet volledig worden geladen. Er wordt geen totaal getoond.','Geen transacties in de bestaande verkoopregistratie voor dit overzicht.','Prijslijst invoeren','Eén product en prijs per regel, bijvoorbeeld Cola: €3,00.','Prijslijstbestand','Kies een foto, PDF, Office-bestand, CSV of tekstbestand.'],
 en:['This workplace is not available for this event.','Workplaces could not be loaded.','Try again','Open the entire event','Sales could not be loaded in full. No total is shown.','No existing sales records in this view.','Enter a price list','Use one product and price per line, for example Cola: €3.00.','Price list file','Choose a photo, PDF, Office file, CSV or text file.'],
 fr:['Ce poste n’est pas disponible pour cet événement.','Impossible de charger les postes pour le moment.','Réessayer','Ouvrir l’événement entier','Impossible de charger toutes les ventes. Aucun total n’est affiché.','Aucune transaction du registre de ventes existant dans cette vue.','Saisir une liste de prix','Indiquez un produit et un prix par ligne, par exemple Cola : 3,00 €.','Fichier de liste de prix','Choisissez une photo, un PDF, un fichier Office, un CSV ou un fichier texte.'],
 de:['Dieser Arbeitsplatz ist für die Veranstaltung nicht verfügbar.','Arbeitsplätze konnten vorübergehend nicht geladen werden.','Erneut versuchen','Gesamte Veranstaltung öffnen','Verkäufe konnten nicht vollständig geladen werden. Es wird keine Summe angezeigt.','Keine Transaktionen der bestehenden Verkaufserfassung in dieser Ansicht.','Preisliste eingeben','Gib pro Zeile ein Produkt mit Preis ein, zum Beispiel Cola: 3,00 €.','Preislistendatei','Wähle ein Foto, eine PDF-, Office-, CSV- oder Textdatei.'],
}
const priceCopy={
 nl:['Prijslijsten konden niet volledig worden geladen.','Bestand tijdelijk niet beschikbaar.','Prijslijsten opnieuw laden','Openen'],
 en:['Price lists could not be loaded in full.','File temporarily unavailable.','Reload price lists','Open'],
 fr:['Impossible de charger toutes les listes de prix.','Fichier temporairement indisponible.','Recharger les listes de prix','Ouvrir'],
 de:['Preislisten konnten nicht vollständig geladen werden.','Datei vorübergehend nicht verfügbar.','Preislisten neu laden','Öffnen'],
}
const pricePath=id+'/document/price.txt'
const priceDoc={id:'6db1928e-e824-41bc-947b-9f4ad8bd59f8',event_id:eventId,workplace_id:workplace,kind:'technical',
 is_active:true,title:'Prijslijst · Merch',file_name:'fixture-price.txt',storage_path:pricePath,created_at:event.start_at}
const salesChrome={
 nl:['Verkopen','Inkomsten','Categorie','Omschrijving','Werkplek','Betaling','Bedrag','1 transactie','0 transacties','Contant','Open het gekozen evenement zonder werkplekfilter.'],
 en:['Sales','Income','Category','Description','Workplace','Payment','Amount','1 transaction','0 transactions','Cash','Open the selected event without a workplace filter.'],
 fr:['Ventes','Recettes','Catégorie','Description','Poste','Paiement','Montant','1 transaction','0 transactions','Espèces','Ouvre l’événement sélectionné sans filtrer par poste.'],
 de:['Verkäufe','Einnahmen','Kategorie','Beschreibung','Arbeitsplatz','Zahlung','Betrag','1 Transaktion','0 Transaktionen','Bar','Öffnet die ausgewählte Veranstaltung ohne Arbeitsplatzfilter.'],
}
const exportWorkplaceCopy={
 nl:'Deze werkplek exporteren (Excel)',en:'Export this workplace (Excel)',
 fr:'Exporter ce poste (Excel)',de:'Diesen Arbeitsplatz exportieren (Excel)',
}
const refundOnly=process.env.UPT_SALES_REFUNDS_BROWSER_ONLY==='1'
const closeoutSurface=process.env.UPT_CASH_CLOSEOUT_SURFACE
if(closeoutSurface)assert.ok(['off','on'].includes(closeoutSurface))
const cashShift='b7a56c67-db13-46a9-9d40-948b28a5c19d'

const refundTitles={
 nl:['Bruto verkoop vóór terugbetalingen','Terugbetaald via cash','Terugbetaald via kaart'],
 en:['Gross sales before refunds','Refunded in cash','Refunded by card'],
 fr:['Ventes brutes avant remboursements','Remboursé en espèces','Remboursé par carte'],
 de:['Bruttoumsatz vor Erstattungen','Bar erstattet','Per Karte erstattet'],
}
const exportOnly=process.env.UPT_SALES_EXPORT_BROWSER_ONLY==='1'
const salesExportPath='/api/uptilldawn/sales-export'
const exportBytes=Buffer.from(buildXlsx([{name:'Synthetic register',rows:[['Selected workplace',workplace]]}]))
const cashReload={nl:'Opnieuw laden',en:'Reload',fr:'Recharger',de:'Neu laden'}
const reportCopy={
 nl:['Open eigen kassarapport','De eigen kassa is hier niet actief.','Rapport niet bevestigd.','Nog in omloop'],
 en:['Open own register report','The own register is not active here.','Report not confirmed.','Still outstanding'],
 fr:['Ouvrir le rapport de la caisse interne','La caisse interne n’est pas active ici.','Rapport non confirmé.','Encore en circulation'],
 de:['Internen Kassenbericht öffnen','Die interne Kasse ist hier nicht aktiv.','Bericht nicht bestätigt.','Noch im Umlauf'],
}
const values=(receiptCount,originalCashSalesCents,bookedCashCents,issuedHalfUnits,redeemedHalfUnits)=>
 ({receiptCount,originalCashSalesCents,bookedCashCents,issuedHalfUnits,redeemedHalfUnits})
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 const sourceEvidence=process.env.UPT_LOCAL_ROUTE_SOURCE_MAP==='all'?(()=>{
  assert.ok(verifyStall&&!reproduceStall&&!packaged&&fixtureDb==='http://127.0.0.1:54321',
   'MAPPED_SALES_EVIDENCE_REQUIRES_READ_ONLY_LOOPBACK_STALL_FIXTURE')
  return observedBrowserBundleEvidence({
   root:fileURLToPath(new URL('../..',import.meta.url)),dist:root,origin,fixture:'sales-report-recovery',
  })
 })():null
 let checked=0
 const only=process.env.UPT_SALES_SCOPE_BROWSER_LOCALE
 if(only)assert.ok(Object.hasOwn(words,only))
 for(const [locale,[badScope,scopeError,retry,allEvent,salesError,empty,textLabel,textHelp,fileLabel,fileHelp]] of Object.entries(words)){
  if(only&&only!==locale||malformedScopeBefore&&locale!=='nl')continue
  for(const mobile of [false,true]){
   if(malformedScopeBefore&&mobile)continue
   const ctx=await browser.newContext({locale:locale==='en'?'en-IE':locale+'-BE',serviceWorkers:'block',timezoneId:mobile?'Asia/Tokyo':'America/New_York',
    viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
   try{
    await ctx.addCookies([{name:authCookie,value:'base64-'+encode(session),url:origin},
     {name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
    await ctx.routeWebSocket('**/*',ws=>ws.close())
    let closeMode=false,reviewClosed=false,closureWrites=[],olderReads=[],reviewWrites=[],reviewPending=false,receiptReads=[],receiptMode='exact',outage='',salesReads=[],documentReads=0,writes=[],registerReads=[],reportMode='inactive',priceMode='empty',priceReads=[],signReads=[],opened=[]
    let closeoutReads=[],closeoutStored=null
    let changedReceipt=false
    const held=[]; const dw='f0000000-0000-4000-8000-000000000022'; let modeDrawer, drawerOps, savedDrawer
    const stall=r=>new Promise(resolve=>held.push(async()=>{await r.abort().catch(()=>{});resolve()}))
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS',
      'access-control-expose-headers':'Content-Range, Retry-After','retry-after':'0'}
    await ctx.route('**/*',async r=>{
     const url=new URL(r.request().url()),method=r.request().method(),key=url.pathname.split('/').at(-1)
     if(url.origin===origin&&!url.pathname.startsWith('/api'))return r.continue()
     if(url.origin!==database)return r.fulfill({status:404,body:'{}'})
     if(method==='OPTIONS')return r.fulfill({status:204,headers})
     if(url.pathname==='/storage/v1/object/sign/work-media'){
      const input=r.request().postDataJSON();signReads.push(input.paths)
      const signedURL='/object/sign/work-media/'+pricePath+'?token=fixture-only'
      return r.fulfill({status:200,json:[{path:pricePath,signedURL:priceMode==='ready'?signedURL:null,error:priceMode==='ready'?null:'unavailable'}],headers})
     }
     if(url.pathname==='/storage/v1/object/sign/work-media/'+pricePath){
      opened.push(url.searchParams.get('token'))
      return r.fulfill({status:200,body:'Fixture price list: Cola 3.00',headers:{...headers,'content-type':'text/plain'}})
     }
     if((method==='POST'||method==='PATCH'||method==='DELETE')&&!url.pathname.includes('/rpc/'))writes.push(key)

     if(verifyRoutedDrawer&&['upt_own_register_admin_drawer_windows','upt_own_register_admin_drawer_count'].includes(key)){
      const input=r.request().postDataJSON(); assert.equal(input.p_event,eventId); assert.equal(input.p_workplace,workplace)
      const reply=json=>r.fulfill({status:200,json,headers})
      const window={id:dw,workplaceId:workplace,station:'merch',startsAt:'2034-01-03T19:00:00Z',endsAt:'2034-01-04T00:00:00Z'}
      if(key.endsWith('_windows')){
       drawerOps.push('list')
       return reply({status:'listed',eventId,workplaceId:workplace,windows:[window],hasOrphans:false,desks:[{workplaceId:workplace,station:'merch'}]})
      }
      assert.equal(input.p_window,dw); assert.equal(input.p_station,'merch'); drawerOps.push(input.p_command)
      const base={eventId,workplaceId:workplace,drawerWindowId:dw,station:'merch',receiptCount:2,bookedCents:450}
      if(input.p_command==='preview')return modeDrawer==='preview'?stall(r):reply(savedDrawer??{...base,status:'ready',fingerprint:'a'.repeat(64)})
      assert.equal(input.p_command,'confirm');assert.equal(input.p_fingerprint,'a'.repeat(64));assert.equal(input.p_confirmed,true)
      savedDrawer={...base,status:'confirmed',requestId:input.p_request,confirmedAt:recordedAt,openingCents:input.p_opening,countedCents:input.p_counted,
       differenceCents:input.p_counted-input.p_opening-450}
      return stall(r)
     }
     if(key==='upt_own_register_admin_closeout_candidate'){
      const input=r.request().postDataJSON()
      closeoutReads.push(input)
      const shared={eventId,workplaceId:workplace,station:'merch',scheduledShiftId:cashShift}
      if(input.p_command==='scope')return r.fulfill({status:200,json:shared,headers})
      if(input.p_command==='read')return r.fulfill({status:200,json:closeoutStored,headers})
      if(input.p_command==='preview')return r.fulfill({status:200,json:{...shared,status:'confirmed',
        attributedBookedCashCents:2235,attributedReceiptCount:1,fingerprint:'b'.repeat(64)},headers})
      closeoutStored={...shared,status:'confirmed',requestId:input.p_request,bookedCashCents:2235,openingCents:input.p_opening,
       countedCents:input.p_counted,differenceCents:input.p_counted-input.p_opening-2235,receiptCount:1,confirmedAt:recordedAt}
      return r.fulfill({status:200,json:closeoutStored,headers})
     }
     if(key==='upt_own_register_admin_review_page'){
      const input=r.request().postDataJSON();olderReads.push(input)
      assert.equal(input.p_event,eventId);assert.equal(input.p_workplace,workplace)
      const ix=reviewRows.findIndex(row=>row.caseId===input.p_after_case)
      assert.ok(ix===9||ix===19)
      const rows=reviewRows.slice(ix+1,ix+11)
      const cases=olderReads.length===1?rows.map(row=>({...row,workplaceId:archived})):rows
      return r.fulfill({status:200,json:{eventId,workplaceId:workplace,afterCase:input.p_after_case,cases,hasOlder:ix===9},headers})
     }
     if(key==='upt_own_register_admin_request_review'){
      const input=r.request().postDataJSON();reviewWrites.push(input)
      assert.match(input.p_request,/^[a-f0-9-]{36}$/)
      assert.deepEqual(input,{p_event:eventId,p_workplace:workplace,p_receipt:receiptRef,p_request:input.p_request,
       p_reason:'wrong_items',p_confirmed:true})
      if(mobile||reviewWrites.length>1)reviewPending=true
      if(reviewWrites.length===1)return r.fulfill({status:503,json:{message:'unconfirmed fixture'},headers})
      assert.equal(reviewWrites.length,2,'no third submission')
      return r.fulfill({status:200,json:{eventId,workplaceId:workplace,receiptId:receiptRef,caseId:caseRef,
       requestedAt:recordedAt,reason:'wrong_items',station:'merch',status:'awaiting-manual-review'},headers})
     }
     if(key==='upt_own_register_admin_close_review'){
      const input=r.request().postDataJSON();closureWrites.push(input)
      assert.deepEqual(input,{p_event:eventId,p_workplace:workplace,p_receipt:receiptRef,p_confirmed:true})
      if(mobile||closureWrites.length===2)reviewClosed=true
      if(closureWrites.length===1)return r.fulfill({status:503,json:{message:'unconfirmed fixture'},headers})
      assert.equal(closureWrites.length,2,'no third closure attempt')
      return r.fulfill({status:200,json:{eventId,workplaceId:workplace,receiptId:receiptRef,station:'merch',
       recordedAt,originalCents:1238,cashCents:1240,issuedVouchers:0,redeemedHalfUnits:0,lines:[{label:'Original Shirt',quantity:1,unit:1238}],cup:null,correctionReason:'wrong_items',
       reviewClosedAt:closedTime,canCloseReview:false},headers})
     }
     if(key==='upt_own_register_admin_receipt'){
      const input=r.request().postDataJSON();receiptReads.push(input)
      const receiptId=reportMode==='many-cases'?reviewRows[10].receiptId:receiptRef
      assert.deepEqual(input,{p_event:eventId,p_workplace:workplace,p_receipt:receiptId})
      if(receiptMode==='stall')return stall(r)
      if(receiptMode==='down')return r.fulfill({status:503,json:{message:'receipt test outage'},headers})
      if(receiptMode==='absent')return r.fulfill({status:200,json:null,headers})
      const receipt={eventId,workplaceId:receiptMode==='wrong-place'?archived:workplace,receiptId,station:'merch',
       recordedAt,originalCents:1238,cashCents:1240,issuedVouchers:0,redeemedHalfUnits:0,lines:[{label:changedReceipt?'Different Shirt':'Original Shirt',quantity:1,unit:1238}],cup:null,correctionReason:receiptMode==='unrecorded'&&!reviewPending?null:'wrong_items',
       reviewClosedAt:closeMode&&reviewClosed?closedTime:null,canCloseReview:closeMode&&!reviewClosed}
      return r.fulfill({status:200,json:receipt,headers})
     }
     if(key==='upt_own_register_admin_report'){
      const input=r.request().postDataJSON()
      registerReads.push(input)
      assert.equal(input.p_event,eventId)
      assert.ok(input.p_workplace===null||input.p_workplace===workplace)
      if(reportMode==='stall')return stall(r)
      if(reportMode==='inactive')return r.fulfill({status:200,json:{status:'not_active'},headers})
      const scoped=input.p_workplace!==null,empty=values(0,0,0,0,0),merch=reportMode==='many-cases'?values(22,1238,1240,0,0):reportMode==='cash-changed'?values(2,1338,1340,0,0):reportMode==='invalid-money'?values(1,1238,1500,0,0):values(1,1238,1240,0,0)
      const own=reportMode==='bar-only'?values(1,0,0,0,8):merch
      const report={source:'own-register-receipts',scope:scoped?'workplace':'event',
       eventId:reportMode==='wrong-event'?archived:eventId,workplaceId:input.p_workplace,workSessionId:null,
       ...(scoped?own:values(3,2238,2240,10,8)),outstandingHalfUnits:scoped||reportMode==='paper-mismatch'?null:2,
       ...(!scoped&&reportMode==='paper-mismatch'?{paperBalance:{state:'review',recordedIssuedVouchers:6,legacyCollectedVouchers:1}}:{}),
       stations:{tokens:scoped?empty:values(1,1000,1000,10,0),bar:scoped&&reportMode!=='bar-only'?empty:values(1,0,0,0,8),merch:reportMode==='bar-only'?empty:merch},
      }
      const corrections=reportMode==='pending'?
       {correctionSummary:{total:1,wrong_items:1,wrong_tender:0,duplicate_suspected:0,other_discrepancy:0},
        recentCorrections:[{caseId:caseRef,eventId,workplaceId:workplace,receiptId:receiptRef,station:'merch',requestedAt:recordedAt,reason:'wrong_items'}]}:reportMode==='many-cases'?
       {correctionSummary:{total:22,wrong_items:22,wrong_tender:0,duplicate_suspected:0,other_discrepancy:0},recentCorrections:reviewRows.slice(0,10)}:{}
      return r.fulfill({status:200,json:{status:'confirmed',report,...corrections},headers})
     }
     const body=key==='upt_current_session_context'?[profile]:url.pathname==='/auth/v1/user'?actor:
      ['upt_is_admin','upt_is_approved','upt_can_manage_administration'].includes(key)?true:
      key==='upt_my_portal_assignments'?authz:key==='event_members'?[{event_id:eventId}]:
      key==='events'?[event]:key==='workplaces'?[{id:workplace,name:'Merch',is_active:true}]:[]
     if(key==='event_documents'){
      documentReads++
      priceReads.push([url.searchParams.get('event_id'),url.searchParams.get('workplace_id')])
      if(priceMode==='db-down')return r.fulfill({status:503,json:{message:'fixture unavailable'},headers})
      const doc=priceMode==='wrong-event'?{...priceDoc,event_id:archived}:priceDoc
      return r.fulfill({status:200,json:priceMode==='empty'?[]:[doc],headers:{...headers,'content-range':priceMode==='empty'?'*/0':'0-0/1'}})
     }
     if(key==='sales_transactions')salesReads.push([url.searchParams.get('event_id'),url.searchParams.get('workplace_id')])
     if(malformedScopeOnly&&key==='workplaces'&&url.searchParams.get('event_id')==='eq.'+eventId){
      if(outage==='null-workplace-scope')return r.fulfill({status:200,json:null,headers})
      if(outage==='malformed-workplace-scope')return r.fulfill({status:200,json:[{id:workplace,name:'Merch',is_active:true},null],headers})
      if(outage==='empty-workplace-scope')return r.fulfill({status:200,json:[],headers})
     }
     if(verifyLedgerStall&&outage==='held-'+key&&['sales_transactions','workplaces'].includes(key)&&url.searchParams.get('event_id')==='eq.'+eventId)return stall(r)
     if(verifyLedgerStall&&key==='sales_transactions'&&['held-later-ledger','complete-later-ledger'].includes(outage)){
      assert.equal(url.searchParams.get('event_id'),'eq.'+eventId)
      assert.equal(url.searchParams.get('workplace_id'),'eq.'+workplace)
      const later=Number(url.searchParams.get('offset'))===1000
      if(later&&outage==='held-later-ledger')return stall(r)
      const rows=Array.from({length:later?1:1000},(_,i)=>({id:'ledger-fixture-'+(later?1000:i),event_id:eventId,workplace_id:workplace,
       product_name:'Fixture paged sale',created_at:recordedAt,transaction_type:'sale',sale_category:'merch',payment_method:'cash',quantity:1,unit_price_cents:100,total_cents:100}))
      return r.fulfill({status:200,json:rows,headers:{...headers,'content-range':later?'1000-1000/1001':'0-999/1001'}})
     }

     if(outage==='events'&&key==='events'||outage==='places'&&key==='workplaces'||outage==='sales'&&key==='sales_transactions'){
      return r.fulfill({status:503,json:{code:'PGRST000',message:'fixture unavailable'},headers})
     }
     if(key==='sales_transactions'&&outage==='refunds'){
      const fixture={event_id:eventId,workplace_id:workplace,created_at:recordedAt,sale_category:'merch',quantity:1}
      const ledger=[['sale','cash',1238],['refund','cash',200],['refund','card',50]]
      return r.fulfill({status:200,json:ledger.map(([type,method,cents],i)=>({...fixture,id:'refund-fixture-'+i,
       product_name:'Fixture '+type,transaction_type:type,payment_method:method,total_cents:cents,unit_price_cents:cents})),
       headers:{...headers,'content-range':'0-2/3'}})
     }
     if(key==='sales_transactions'&&['bad-sale','good-sale','wrong-post','missing-count','inconsistent-count'].includes(outage)){
      return r.fulfill({status:200,json:[{id:'proof-row',event_id:eventId,workplace_id:outage==='wrong-post'?archived:workplace,
       product_name:'Fixture exact sale',created_at:recordedAt,transaction_type:'sale',sale_category:'merch',
       payment_method:'cash',quantity:2,unit_price_cents:619,total_cents:outage==='bad-sale'?null:'1238'}],
       headers:outage==='missing-count'?headers:{...headers,'content-range':outage==='inconsistent-count'?'0-0/2':'0-0/1'}})
     }
     const single=(r.request().headers().accept||'').includes('application/vnd.pgrst.object')
     return r.fulfill({status:200,json:single&&Array.isArray(body)?body[0]??null:body,
      headers:key==='sales_transactions'?{...headers,'content-range':'*/0'}:headers})
    })
    const page=await ctx.newPage()
    page.setDefaultTimeout(7500)
    await sourceEvidence?.start(page)
    if(verifyRoutedDrawer)await page.addInitScript(()=>{const run=window.setTimeout.bind(window);window.setTimeout=(fn,n,...args)=>run(fn,[7000,12000].includes(n)?1100:n,...args)})
    const go=url=>page.goto(url,{waitUntil:'domcontentloaded'})
    const click=control=>mobile?control.tap():control.click()
    for(const portal of ['/sales','/portals/administration/sales']){
     const caseProgress=stage=>console.log('LOCAL_SALES_CASE',locale,mobile?'mobile':'desktop',
      portal==='/sales'?'admin':'office',stage)
     caseProgress('start')
     const base=origin+portal+'?event='+eventId
     const blocked=base+'&workplace='+archived
     const scoped=base+'&workplace='+workplace
     salesReads=[];documentReads=0;outage=''

     if(verifyReceiptContinuity){
      reportMode='confirmed';receiptMode='unrecorded';reviewPending=false;reviewWrites=[];changedReceipt=false
      const path=scoped+'&registerReport=1&receipt='+receiptRef
      await go(path)
      const intake=page.locator('[data-own-review-intake]')
      await intake.locator('select').selectOption('wrong_items')
      await click(intake.getByRole('checkbox'))
      await click(intake.getByRole('button'))
      await intake.locator('[data-own-review-unknown]').waitFor()
      changedReceipt=true;reviewPending=true
      const before=receiptReads.length
      await click(intake.getByRole('button'))
      if(receiptContinuityBefore){
       await page.locator('[data-own-review-recorded]').waitFor()
       console.log('REPRO: a different item on the same receipt is treated as a confirmed review')
      }else{
       await intake.locator('[data-own-review-unknown]').waitFor()
       assert.equal(await page.locator('[data-own-review-recorded]').count(),0)
       assert.equal(reviewWrites.length,1)
       assert.equal(receiptReads.length,before+1)
       changedReceipt=false
       await click(intake.getByRole('button'))
       await page.locator('[data-own-review-recorded]').waitFor()
       assert.equal(reviewWrites.length,1)
       assert.equal(receiptReads.length,before+2)
       assert.equal(page.url(),path)
      }
      checked++
      continue
     }
     if(verifyRoutedDrawer){
      modeDrawer='';drawerOps=[];savedDrawer=null
      await go(scoped+'&registerReport=1')
      const pane=page.locator('[data-ordinary-drawer-closeout]')
      await pane.waitFor()
      await click(pane.getByRole('button').first())
      await pane.getByRole('combobox').first().selectOption(dw)
      const check=pane.getByRole('button').nth(1)
      modeDrawer='preview'
      await click(check);await pane.getByRole('alert').waitFor({timeout:3000});assert.equal(await check.isEnabled(),true)
      modeDrawer=''
      await click(check)
      const amounts=pane.locator('input[inputmode=decimal]')
      await amounts.nth(0).fill('10');await amounts.nth(1).fill('14,50')
      await pane.getByRole('checkbox').check()
      const confirm=pane.locator('fieldset button')
      await click(confirm);await pane.getByRole('alert').waitFor({timeout:3000});assert.equal(await confirm.count(),0)
      await click(check);await pane.locator('[role=status] h3').waitFor()
      assert.deepEqual(drawerOps,['list','preview','preview','confirm','preview'])
      assert.equal(savedDrawer.differenceCents,0);assert.equal(page.url(),scoped+'&registerReport=1')
      await Promise.all(held.splice(0).map(stop=>stop())); assert.deepEqual(writes,[])
      checked++;console.log('PASS routed drawer resumes without replay',locale,mobile?'mobile':'desktop',portal)
      continue
     }
     if(malformedScopeOnly){
      if(malformedScopeBefore){
       outage='null-workplace-scope'
       await go(scoped)
       await page.getByText(badScope,{exact:false}).waitFor()
       assert.equal(await page.getByText(scopeError,{exact:false}).count(),0)
       console.log('REPRO a missing workplace response is falsely presented as a verified scope rejection')
       break
      }
      for(const check of ['null-workplace-scope','malformed-workplace-scope']){
       outage=check
       const ledgerBefore=salesReads.length,docsBefore=documentReads
       await go(scoped)
       await page.getByRole('alert').getByText(scopeError,{exact:false}).waitFor()
       assert.equal(await page.getByText(badScope,{exact:true}).count(),0)
       assert.equal(await page.locator('[data-sales-transaction-count]').count(),0)
       assert.equal(salesReads.length,ledgerBefore)
       assert.equal(documentReads,docsBefore)
       outage=''
       await click(page.getByRole('link',{name:retry,exact:true}))
       await page.getByText(empty,{exact:true}).waitFor()
       assert.equal(page.url(),scoped)
       assert.deepEqual(salesReads.at(-1),['eq.'+eventId,'eq.'+workplace])
      }
      outage='empty-workplace-scope'
      const ledgerBefore=salesReads.length
      await go(scoped)
      await page.getByText(badScope,{exact:false}).waitFor()
      assert.equal(await page.getByText(scopeError,{exact:true}).count(),0)
      assert.equal(salesReads.length,ledgerBefore)
      assert.deepEqual(writes,[])
      console.log('PASS unavailable vs confirmed empty sales workplace and scoped retry',portal,locale,mobile?'mobile':'desktop')
      checked++
      continue
     }
     if(verifyLedgerStall){
      for(const check of ['workplaces','sales_transactions']){
       outage='held-'+check
       const ledgerReadsBefore=salesReads.length
       const priceReadsBefore=documentReads
       await go(scoped)
       for(let i=0;!held.length&&i<120;i++)await new Promise(r=>setTimeout(r,25))
       assert.ok(held.length)
       await page.locator('[data-sales-report]').waitFor()
       const warning=page.getByRole('alert').getByText(check==='workplaces'?scopeError:salesError,{exact:false})
       await warning.waitFor()
       assert.equal(await page.locator('[data-sales-transaction-count]').count(),0)
       assert.equal(await page.getByText(empty,{exact:true}).count(),0)
       if(check==='workplaces'){
        assert.equal(salesReads.length,ledgerReadsBefore)
        assert.equal(documentReads,priceReadsBefore)
       }else{
        assert.deepEqual(salesReads.at(-1),['eq.'+eventId,'eq.'+workplace])
        assert.ok(documentReads>priceReadsBefore)
       }
       outage=''
       await click(page.getByRole('link',{name:retry,exact:true}))
       await page.getByText(empty,{exact:true}).waitFor()
       assert.equal(page.url(),scoped)
       assert.deepEqual(salesReads.at(-1),['eq.'+eventId,'eq.'+workplace])
       await Promise.all(held.splice(0).map(stop=>stop()))
       assert.deepEqual(writes,[])
       assert.deepEqual(reviewWrites,[])
       assert.deepEqual(closureWrites,[])
       console.log('PASS held legacy sales read preserves scope, totals warning and local retry',check,portal,locale,mobile?'mobile':'desktop')
      }
      if(locale==='nl'&&!mobile&&portal==='/sales'){
       outage='held-later-ledger'
       await go(scoped)
       for(let i=0;!held.length&&i<120;i++)await new Promise(r=>setTimeout(r,25))
       assert.ok(held.length)
       const warning=page.getByRole('alert').getByText(salesError,{exact:false})
       await warning.waitFor()
       await page.getByText('Fixture paged sale × 1',{exact:true}).first().waitFor()
       assert.equal(await page.locator('[data-legacy-amount="gross"]').count(),0)
       assert.equal(await page.locator('[data-sales-transaction-count]').count(),0)
       outage='complete-later-ledger'
       await click(page.getByRole('link',{name:retry,exact:true}))
       await page.locator('[data-legacy-amount="gross"]').waitFor()
       assert.equal(page.url(),scoped)
       assert.deepEqual(writes,[])
       await Promise.all(held.splice(0).map(stop=>stop()))
       console.log('PASS timed-out later ledger page keeps valid rows without an invented total')
      }
      checked++
      continue
     }
     if(verifyStall){
      for(const check of ['report','receipt']){
       reportMode=check==='report'?'stall':'confirmed'
       receiptMode=check==='receipt'?'stall':'exact'
       const target=scoped+'&registerReport=1&receipt='+receiptRef
       await go(target)
       for(let i=0;!held.length&&i<480;i++)await new Promise(r=>setTimeout(r,25))
       assert.ok(held.length)
       const wrapper=page.locator('[data-sales-report]')
       const panel=page.locator('[data-own-register-report]')
       const receipt=panel.locator('[data-own-register-receipt]')
       const confirmed=receipt.locator('[data-own-register-receipt-confirmed]')
       if(reproduceStall){
        await assert.rejects(wrapper.waitFor({timeout:4200}),{name:'TimeoutError'})
       }else{
        await wrapper.waitFor({timeout:5500})
        if(check==='report'){
         await panel.getByText(reportCopy[locale][2],{exact:true}).waitFor()
         assert.equal(await panel.locator('dd').count(),0)
        }else{
         await panel.locator('dd').first().waitFor()
         await receipt.getByText(receiptLoadWords[locale][0],{exact:true}).waitFor()
         assert.equal(await confirmed.count(),0)
        }
        reportMode='confirmed';receiptMode='exact'
        const reload=check==='receipt'?receipt.getByRole('button',{name:receiptLoadWords[locale][1],exact:true})
         :panel.getByRole('button',{name:cashReload[locale],exact:true})
        await click(reload)
        await confirmed.waitFor()
        assert.equal(page.url(),target)
        assert.match(await confirmed.textContent(),/Original Shirt/)
       }
       await Promise.all(held.splice(0).map(stop=>stop()))
       assert.deepEqual(writes,[])
       assert.deepEqual(reviewWrites,[])
       assert.deepEqual(closureWrites,[])
       console.log(reproduceStall?'REPRO secondary read hides register report':'PASS register remains scoped and retry restores the exact receipt',
        check,portal,locale,mobile?'mobile':'desktop')
      }
      checked++
      continue
     }
     if(closeoutSurface){
      closeoutReads=[];closeoutStored=null;reportMode='confirmed'
      const path=scoped+'&registerReport=1'
      await go(path)
      await page.locator('[data-own-register-report] dd').first().waitFor()
      const control=page.locator('[data-shift-closeout]')
      if(closeoutSurface==='off'||portal!=='/sales'){
       assert.equal(await control.count(),0)
       assert.deepEqual(closeoutReads,[],'no candidate RPC outside opted-in Admin')
      }else{
       await control.waitFor()
       await click(control.getByRole('button'))
       await control.locator('input').nth(0).fill('5,00')
       await control.locator('input').nth(1).fill('27,35')
       await control.getByRole('checkbox').check()
       await click(control.locator('button[type="submit"]'))
       await control.locator('[data-shift-closeout-difference]').waitFor()
       assert.equal(page.url(),path)
       const scopeArgs={p_event:eventId,p_workplace:workplace}
       const exactArgs={...scopeArgs,p_station:'merch',p_shift:cashShift}
       assert.deepEqual(closeoutReads.map(x=>x.p_command),['scope','read','preview','confirm','read'])
       assert.deepEqual(closeoutReads[0],{p_command:'scope',...scopeArgs})
       for(const ix of [1,2,4])assert.deepEqual(closeoutReads[ix],{p_command:closeoutReads[ix].p_command,...exactArgs})
       assert.match(closeoutReads[3].p_request,/^[a-f0-9-]{36}$/)
       assert.deepEqual(closeoutReads[3],{p_command:'confirm',...exactArgs,p_request:closeoutReads[3].p_request,
        p_opening:500,p_counted:2735,p_confirmed:true,p_fingerprint:'b'.repeat(64)})
      }
      checked++
      console.log('PASS cash closeout surface',closeoutSurface,locale,mobile?'mobile':'desktop',portal)
      continue
     }
     if(!exportOnly){
      const amounts=page.locator('[data-legacy-refund-breakdown]')
      outage='refunds'
      await go(scoped)
      await amounts.waitFor()
      assert.deepEqual(await amounts.locator('dt').allInnerTexts(),refundTitles[locale])
      const numberLocale={nl:'nl-BE',en:'en-GB',fr:'fr-BE',de:'de-DE'}[locale]
      const euro=new Intl.NumberFormat(numberLocale,{style:'currency',currency:'EUR'})
      for(const [kind,value] of [['gross',12.38],['cash',2],['card',0.50]]){
       assert.equal((await amounts.locator('[data-legacy-amount="'+kind+'"]').innerText()).normalize('NFKC'),euro.format(value).normalize('NFKC'))
      }
      assert.equal(page.url(),scoped)
      assert.deepEqual(salesReads.at(-1),['eq.'+eventId,'eq.'+workplace])
      outage='missing-count'
      await go(scoped)
      await page.getByRole('row').filter({hasText:'Fixture exact sale'}).waitFor()
      assert.equal(await amounts.count(),0,'refund totals require the exact count')
      outage=''
      if(refundOnly){checked++;console.log('PASS isolated refund breakdown',locale,mobile?'mobile':'desktop',portal);continue}
      salesReads=[];documentReads=0
     }
     await go(blocked)
     await page.getByText(badScope,{exact:false}).waitFor()
     assert.equal(page.url(),blocked)
     assert.equal(salesReads.length,0);assert.equal(documentReads,0)
     assert.equal(await page.locator('[data-sales-export]').count(),0)
     await go(scoped)
     const exportLink=page.getByRole('link',{name:exportWorkplaceCopy[locale],exact:true})
     const exactWorkbookPath=salesExportPath+'?event='+eventId+'&workplace='+workplace
     assert.equal(await exportLink.getAttribute('href'),exactWorkbookPath)
     assert.equal(await exportLink.getAttribute('aria-describedby'),'sales-export-help')
     assert.ok((await page.locator('#sales-export-help').innerText()).trim())
     const observed=downloadRequests.length
     caseProgress('download')
     const [download]=await Promise.all([page.waitForEvent('download'),click(exportLink)])
     assert.equal(download.suggestedFilename(),'synthetic-workplace.xlsx')
     assert.equal(downloadRequests.length,observed+1)
     assert.deepEqual(downloadRequests.at(-1),[['event',eventId],['workplace',workplace]])
     assert.equal(page.url(),scoped)
     if(exportOnly){
      checked++
      console.log('PASS isolated workplace Excel download',locale,mobile?'mobile':'desktop',portal)
      continue
     }
     await go(blocked)
     await click(page.getByRole('link',{name:allEvent,exact:true}))
     await page.getByText(empty,{exact:true}).waitFor()
     const [title,income,...chrome]=salesChrome[locale]
     assert.equal(await page.locator('[data-sales-report]').innerText(),title)
     assert.equal(await page.getByText(income,{exact:true}).count(),1)
     assert.equal(await page.locator('[data-sales-transaction-count]').innerText(),chrome[6])
     assert.equal(page.url(),base)
     assert.deepEqual(salesReads.at(-1),['eq.'+eventId,null])
     let readsBefore=salesReads.length
     await go(scoped+'&workplace='+archived)
     await page.getByText(badScope,{exact:false}).waitFor()
     assert.equal(salesReads.length,readsBefore)
     outage='places'
     await go(scoped)
     await page.getByText(scopeError,{exact:false}).waitFor()
     assert.equal(salesReads.length,readsBefore)
     outage='sales'
     await click(page.getByRole('link',{name:retry,exact:true}))
     await page.getByText(salesError,{exact:false}).waitFor()
     assert.equal(page.url(),scoped)
     assert.equal(await page.getByText(empty,{exact:true}).count(),0)
     assert.equal(await page.locator('[data-sales-transaction-count]').count(),0,'unavailable rows cannot be counted as zero')
     assert.deepEqual(salesReads.at(-1),['eq.'+eventId,'eq.'+workplace])
     outage=''
     await click(page.getByRole('link',{name:retry,exact:true}))
     await page.getByText(empty,{exact:true}).waitFor()
     assert.equal(page.url(),scoped)
     assert.deepEqual(salesReads.at(-1),['eq.'+eventId,'eq.'+workplace])
     assert.equal(await page.getByRole('link',{name:allEvent,exact:true}).getAttribute('aria-describedby'),'sales-open-entire-event-help')
     assert.equal(await page.locator('#sales-open-entire-event-help').innerText(),chrome[8])
     outage='missing-count'
     await go(scoped)
     await page.getByRole('row').filter({hasText:'Fixture exact sale'}).waitFor()
     assert.equal(await page.locator('[data-sales-transaction-count]').count(),0,'one displayed row is not a confirmed total')
     for(const broken of ['bad-sale','wrong-post','inconsistent-count']){
      outage=broken
      await go(scoped)
      await page.getByText(salesError,{exact:false}).waitFor()
      assert.equal(await page.getByText('Fixture exact sale',{exact:false}).count(),0)
      outage='good-sale'
      await click(page.getByRole('link',{name:retry,exact:true}))
      const verified=page.getByRole('row').filter({hasText:'Fixture exact sale'})
      await verified.waitFor()
      assert.deepEqual((await page.getByRole('columnheader').allInnerTexts()).slice(1).map(label=>label.toLocaleLowerCase(locale)),chrome.slice(0,5).map(label=>label.toLocaleLowerCase(locale)))
      assert.equal(await page.locator('[data-sales-transaction-count]').innerText(),chrome[5])
      assert.equal(await verified.getByRole('cell').nth(4).innerText(),chrome[7])
      const time=verified.locator('time')
      assert.equal(await time.count(),1,'transaction must render the explicit Brussels time and original instant')
      assert.equal(await time.getAttribute('datetime'),recordedAt)
      const locales={nl:'nl-BE',en:'en-GB',fr:'fr-BE',de:'de-DE'}
      const amount=new Intl.NumberFormat(locales[locale],{style:'currency',currency:'EUR'}).format(12.38)
      assert.equal((await verified.getByRole('cell').last().innerText()).normalize('NFKC'),amount.normalize('NFKC'))
      const expected=new Intl.DateTimeFormat(locales[locale],{timeZone:'Europe/Brussels',year:'numeric',
       month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',timeZoneName:'shortOffset',hourCycle:'h23'}).format(new Date(recordedAt))
      assert.equal((await time.textContent()).normalize('NFKC'),expected.normalize('NFKC'))
      assert.equal(page.url(),scoped)
      assert.deepEqual(salesReads.at(-1),['eq.'+eventId,'eq.'+workplace])
     }
     outage=''
     for(const [label,hint] of [[textLabel,textHelp],[fileLabel,fileHelp]]){
      const field=page.getByLabel(label,{exact:true})
      await field.waitFor()
      const describedBy=await field.getAttribute('aria-describedby')
      assert.equal(await page.locator('#'+describedBy).innerText(),hint)
     }
     const [loadError,fileError,reloadPrices,openPrice]=priceCopy[locale]
     const pricePanel=page.locator('[data-price-list-files]'),priceForm=page.getByLabel(textLabel,{exact:true})
     priceMode='db-down';priceReads=[];signReads=[];opened=[]
     await go(scoped)
     await pricePanel.getByText(loadError,{exact:true}).waitFor()
     await priceForm.fill('Cola: €3,00')
     const fileField=page.getByLabel(fileLabel,{exact:true})
     await fileField.setInputFiles({name:'local-draft.txt',mimeType:'text/plain',buffer:Buffer.from('local fixture')})
     priceMode='wrong-event'
     const reloadPrice=pricePanel.getByRole('button',{name:reloadPrices,exact:true})
     await click(reloadPrice)
     await page.locator('[data-price-list-files][aria-busy="false"]').waitFor()
     assert.equal(await pricePanel.getByText('fixture-price.txt').count(),0)
     assert.deepEqual(signReads,[])
     priceMode='sign-down'
     await click(reloadPrice)
     await pricePanel.getByText(fileError,{exact:true}).waitFor()
     assert.equal(await pricePanel.getByRole('link',{name:openPrice,exact:true}).count(),0)
     assert.equal(await pricePanel.getByText('fixture-price.txt',{exact:true}).count(),1)
     priceMode='ready'
     await click(reloadPrice)
     const link=pricePanel.getByRole('link',{name:openPrice,exact:true})
     await link.waitFor()
     await reloadPrice.waitFor()
     assert.equal(page.url(),scoped)
     assert.equal(await priceForm.inputValue(),'Cola: €3,00')
     assert.match(await fileField.inputValue(),/local-draft\.txt$/)
     assert.deepEqual(priceReads.slice(-3),Array(3).fill(['eq.'+eventId,'in.('+workplace+')']))
     assert.deepEqual(signReads,[[pricePath],[pricePath]])
     caseProgress('price-list')
     const [tab]=await Promise.all([ctx.waitForEvent('page'),click(link)])
     await tab.getByText('Fixture price list: Cola 3.00',{exact:true}).waitFor()
     await tab.close()
     assert.deepEqual(opened,['fixture-only'])
     priceMode='empty'
     caseProgress('register-balance')
     const panel=page.locator('[data-own-register-report]')
     const [reportLink,inactive,unconfirmed,outstanding]=reportCopy[locale]
     registerReads=[];reportMode='inactive'
     await go(scoped)
     await panel.getByRole('link',{name:reportLink,exact:true}).waitFor()
     assert.equal(registerReads.length,0)
     await click(panel.getByRole('link',{name:reportLink,exact:true}))
     await panel.getByText(inactive,{exact:true}).waitFor()
     assert.deepEqual(registerReads.at(-1),{p_event:eventId,p_workplace:workplace})
     assert.equal(await panel.locator('dd').count(),0)
     const cashCount=panel.locator('[data-own-cash-count]')
     const expected=cashCount.locator('[data-own-cash-expected]'),difference=cashCount.locator('[data-own-cash-difference]')
     const opening=cashCount.locator('input').nth(0),counted=cashCount.locator('input').nth(1),scopeConfirm=cashCount.locator('input[type="checkbox"]')
     assert.equal(await cashCount.count(),0,'inactive registers cannot provide cash evidence')
     reportMode='confirmed'
     await go(scoped+'&registerReport=1')
     await cashCount.waitFor()
     const beforeCount=registerReads.length
     await opening.fill('100,00');await counted.fill('112.39')
     assert.equal(await expected.count(),0,'do not compute until sole, unchanged drawer confirmed')
     await click(scopeConfirm)
     await expected.filter({hasText:/112[.,]40/}).waitFor()
     await difference.filter({hasText:/[-−][^0-9]*0[.,]01/}).waitFor()
     await counted.fill('112.390')
     await difference.waitFor({state:'hidden'})
     assert.equal(await counted.getAttribute('aria-invalid'),'true','never round a mis-entered physical cash count')
     await counted.fill('112,40')
     await difference.filter({hasText:/0[.,]00/}).waitFor()
     assert.equal(registerReads.length,beforeCount,'calculation does not read or write the database')
     reportMode='cash-changed'
     await click(panel.getByRole('button',{name:cashReload[locale],exact:true}))
     await panel.locator('[data-own-cash-count="1340"]').waitFor()
     assert.equal(await opening.inputValue(),'')
     assert.equal(await scopeConfirm.isChecked(),false)
     assert.equal(await difference.count(),0,'changed evidence cannot keep a stale count')
     reportMode='invalid-money'
     await click(panel.getByRole('button',{name:cashReload[locale],exact:true}))
     await page.getByText(unconfirmed,{exact:true}).waitFor()
     assert.equal(await page.locator('[data-own-cash-count]').count(),0,'do not take a physical cash count against impossible booked amounts')

     reportMode='bar-only'
     await go(scoped+'&registerReport=1')
     await panel.locator('dd').first().waitFor()
     assert.equal(await cashCount.count(),0,'Drank accepts no cash and gets no cash calculator')
     reportMode='confirmed'
     await go(base+'&registerReport=1')
     await panel.getByText(outstanding,{exact:true}).waitFor()
     assert.deepEqual(registerReads.at(-1),{p_event:eventId,p_workplace:null})
     assert.equal(await cashCount.count(),0,'do not sum physical counts across all workplaces')
     reportMode='paper-mismatch'
     await go(base+'&registerReport=1')
     const warning=panel.locator('[data-paper-balance-review]')
     await warning.waitFor()
     const paperHint={nl:'Bonnenregistratie nakijken',en:'Review the paper voucher balance',fr:'Vérifier le solde des bons papier',de:'Papierbon-Bestand prüfen'}[locale]
     assert.equal(await warning.locator('strong').textContent(),paperHint)
     assert.deepEqual(await warning.locator('dd').allTextContents(),['6','1'])
     assert.equal(await panel.getByText(outstanding,{exact:true}).count(),0)
     await go(scoped+'&registerReport=1')
     await panel.locator('dd').first().waitFor()
     assert.equal(await warning.count(),0,'workplace must not expose event-wide paper counters')
     reportMode='confirmed'
     const evidence=panel.locator('[data-own-register-receipt]'),confirmedEvidence=evidence.locator('[data-own-register-receipt-confirmed]')
     receiptReads=[];receiptMode='exact'
     await go(base+'&registerReport=1&receipt='+receiptRef)
     await panel.getByText(outstanding,{exact:true}).waitFor()
     assert.equal(receiptReads.length,0,'event-wide links cannot query a receipt without a workplace')
     reportMode='many-cases';olderReads=[]
     await go(scoped+'&registerReport=1')
     const older=panel.locator('[data-own-correction-older]'),rows=older.locator('[data-own-correction-case]')
     const next=older.getByRole('button',{name:reviewPaging[locale][0],exact:true})
     const prev=older.getByRole('button',{name:reviewPaging[locale][1],exact:true})
     await click(next)
     await older.locator('[data-own-correction-older-error]').waitFor()
     assert.equal(await rows.count(),0,'wrong workplace history does not render')
     await click(next)
     await rows.nth(9).waitFor()
     assert.equal(await rows.count(),10)
     assert.deepEqual(olderReads[0],olderReads[1],'retry uses the original cursor')
     assert.ok((await rows.first().locator('a').getAttribute('href')).includes('receipt='+reviewRows[10].receiptId))
     await click(next)
     await rows.first().filter({hasText:reviewRows[20].receiptId}).waitFor()
     assert.equal(await rows.count(),2);assert.equal(await next.count(),0)
     await click(prev)
     await rows.nth(9).waitFor()
     assert.deepEqual(olderReads[1],olderReads[3])
     await click(prev)
     await rows.first().waitFor({state:'detached'})
     await click(next)
     await click(rows.first().locator('a'))
     await confirmedEvidence.filter({hasText:reviewRows[10].receiptId}).waitFor()
     assert.equal(receiptReads.at(-1).p_receipt,reviewRows[10].receiptId)
     assert.equal(new URL(page.url()).pathname,portal)
     receiptReads=[];reportMode='pending'
     const priorClosures=closureWrites.length
     await go(base+'&registerReport=1')
     await click(panel.locator('[data-own-correction-case] a'))
     await confirmedEvidence.waitFor()
     assert.equal(new URL(page.url()).pathname,portal)
     assert.equal(new URL(page.url()).searchParams.get('workplace'),workplace)
     assert.match(await confirmedEvidence.textContent(),/12[.,]38/)
     const immutableLines=confirmedEvidence.locator('[data-own-register-receipt-lines]')
     assert.equal(await immutableLines.locator('li').count(),1)
     assert.match(await immutableLines.locator('li').textContent(),/1 × Original Shirt.*12[.,]38/)
     const openReview=confirmedEvidence.locator('[data-own-review-open]')
     await openReview.waitFor()
     assert.ok((await openReview.textContent()).startsWith(reviewOpen[locale]))
     assert.equal(await confirmedEvidence.locator('[data-own-review-disposition]').count(),0,'read-only review still shows the pending state')
     assert.equal(closureWrites.length,priorClosures,'opening a case never closes or adjusts it')

     await go(scoped+'&registerReport=1')
     await evidence.locator('input[name=receipt]').fill(receiptRef)
     await click(evidence.getByRole('button',{name:lookupText[locale],exact:true}))
     await confirmedEvidence.waitFor()
     assert.equal(receiptReads.length,2,'only exact links and submitted search read receipt evidence')
     receiptMode='wrong-place'
     await go(scoped+'&registerReport=1&receipt='+receiptRef)
     await evidence.getByRole('status').waitFor()
     assert.equal(await confirmedEvidence.count(),0,'wrong-workplace evidence must not display')
     await go(scoped+'&registerReport=1&receipt=not-a-reference')
     await evidence.getByRole('status').waitFor()
     assert.equal(receiptReads.length,3,'invalid references never reach the provider')
     const exactReceipt=scoped+'&registerReport=1&receipt='+receiptRef
     const [receiptLoadError,receiptRetry]=receiptLoadWords[locale]
     receiptMode='down'
     await go(exactReceipt)
     await evidence.getByText(receiptLoadError,{exact:true}).waitFor()
     assert.equal(await confirmedEvidence.count(),0)
     await evidence.getByRole('button',{name:receiptRetry,exact:true}).waitFor()
     receiptMode='exact'
     await click(evidence.getByRole('button',{name:receiptRetry,exact:true}))
     await confirmedEvidence.waitFor()
     assert.deepEqual(receiptReads.at(-2),receiptReads.at(-1),'the retry rereads the exact same receipt')
     receiptMode='absent'
     await go(exactReceipt)
     await evidence.getByRole('status').waitFor()
     assert.equal(await evidence.getByRole('button',{name:receiptRetry,exact:true}).count(),0,'confirmed absence is not an outage')
     receiptMode='exact'
     outage='places'
     const beforePlaceRetry=receiptReads.length
     await go(exactReceipt)
     const scopeAlert=page.getByRole('alert').filter({hasText:scopeError})
     await scopeAlert.waitFor()
     assert.equal(receiptReads.length,beforePlaceRetry,'a missing scope cannot read receipt')
     const scopeRetry=scopeAlert.getByRole('button',{name:retry,exact:true})
     const preserved=page.url()
     outage=''
     await click(scopeRetry)
     await confirmedEvidence.waitFor()
     assert.equal(page.url(),preserved,'retrying workplace lookup cannot discard the selected receipt')
     assert.deepEqual(receiptReads.at(-1),{p_event:eventId,p_workplace:workplace,p_receipt:receiptRef})
     assert.equal(new URL(page.url()).pathname,portal)
     {
      outage='events'
      const readsBefore=receiptReads.length
      await go(exactReceipt)
      const same=page.getByRole('alert').getByRole('button',{name:retry,exact:true})
      await same.waitFor()
      assert.equal(receiptReads.length,readsBefore)
      outage=''
      await click(same)
      await confirmedEvidence.waitFor()
      assert.equal(new URL(page.url()).searchParams.get('receipt'),receiptRef)
     }
     outage='sales'
     await go(exactReceipt)
     await confirmedEvidence.waitFor()
     const legacyRetry=page.getByRole('alert').filter({hasText:salesError}).getByRole('button',{name:retry,exact:true})
     await legacyRetry.waitFor()
     outage=''
     await click(legacyRetry)
     await confirmedEvidence.waitFor()
     assert.equal(new URL(page.url()).searchParams.get('receipt'),receiptRef)
     assert.deepEqual(writes,[],'receipt lookup and recovery do not write')
     receiptMode='unrecorded';reviewPending=false;reviewWrites=[]
     await go(scoped+'&registerReport=1&receipt='+receiptRef)
     const intake=evidence.locator('[data-own-review-intake]')
     await intake.waitFor()
     const record=intake.getByRole('button')
     await intake.locator('select').selectOption('wrong_items')
     assert.equal(await record.isDisabled(),true,'no filing without explicit manual confirmation')
     await click(intake.getByRole('checkbox'))
     await click(record)
     await intake.locator('[data-own-review-unknown]').waitFor()
     assert.equal(reviewWrites.length,1)
     await click(intake.getByRole('button'))
     if(!mobile){
      await intake.locator('[data-own-review-retry]').waitFor()
      assert.equal(reviewWrites.length,1,'status verification never resends')
      await click(record)
     }
     await evidence.locator('[data-own-review-recorded]').waitFor()
     assert.equal(reviewWrites.length,mobile?1:2)
     if(!mobile)assert.deepEqual(reviewWrites[1],reviewWrites[0],'retry uses the identical confirmed request')
     caseProgress('review-closure')
     closeMode=true;reviewClosed=false;closureWrites=[]
     await go(scoped+'&registerReport=1&receipt='+receiptRef)
     const disposition=evidence.locator('[data-own-review-disposition]')
     const close=disposition.getByRole('button',{name:closureButton[locale],exact:true})
     const confirmClosure=disposition.getByRole('checkbox')
     await disposition.waitFor()
     await disposition.locator('[data-own-review-open]').waitFor()
     assert.equal(await close.isDisabled(),true)
     assert.equal(closureWrites.length,0)
     await click(confirmClosure)
     await click(close)
     await disposition.locator('[data-own-review-closure-unknown]').waitFor()
     assert.equal(await close.count(),0,'unknown outcome has no repeat closure')
     assert.equal(await disposition.locator('[data-own-review-open]').count(),0,'unknown closure cannot be labelled confirmed open')
     await click(disposition.getByRole('button'))
     if(!mobile){
      await disposition.locator('[data-own-review-closure-retry]').waitFor()
      assert.equal(closureWrites.length,1,'status verification may not write')
      assert.equal(await close.isDisabled(),true,'confirmed absence still needs a fresh manual decision')
      await click(confirmClosure)
      await click(close)
     }
     await evidence.locator('[data-own-review-closed]').waitFor()
     assert.equal(closureWrites.length,mobile?1:2)
     assert.equal(await evidence.locator('[data-own-review-closed] time').getAttribute('datetime'),closedTime)
     await go(scoped+'&registerReport=1&receipt='+receiptRef)
     await evidence.locator('[data-own-review-closed]').waitFor()
     assert.equal(await disposition.count(),0)
     assert.equal(await evidence.locator('[data-own-review-open]').count(),0)
     closeMode=false
     const count=registerReads.length
     await go(blocked+'&registerReport=1')
     await page.getByText(badScope,{exact:false}).waitFor()
     assert.equal(registerReads.length,count)
     reportMode='wrong-event'
     await go(scoped+'&registerReport=1')
     await panel.getByRole('alert').getByText(unconfirmed,{exact:true}).waitFor()
     assert.equal(await panel.locator('dd').count(),0)
     assert.deepEqual(writes,[])
     checked++
     caseProgress('pass')
     console.log(JSON.stringify({locale,mobile,portal,exactPriceListRetry:true,draftAndFilePreserved:true,openedExactFile:true,writes:0}))
    }
    await sourceEvidence?.finish(page)
   }finally{await ctx.close()}
  }
 }
 if(!malformedScopeBefore)assert.equal(checked,only?4:16)
 sourceEvidence?.write()
 console.log(`${verifyReceiptContinuity?'Register review checks immutable receipt details before confirming':verifyRoutedDrawer?'Routed ordinary drawer recovery':exportOnly?'Workplace Excel downloads':'Sales explicit scope, exact retry, linked help, own register report and cash count'}: ${checked}/${only?4:16} passed.`)
}finally{await browser?.close();await new Promise(r=>server.close(r))}
