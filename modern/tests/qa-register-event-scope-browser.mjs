// Exact built Main candidate with synthetic signed roles and loopback RPCs only.
// No credentials, real records, payments or hosted mutations.
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {fileURLToPath} from 'node:url'
import {readFile} from 'node:fs/promises'
import {chromium} from 'playwright'
import {resolve} from 'node:path'
import {builtBrowserChunkEvidence} from '../tooling/chromium-source-evidence.mjs'

const origin='http://127.0.0.1:55320'
const database=process.env.UPT_UI_FIXTURE_DB_ORIGIN||'http://127.0.0.1:55321'
assert.ok(['http://127.0.0.1:55321','http://127.0.0.1:54321'].includes(database))
if(database.endsWith(':54321'))assert.equal(process.env.BOT_SUPABASE_URL,database,'DISPOSABLE_CI_DATABASE_REQUIRED')
const id='41c1d478-d738-4648-8824-f9ccf21ca701',eventId='d4e22682-f91f-4d6e-85ea-677123ef9161'
const archived='0bcf6112-51f7-4e98-b6e7-6e9a1f2cfa0d',expires=Math.floor(Date.now()/1000)+3600
const actor={id,email:'head@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const profile={id,role:'staff',effective_role:'staff',approved:true,account_blocked:false,is_owner:false,full_name:'Fictieve beheerder',email:actor.email,verified_email:actor.email}
const encode=o=>Buffer.from(JSON.stringify(o)).toString('base64url')
const session={access_token:encode({alg:'HS256'})+'.'+encode({sub:id,exp:expires,role:'authenticated',aal:'aal1'})+'.fixture',
 token_type:'bearer',refresh_token:'fixture-refresh',expires_at:expires,expires_in:3600,user:actor}
const root=process.env.QA_OFFICE_STATIC_ROOT||fileURLToPath(new URL('../dist',import.meta.url))
const routedEvidence=(fixture,tracked)=>process.env.UPT_LOCAL_ROUTE_SOURCE_MAP==='1'?builtBrowserChunkEvidence({
 root:resolve(import.meta.dirname,'../..'),dist:root,origin,fixture,tracked,
}):null
const tariffEvidence=routedEvidence('register-tariff-routed',[
 'components/administration/paper-token-settings-form.tsx','components/administration/paper-token-settings-workspace.tsx',
])
const registerEvidence=routedEvidence('register-catalog-routed',['components/administration/live-register-catalog.tsx'])
const server=createServer(async(req,res)=>{
 const {pathname}=new URL(req.url,origin)
 const file=pathname.startsWith('/assets/')||pathname.includes('.')?pathname:'/index.html'
 const types={js:'application/javascript; charset=utf-8',css:'text/css',html:'text/html; charset=utf-8',json:'application/json'}
 try{res.setHeader('content-type',types[file.split('.').at(-1)]||'application/octet-stream');res.end(await readFile(root+file))}
 catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(55320,'127.0.0.1',r))
const authz=[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]
const event={id:eventId,name:'Synthetic visible event',status:'draft',start_at:'2034-01-03T19:00:00Z'}
const defaultSettings={vouchersPerStrip:5,allowHalf:false,minimumCents:1000,amounts:[200,500,1000,2000,5000]}
const wording={
 nl:['Het gekozen evenement is niet beschikbaar. Kies zelf een ander evenement.','Prijs per bonnetje (€)','Instellingen opslaan','Laad opgeslagen instellingen','Behoud mijn concept','Neem opgeslagen instellingen over','Opgeslagen.','De nieuwere versie kon niet worden geladen. Je invoer is behouden.'],
 en:['The selected event is unavailable. Choose another event.','Price per voucher (€)','Save settings','Load saved settings','Keep my draft','Use saved settings','Saved.','The newer version could not be loaded. Your draft is retained.'],
 fr:['L’événement sélectionné est indisponible. Choisissez un autre événement.','Prix par ticket (€)','Enregistrer les paramètres','Charger les paramètres enregistrés','Garder mon brouillon','Utiliser les paramètres enregistrés','Enregistré.','La version plus récente n’a pas pu être chargée. Votre brouillon est conservé.'],
 de:['Die gewählte Veranstaltung ist nicht verfügbar. Wähle eine andere Veranstaltung.','Preis pro Bon (€)','Einstellungen speichern','Gespeicherte Einstellungen laden','Meinen Entwurf behalten','Gespeicherte Einstellungen übernehmen','Gespeichert.','Die neuere Version konnte nicht geladen werden. Dein Entwurf bleibt erhalten.'],
}
const initialTariffCopy={
 nl:['Tokeninstellingen laden…','Kon de tokeninstellingen niet laden.','Opnieuw'],
 en:['Loading token settings…','Could not load token settings.','Retry'],
 fr:['Chargement des paramètres des jetons…','Impossible de charger les paramètres des jetons.','Réessayer'],
 de:['Token-Einstellungen werden geladen…','Token-Einstellungen konnten nicht geladen werden.','Erneut versuchen'],
}
const workplace='c3da1df0-9ba7-4eaf-92d0-f050092c479c',layout='a13a1df0-9ba7-4eaf-92d0-f050092c479c'
const alternative='a13a1df0-9ba7-4eaf-92d0-f050092c479d'
const generation='6be7114d-db40-4bfe-bcda-ef0547918ba0'
const nextGeneration='6be7114d-db40-4bfe-bcda-ef0547918ba1'
const pendingLabels={
 nl:['Kies een indeling','Wachtende indeling vervangen','Wachtende indeling annuleren','Annulering bevestigen','Terug'],
 en:['Choose a layout','Replace waiting layout','Cancel waiting layout','Confirm cancellation','Back'],
 fr:['Choisir un modèle','Remplacer le modèle en attente','Annuler le modèle en attente','Confirmer l’annulation','Retour'],
 de:['Vorlage auswählen','Wartende Vorlage ersetzen','Wartende Vorlage stornieren','Stornierung bestätigen','Zurück'],
}
const tileEditLabels={
 nl:['Tegel','Tegel toevoegen','Naar voren','Naar achteren','Tegel verwijderen','Vul geldige bedragen in en kies verschillende tegelbedragen.'],
 en:['Tile','Add amount tile','Move earlier','Move later','Remove tile','Enter valid amounts and choose different tile values.'],
 fr:['Tuile','Ajouter une tuile','Avancer','Reculer','Retirer la tuile','Saisissez des montants valides et choisissez des valeurs différentes.'],
 de:['Kachel','Betragskachel hinzufügen','Nach vorne','Nach hinten','Kachel entfernen','Gib gültige Beträge ein und wähle unterschiedliche Kachelwerte.'],
}
const failedDesk='be14826b-35df-4b6a-9c52-2f19d7206260'
const loadCatalogMessages={
 nl:['Kon de kassa niet laden.','Opnieuw proberen'],
 en:['Could not load the register.','Retry'],
 fr:['Impossible de charger la caisse.','Réessayer'],
 de:['Kasse konnte nicht geladen werden.','Erneut versuchen'],
}
const checkoutLabels={
 nl:['Kies eigen kassa','Drank','Verkopen inschakelen','Verkopen uitschakelen','Verkopen staan uit.','Verkopen staan aan. Personeel gebruikt de kassa tijdens een actieve dienst.','Sla eerst het tarief voor de bonnetjes op.','Voeg eerst minstens één tegel toe.'],
 en:['Choose in-house register','Drinks','Enable sales','Disable sales','Sales are disabled.','Sales are enabled. Staff use the register during an active shift.','Save the paper voucher tariff first.','Add at least one tile first.'],
 fr:['Choisir la caisse interne','Boissons','Activer les ventes','Désactiver les ventes','Les ventes sont désactivées.','Les ventes sont activées. Le personnel utilise la caisse durant un service actif.','Enregistrez d’abord le tarif des bons papier.','Ajoutez d’abord au moins une tuile.'],
 de:['Eigene Kasse wählen','Getränke','Verkauf aktivieren','Verkauf deaktivieren','Der Verkauf ist deaktiviert.','Der Verkauf ist aktiv. Mitarbeitende nutzen die Kasse während einer laufenden Schicht.','Speichere zuerst den Tarif für Papierwertmarken.','Füge zuerst mindestens eine Kachel hinzu.'],
}
const catalogMutationLabels={
 nl:['Kon de wijziging aan de kassa niet opslaan.','Tegelkleur','Opslaan'],
 en:['Could not save the register change.','Tile colour','Save'],
 fr:['Impossible d’enregistrer la modification de la caisse.','Couleur de la tuile','Enregistrer'],
 de:['Die Kassenänderung konnte nicht gespeichert werden.','Kachelfarbe','Speichern'],
}
const layouts={
 nl:['Werkplek','Indeling toepassen','Opnieuw controleren','Voorraad opnieuw koppelen','Kon de indeling niet laden of toepassen.'],
 en:['Workplace','Apply layout','Check again','Match stock again','Could not load or apply the layout.'],
 fr:['Poste de travail','Appliquer le modèle','Vérifier de nouveau','Rapprocher le stock','Impossible de charger ou d’appliquer le modèle.'],
 de:['Arbeitsplatz','Vorlage anwenden','Erneut prüfen','Bestand erneut zuordnen','Vorlage konnte nicht geladen oder angewendet werden.'],
}
const photoTile='0901f1b3-fe6e-4d80-8d85-af1878919a03'
const otherTile='6d0f0b4d-f0a4-4e29-aaac-f18a1bc5d167'
const image='/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAACAAIDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAb/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAABf/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AJoA6Ff/2Q=='
const localPhotoErrors={
 nl:'Foto kan niet worden geopend. Kies een JPG, PNG of WebP tot 5 MB.',
 en:'Could not open photo. Choose a JPG, PNG or WebP up to 5 MB.',
 fr:'Photo illisible. Choisissez un JPG, PNG ou WebP de 5 Mo maximum.',
 de:'Foto konnte nicht geöffnet werden. Wähle JPG, PNG oder WebP bis 5 MB.',
}
const photoLabels={
 nl:['Sommige tegelfoto’s zijn niet beschikbaar.','Foto’s opnieuw laden','Naam'],
 en:['Some tile photos are unavailable.','Reload photos','Name'],
 fr:['Certaines photos de tuiles sont indisponibles.','Recharger les photos','Nom'],
 de:['Einige Kachelfotos sind nicht verfügbar.','Fotos erneut laden','Name'],
}
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [locale,[unavailable,priceLabel,saveLabel,loadLabel,keepLabel,useLabel,savedLabel,loadFailed]] of Object.entries(wording)){
  // Each viewport owns the browser context, intercepted RPCs and fixture state.
  const results=await Promise.allSettled([false,true].map(async mobile=>{
   const ctx=await browser.newContext({locale:locale==='en'?'en-IE':locale+'-BE',serviceWorkers:'block',
    viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
   try{
    await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},
     {name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
    await ctx.routeWebSocket('**/*',ws=>ws.close())
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
    let revision=1,voucherCents=200,failRead=false,stallTariff=false,mode=null,locked=false,amounts=defaultSettings.amounts
    const requests=[],saves=[],readRequests=[]
    let assigned=null,partialLayoutStatus=null;const layoutCalls=[]
    let showPhotos=false,photoMode='unavailable',malformedCatalogue=false,hangSnapshot=false
    const configureCalls=[],tileWrites=[]
    let tileEdit=null,rejectTileSave=false,wrongTileReceipt=false,failTileRefresh=false,failTileSnapshot=false
    let checkoutFixture=null
    await ctx.route('**/*',async r=>{
     const url=new URL(r.request().url()),method=r.request().method(),key=url.pathname.split('/').at(-1)
     if(url.origin===origin&&!url.pathname.startsWith('/api'))return r.continue()
     if(url.origin!==database)return r.fulfill({status:404,body:'{}'})
     if(method==='OPTIONS')return r.fulfill({status:204,headers})
     const args=method==='POST'?r.request().postDataJSON():null
     requests.push({key,method,args,params:url.searchParams})
     const tariff=()=>({settings:mode==='eventpay'?null:{...defaultSettings,voucherCents,amounts},revision,locked,reason:mode})
     let status=200,json=key==='upt_current_session_context'?[profile]:url.pathname==='/auth/v1/user'?actor:
      key==='upt_can_manage_administration'?true:key==='upt_my_portal_assignments'?authz:key==='event_members'?[{event_id:eventId}]:
      key==='events'?[event]:key==='upt_own_register_admin_snapshot'?{workplaces:[],tiles:[],stock:[],mode:null,station:null}:[],
      contentRange
     if(key==='upt_own_register_admin_snapshot'){
      if(hangSnapshot&&args?.p_workplace===failedDesk)return
      if(failTileSnapshot&&args?.p_workplace===workplace)return r.fulfill({status:503,headers,json:{code:'PGRST000',message:'fixture snapshot unavailable'}})
      json={workplaces:[{id:workplace,name:'Synthetic bar'},{id:failedDesk,name:'Unavailable desk'}],tiles:[],stock:[],mode:'own',
       station:args?.p_workplace===workplace?'bar':null,canConfigure:false,canArchive:true,canEdit:args?.p_workplace===workplace}
      if(showPhotos&&args?.p_workplace===workplace){
       json.stock=[{id:'fixture-water',name:'Synthetic water stock'}]
       json.tiles=[{id:photoTile,name:tileEdit?.p_label??'Synthetic water',description:'',inventoryItemId:'fixture-water',
        menu:'softs',color:tileEdit?.p_color??null,price:1,hasPhoto:true}]
      }
      if(malformedCatalogue&&args?.p_workplace===workplace){
       const valid={id:photoTile,name:'Synthetic water',description:'',inventoryItemId:'fixture-water',
        menu:'softs',color:null,price:1,hasPhoto:true}
       json.tiles=[valid,{...valid,id:otherTile,name:'Obsolete menu',inventoryItemId:'different-stock',menu:'unrecognized'}]
      }
      if(args?.p_workplace===failedDesk){status=503;json={code:'PGRST000',message:'fixture catalogue unavailable'}}
      if(checkoutFixture){
       const selected=args?.p_workplace===workplace
       const {station,enabled,tariffReady,hasTile,configuredBy}=checkoutFixture
       json={workplaces:json.workplaces,tiles:[],stock:[],mode:configuredBy?'own':null,station:selected?station:null,
        canConfigure:true,canArchive:true,canEdit:selected&&station==='bar',tariffReady,
        checkoutEnabled:selected&&station?enabled:null}
       if(selected&&station==='bar'&&hasTile)json.tiles=[{id:photoTile,name:'Synthetic water',description:'',inventoryItemId:'fixture-water',
        menu:'softs',color:null,price:1,hasPhoto:false}]
       if(selected&&checkoutFixture.failRead){status=503;json={code:'PGRST000',message:'fixture snapshot unavailable'}}
      }
     }
     if(key==='upt_own_register_configure'){
      configureCalls.push(args)
      assert.ok(checkoutFixture,'only the checkout fixture may configure a register')
      if(checkoutFixture.reject){status=409;json={code:'40001',message:'fixture rejected config'}}
      else {
       checkoutFixture.configuredBy=id
       checkoutFixture.station=args.p_station
       checkoutFixture.enabled=args.p_enabled
       if(checkoutFixture.loseRead)checkoutFixture.failRead=true
       json=null
      }
     }
     if(key==='upt_own_register_admin_save_tile'){
      tileWrites.push(args)
      if(rejectTileSave){status=409;json={code:'40001',message:'fixture rejected tile save'}}
      else if(wrongTileReceipt){json=otherTile}
      else {tileEdit=args;json=photoTile;if(failTileRefresh)failTileSnapshot=true}
     }
     if(key==='upt_own_register_admin_photos'){
      if(photoMode==='hang')return
      if(photoMode==='unavailable'){status=503;json={code:'PGRST000',message:'fixture photo unavailable'}}
      else if(photoMode==='wrong')json={[otherTile]:image}
      else json={[photoTile]:image}
     }
     if(key==='upt_register_layout_library_list')json=[{id:layout,name:'Synthetic layout',isDefault:true},{id:alternative,name:'Replacement',isDefault:false}]
     if(key==='upt_register_layout_event_status'||key==='upt_register_layout_event_recheck'||key==='upt_register_layout_event_assign'||key==='upt_register_layout_event_change_pending'){
      layoutCalls.push({key,args})
      if(key==='upt_register_layout_event_assign'){
       assigned={id:layout,generation,name:'Synthetic layout',state:'pending',pending:[{name:'Water',stockName:null,state:'pending'}]}
       status=503;json={code:'PGRST000',message:'fixture lost acknowledgement'}
      } else if(key==='upt_register_layout_event_change_pending'){
       assert.equal(args.p_generation,assigned?.generation)
       if(args.p_layout===alternative){
        assigned={id:alternative,generation:nextGeneration,name:'Replacement',state:'pending',
         pending:[{name:'Lemonade',stockName:null,state:'pending'}]}
        status=503;json={code:'PGRST000',message:'fixture lost replacement acknowledgement'}
       }else{
        assert.equal(args.p_layout,null);assigned=null;json=null
       }
      } else json=key==='upt_register_layout_event_status'&&partialLayoutStatus!==null?partialLayoutStatus:assigned
     }
     if(key==='upt_admin_paper_token_tariff_get'){
      readRequests.push(args)
      if(stallTariff)return
      if(failRead){status=503;json={code:'PGRST000',message:'fixture unavailable'}}
      else json=tariff()
     }
     if(key==='upt_admin_paper_token_tariff_save'){
      saves.push(args)
      if(args.p_revision!==revision){status=409;json={code:'40001',message:'paper_tokens_tariff_conflict'}}
      else {voucherCents=args.p_voucher;amounts=args.p_tiles;revision++;json=tariff()}
     }
     if(key==='sales_transactions')contentRange='*/0'
     if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
     return r.fulfill({status,json,headers:{...headers,...(contentRange?{'content-range':contentRange}:{}),...(status===503?{'retry-after':'0','access-control-expose-headers':'Retry-After'}:{})}})
    })
    const page=await ctx.newPage(),path=origin+'/portals/administration/sales'
    page.setDefaultTimeout(7500)
    const go=url=>page.goto(url,{waitUntil:'domcontentloaded'})
    const click=button=>mobile?button.tap():button.click()
    const button=name=>page.getByRole('button',{name,exact:true})
    const tariffField=page.getByLabel(priceLabel,{exact:true})
    const save=button(saveLabel)
    const read=button(loadLabel)
    for(const [suffix,control] of [['tab=tokens','[data-token-settings]'],['tab=register&scope=event','[data-live-register-catalog]'],['tab=sales','[data-tour="price-lists"]']]){
     const start=requests.length
     const target=path+'?'+suffix+'&event='+archived
     await go(target)
     await page.getByText(unavailable,{exact:true}).waitFor()
     assert.equal(page.url(),target)
     assert.equal(await page.locator('select[name=event]').inputValue(),'')
     assert.equal(await page.locator(control).count(),0)
     assert.deepEqual(requests.slice(start).filter(row=>['sales_transactions','upt_admin_paper_token_tariff_get',
      'upt_own_register_admin_snapshot','event_documents','workplaces'].includes(row.key)),[],'no data read for any fallback event')
    }

    const [loadingTariff,unavailableTariff,retryTariff]=initialTariffCopy[locale]
    const openTariff=path+'?tab=tokens&event='+eventId
    stallTariff=true
    const initialTariffReadCount=readRequests.length
    await tariffEvidence?.start(page)
    await page.clock.install()
    const stalledTariff=page.waitForRequest(r=>r.url().endsWith('/upt_admin_paper_token_tariff_get')&&r.method()==='POST')
    await go(openTariff)
    await page.getByText(loadingTariff,{exact:true}).waitFor()
    await stalledTariff
    await page.clock.fastForward(8100)
    await page.getByText(unavailableTariff).waitFor()
    assert.equal(await tariffField.count(),0)
    assert.equal(readRequests.length,initialTariffReadCount+1,'no automatic replay of the stalled read')
    stallTariff=false
    await click(button(retryTariff))
    await tariffField.waitFor()
    assert.equal(await tariffField.inputValue(),'2.00')
    assert.equal(page.url(),openTariff)
    assert.deepEqual(readRequests.slice(initialTariffReadCount).map(row=>row.p_event),[eventId,eventId])
    assert.equal(saves.length,0,'retry only reads the selected event tariff')
    await tariffEvidence?.finish(page)

    // The operator must explicitly select an available event, with no silent write.
    await tariffEvidence?.start(page)
    await go(path+'?tab=tokens&event='+archived)
    await page.getByText(unavailable,{exact:true}).waitFor()
    const selector=page.locator('select[name=event]')
    await selector.selectOption(eventId)
    await click(page.locator('form').filter({has:selector}).getByRole('button'))
    await tariffField.waitFor()
    assert.equal(new URL(page.url()).searchParams.get('event'),eventId)
    assert.equal(readRequests.at(-1).p_event,eventId)
    assert.equal(saves.length,0)

    // Competing admin changes the tariff after the current form was opened.
    await tariffField.fill('3.00')
    revision=2;voucherCents=400
    await click(save)
    await read.waitFor()
    assert.equal(await save.isDisabled(),true)
    assert.equal(await tariffField.inputValue(),'3.00')
    assert.deepEqual(saves.map(row=>row.p_revision),[1])
    failRead=true
    await click(read)
    await page.getByText(loadFailed,{exact:true}).waitFor()
    assert.equal(await save.isDisabled(),true)
    assert.equal(await tariffField.inputValue(),'3.00')
    failRead=false
    await click(read)
    await button(keepLabel).waitFor()
    assert.match(await page.locator('dl').filter({has:page.locator('dt')}).first().innerText(),/4[,.]00|4\s?€/u)
    assert.deepEqual(saves.map(row=>row.p_revision),[1],'viewing latest never writes')
    await click(button(keepLabel))
    assert.equal(await tariffField.inputValue(),'3.00')
    assert.deepEqual(saves.map(row=>row.p_revision),[1],'keeping draft never writes')
    await click(save)
    await page.getByText(savedLabel,{exact:true}).waitFor()
    assert.deepEqual(saves.map(row=>[row.p_revision,row.p_voucher,row.p_event]),[[1,300,eventId],[2,300,eventId]])

    if(locale==='nl'&&!mobile||locale==='fr'&&mobile){
     await tariffField.fill('5.00')
     revision=4;voucherCents=600
     await click(save)
     await read.waitFor()
     await click(read)
     await button(useLabel).waitFor()
     await click(button(useLabel))
     assert.equal(await tariffField.inputValue(),'6.00')
     assert.deepEqual(saves.map(row=>row.p_revision),[1,2,3],'using saved settings cancels the draft without a fourth write')
    }
    if(locale==='en'&&mobile){
     await tariffField.fill('5.00')
     revision=4;mode='eventpay';locked=true
     await click(save)
     await read.waitFor()
     await click(read)
     await button(useLabel).waitFor()
     assert.equal(await button(keepLabel).count(),0)
     assert.equal(await save.isDisabled(),true)
     assert.equal(await tariffField.inputValue(),'5.00','locked latest revision stays read-only until explicit discard')
     await click(button(useLabel))
     await page.locator('[data-token-settings]').waitFor({state:'detached'})
     assert.deepEqual(saves.map(row=>row.p_revision),[1,2,3],'adopting EventPay never writes')
    }
    await tariffEvidence?.finish(page)
    const [workLabel,applyLabel,checkLabel,reconcileLabel,applyFailed]=layouts[locale]
    const registerUrl=path+'?tab=register&scope=event&event='+eventId
    await registerEvidence?.start(page)
    await go(registerUrl)
    const catalog=page.locator('[data-live-register-catalog]')
    const chooseWork=catalog.getByLabel(workLabel,{exact:true})
    const [catalogFailed,retryCatalog]=loadCatalogMessages[locale]
    hangSnapshot=true
    const stalledCatalogue=page.waitForRequest(r=>r.url().endsWith('/upt_own_register_admin_snapshot')&&r.method()==='POST')
    await chooseWork.selectOption(failedDesk)
    await stalledCatalogue
    await page.clock.fastForward(8000)
    await catalog.getByRole('alert').getByText(catalogFailed,{exact:false}).waitFor()
    hangSnapshot=false
    assert.equal(page.url(),registerUrl)
    assert.equal(await chooseWork.inputValue(),failedDesk)
    assert.deepEqual(await chooseWork.locator('option').evaluateAll(nodes=>nodes.map(node=>node.value)),['',workplace,failedDesk])
    assert.equal((await catalog.locator('[data-admin-register-grid]').filter({visible:true}).count()),0)
    // Retrying reads only the selected workplace. The healthy workplace is
    // still selectable even after a second failure, without a write/reload.
    const retryStart=requests.length
    await Promise.all([page.waitForResponse(response=>response.url().endsWith('/upt_own_register_admin_snapshot')),
     click(catalog.getByRole('button',{name:retryCatalog,exact:true}))])
    assert.deepEqual(requests.slice(retryStart).filter(x=>x.key==='upt_own_register_admin_snapshot').map(x=>x.args),
     [{p_event:eventId,p_workplace:failedDesk}])
    assert.deepEqual(layoutCalls,[])
    malformedCatalogue=true
    const corruptStart=requests.length
    await chooseWork.selectOption(workplace)
    const snapshotError=catalog.getByRole('alert').getByText(catalogFailed,{exact:false})
    await snapshotError.waitFor({timeout:3500})
    assert.equal(await catalog.locator('[data-admin-register-grid]').filter({visible:true}).count(),0,
     'an invalid tile cannot be silently discarded to show an editable partial register')
    assert.equal(page.url(),registerUrl)
    assert.equal(await chooseWork.inputValue(),workplace)
    assert.deepEqual(layoutCalls,[],'no layout access or write while the catalogue is uncertain')
    assert.deepEqual(requests.slice(corruptStart).filter(x=>x.key.startsWith('upt_own_register_')).map(x=>x.key),
     ['upt_own_register_admin_snapshot'],'a rejected catalogue must not load photos')
    malformedCatalogue=false
    await click(catalog.getByRole('button',{name:retryCatalog,exact:true}))
    await snapshotError.waitFor({state:'hidden'})
    assert.deepEqual(requests.slice(corruptStart).filter(x=>x.key==='upt_own_register_admin_snapshot').map(x=>x.args),
     Array.from({length:2},()=>({p_event:eventId,p_workplace:workplace})))
    assert.equal(await catalog.getByRole('alert').count(),0)
    const apply=button(applyLabel),check=button(checkLabel)
    await click(apply)
    await page.getByText(applyFailed,{exact:false}).waitFor()
    assert.equal(await apply.count(),0,'no write while assignment is unconfirmed')
    // A successful HTTP status is not proof of an empty register. A partial
    // response must never let a second mutation replace an unconfirmed layout.
    for(const partial of [[],{id:layout,name:'Synthetic layout',state:'pending'}]){
     partialLayoutStatus=partial
     const beforePartial=layoutCalls.length
     await Promise.all([page.waitForResponse(response=>response.url().endsWith('/upt_register_layout_event_status')),click(check)])
     await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
     assert.equal(await check.count(),1,'partial layout status keeps read-only recovery available')
     assert.equal(await apply.count(),0,'partial layout status cannot reopen apply')
     assert.equal(await button(reconcileLabel).count(),0,'partial layout status cannot reconcile')
     assert.deepEqual(layoutCalls.slice(beforePartial).map(({key})=>key),['upt_register_layout_event_status'])
    }
    partialLayoutStatus=null
    const afterUnknown=layoutCalls.length
    await click(check)
    await page.getByText('Synthetic layout:',{exact:false}).waitFor()
    assert.deepEqual(layoutCalls.slice(afterUnknown).map(({key})=>key),['upt_register_layout_event_status'],'retry only reads the committed status')
    assert.equal(await apply.count(),0)
    await Promise.all([page.waitForResponse(response=>response.url().endsWith('/upt_register_layout_event_recheck')),click(button(reconcileLabel))])
    assert.deepEqual(layoutCalls.filter(x=>x.key==='upt_register_layout_event_assign').map(x=>x.args),
     [{p_event:eventId,p_workplace:workplace,p_station:'bar',p_layout:layout}])
    assert.deepEqual(layoutCalls.filter(x=>x.key==='upt_register_layout_event_recheck').map(x=>x.args),
     [{p_event:eventId,p_workplace:workplace,p_station:'bar'}],'only the explicit pending action may reconcile')
    const [savedLayoutLabel,replaceLabel,cancelLabel,confirmLabel,backLabel]=pendingLabels[locale]
    const picker=catalog.locator('[data-event-layout-picker]')
    const chooseLayout=picker.getByLabel(savedLayoutLabel,{exact:true})
    const replace=picker.getByRole('button',{name:replaceLabel,exact:true})
    const cancel=picker.getByRole('button',{name:cancelLabel,exact:true})
    assert.equal(await replace.isDisabled(),true,'an explicit different choice is mandatory')
    await chooseLayout.selectOption(alternative)
    await click(replace)
    await picker.getByRole('alert').waitFor()
    assert.equal(await replace.count(),0,'lost reply blocks repeating the write')
    assert.equal(await cancel.count(),0)
    const recoveryStart=layoutCalls.length
    await click(check)
    await picker.getByText('Replacement:',{exact:false}).waitFor()
    assert.deepEqual(layoutCalls.slice(recoveryStart).map(x=>x.key),['upt_register_layout_event_status'])
    const confirmation=picker.getByRole('button',{name:confirmLabel,exact:true})
    const pendingWrites=()=>layoutCalls.filter(x=>x.key==='upt_register_layout_event_change_pending').map(x=>x.args)
    await click(cancel)
    await confirmation.waitFor()
    await click(picker.getByRole('button',{name:backLabel,exact:true}))
    assert.equal(pendingWrites().length,1,'back does not cancel the stored choice')
    await click(cancel)
    await click(confirmation)
    await apply.waitFor()
    assert.equal(await cancel.count(),0)
    assert.deepEqual(pendingWrites(),[
     {p_event:eventId,p_workplace:workplace,p_station:'bar',p_generation:generation,p_layout:alternative},
     {p_event:eventId,p_workplace:workplace,p_station:'bar',p_generation:nextGeneration,p_layout:null},
    ])
    await registerEvidence?.finish(page)
    await registerEvidence?.start(page)
    showPhotos=true
    photoMode='hang'
    await go(registerUrl)
    const photoRead=()=>page.waitForRequest(r=>r.url().endsWith('/upt_own_register_admin_photos')&&r.method()==='POST')
    const stalledPhoto=photoRead()
    await chooseWork.selectOption(workplace)
    await stalledPhoto
    await page.clock.fastForward(5000)
    const [photoWarning,reloadPhotos,tileName]=photoLabels[locale]
    const [saveRejected,tileColor,saveTileLabel]=catalogMutationLabels[locale]
    const warning=catalog.getByRole('alert').getByText(photoWarning,{exact:false})
    await warning.waitFor()
    const tile=catalog.getByRole('button',{name:'Synthetic water',exact:true})
    await click(tile)
    const name=catalog.getByLabel(tileName,{exact:true})
    await name.fill('Unsaved tile label')
    const photoRetryStart=requests.length
    const reload=catalog.getByRole('button',{name:reloadPhotos,exact:true})
    const stalledRetry=photoRead()
    await click(reload)
    await stalledRetry
    await page.clock.fastForward(5000)
    await page.waitForFunction(()=>!document.querySelector('[data-register-photo-retry]')?.disabled)
    assert.equal(await warning.count(),1)
    assert.equal(await name.inputValue(),'Unsaved tile label')
    photoMode='wrong'
    await Promise.all([page.waitForResponse(response=>response.url().endsWith('/upt_own_register_admin_photos')),click(reload)])
    await page.waitForFunction(()=>!document.querySelector('[data-register-photo-retry]')?.disabled)
    assert.equal(await warning.count(),1,'foreign photo does not confirm the requested image')
    assert.equal(await tile.locator('img').count(),0)
    photoMode='ok'
    await click(reload)
    await warning.waitFor({state:'hidden'})
    assert.equal(await name.inputValue(),'Unsaved tile label','photo recovery keeps the open tile draft')
    assert.equal(await tile.locator('img[src^="data:image/jpeg;base64,"]').count(),1)
    await tile.locator('img').evaluate(img=>img.decode())
    assert.equal(page.url(),registerUrl)
    assert.deepEqual(requests.slice(photoRetryStart).filter(x=>x.key.startsWith('upt_own_register_')).map(({key,args})=>({key,args})),
     Array.from({length:3},()=>({key:'upt_own_register_admin_photos',args:{p_event:eventId,p_workplace:workplace,p_tiles:[photoTile]}})),
     'photo retry reads only the confirmed tile and never saves or reloads the catalog')
    // Changing visible tile details must require an explicit save. Refused
    // writes preserve the draft and give a save error rather than a load error.
    await catalog.getByLabel(tileColor,{exact:true}).fill('#0055aa')
    const saveTile=catalog.getByRole('button',{name:saveTileLabel,exact:true})
    const localInput=catalog.locator('input[type=file]')
    const localPhoto={name:'fixture.jpg',mimeType:'image/jpeg',buffer:Buffer.from(image,'base64')}
    const decodeStarted=page.waitForFunction(()=>window.fixtureStalledPhoto===true)
    await page.evaluate(()=>{
     const decode=HTMLImageElement.prototype.decode
     HTMLImageElement.prototype.decode=function(){
      if(this.src.startsWith('blob:')){
       HTMLImageElement.prototype.decode=decode
       window.fixtureStalledPhoto=true
       return new Promise(()=>{})
      }
      return decode.call(this)
     }
    })
    await localInput.setInputFiles(localPhoto)
    await decodeStarted
    assert.equal(await saveTile.isDisabled(),true)
    await page.clock.fastForward(5100)
    const photoError=catalog.getByRole('alert').getByText(localPhotoErrors[locale],{exact:true})
    await photoError.waitFor()
    assert.equal(await localInput.inputValue(),'','the same file can now be chosen again')
    assert.equal(await name.inputValue(),'Unsaved tile label')
    assert.equal(await catalog.getByLabel(tileColor,{exact:true}).inputValue(),'#0055aa')
    assert.equal(page.url(),registerUrl)
    await localInput.setInputFiles(localPhoto)
    await photoError.waitFor({state:'hidden'})
    await page.waitForFunction(()=>Array.from(document.querySelectorAll('input[type=file]'))
     .some(input=>input.closest('form')?.querySelector('button[type=submit]:enabled')))
    assert.deepEqual(tileWrites,[],'local photo retry never saves the tile')
    await localInput.setInputFiles([])
    const write={p_event:eventId,p_workplace:workplace,p_station:'bar',p_tile:photoTile,p_inventory:'fixture-water',
     p_menu:'softs',p_label:'Unsaved tile label',p_description:'',p_color:'#0055aa',p_price:1,p_photo_jpeg:null}
    assert.deepEqual(tileWrites,[])
    rejectTileSave=true
    await click(saveTile)
    await catalog.getByRole('alert').getByText(saveRejected,{exact:true}).waitFor()
    assert.equal(await name.inputValue(),'Unsaved tile label')
    assert.equal(await catalog.getByLabel(tileColor,{exact:true}).inputValue(),'#0055aa')
    assert.equal(await tile.count(),1)
    assert.deepEqual(tileWrites,[write])
    rejectTileSave=false
    wrongTileReceipt=true
    const checkRegisterLabel={nl:'Kassa opnieuw controleren',en:'Check register again',fr:'Vérifier de nouveau la caisse',de:'Kasse erneut prüfen'}[locale]
    await click(saveTile)
    const checkRegister=catalog.getByRole('button',{name:checkRegisterLabel,exact:true})
    await checkRegister.waitFor()
    assert.equal(await name.inputValue(),'Unsaved tile label')
    assert.deepEqual(tileWrites,[write,write])
    wrongTileReceipt=false
    await click(checkRegister)
    await name.waitFor()
    assert.equal(await name.inputValue(),'Unsaved tile label')
    assert.deepEqual(tileWrites,[write,write],'checking does not replay the save')
    failTileRefresh=true
    await click(saveTile)
    const checkRefreshedCatalogue=catalog.getByRole('button',{name:retryCatalog,exact:true})
    await checkRefreshedCatalogue.waitFor()
    assert.equal(await name.inputValue(),'Unsaved tile label','a failed refresh must not discard the editor')
    failTileSnapshot=failTileRefresh=false
    await click(checkRefreshedCatalogue)
    await name.waitFor()
    assert.equal(await name.inputValue(),'Unsaved tile label')
    assert.deepEqual(tileWrites,[write,write,write],'refreshing does not duplicate the save')
    await click(saveTile)
    await catalog.getByRole('button',{name:'Unsaved tile label',exact:true}).waitFor()
    await name.waitFor({state:'detached'})
    assert.equal(await catalog.getByRole('alert').count(),0)
    assert.deepEqual(tileWrites,[write,write,write,write])
    await registerEvidence?.finish(page)

    // Choosing an in-house register only prepares it. Two prerequisites
    // must be satisfied before the separate explicit activation can write.
    checkoutFixture={station:null,configuredBy:null,enabled:false,tariffReady:false,hasTile:false}
    const [prepareLabel,drinkLabel,enableLabel,disableLabel,salesOff,salesOn,needTariff,needTile]=checkoutLabels[locale]
    const prepare=catalog.getByRole('button',{name:prepareLabel+' · '+drinkLabel,exact:true})
    const activate=catalog.getByRole('button',{name:enableLabel,exact:true})
    const deactivate=catalog.getByRole('button',{name:disableLabel,exact:true})
    const makeArgs=p_enabled=>({p_event:eventId,p_workplace:workplace,p_station:'bar',p_mode:'own',p_enabled})
    await registerEvidence?.start(page)
    await go(registerUrl)
    await chooseWork.selectOption(workplace)
    assert.equal(await activate.count(),0)
    await click(prepare)
    await catalog.getByText(salesOff,{exact:true}).waitFor()
    await catalog.getByText(needTariff,{exact:true}).waitFor()
    assert.equal(await activate.isDisabled(),true)
    assert.deepEqual(configureCalls,[makeArgs(false)])
    await registerEvidence?.finish(page)

    checkoutFixture.tariffReady=true
    await registerEvidence?.start(page)
    await go(registerUrl)
    await chooseWork.selectOption(workplace)
    await catalog.getByText(needTile,{exact:true}).waitFor()
    assert.equal(await activate.isDisabled(),true)
    assert.deepEqual(configureCalls,[makeArgs(false)])
    await registerEvidence?.finish(page)

    checkoutFixture.hasTile=true
    checkoutFixture.reject=true
    await registerEvidence?.start(page)
    await go(registerUrl)
    await chooseWork.selectOption(workplace)
    await click(activate)
    await catalog.getByRole('alert').getByText(saveRejected,{exact:true}).waitFor()
    assert.equal(await deactivate.count(),0)
    assert.deepEqual(configureCalls,[makeArgs(false),makeArgs(true)])
    checkoutFixture.reject=false
    checkoutFixture.loseRead=true
    await click(activate)
    const retrySnapshot=catalog.getByRole('button',{name:retryCatalog,exact:true})
    await retrySnapshot.waitFor()
    assert.equal(await activate.count(),0)
    assert.equal(await deactivate.count(),0,'no write options until persisted state is confirmed')
    checkoutFixture.failRead=false
    checkoutFixture.loseRead=false
    const beforeRead=requests.length
    await click(retrySnapshot)
    await catalog.getByText(salesOn,{exact:true}).waitFor()
    assert.deepEqual(requests.slice(beforeRead).filter(({key})=>key.startsWith('upt_own_register_')).map(({key,args})=>({key,args})),
     [{key:'upt_own_register_admin_snapshot',args:{p_event:eventId,p_workplace:workplace}}])
    assert.deepEqual(configureCalls,[makeArgs(false),makeArgs(true),makeArgs(true)])
    await click(deactivate)
    await catalog.getByText(salesOff,{exact:true}).waitFor()
    assert.equal(await activate.isEnabled(),true)
    assert.deepEqual(configureCalls,[makeArgs(false),makeArgs(true),makeArgs(true),makeArgs(false)])
    assert.equal(page.url(),registerUrl)
    await registerEvidence?.finish(page)
    checkoutFixture=null

    // Start from a saved plan and verify the actual editor controls without
    // affecting previous fixture revisions or a real register.
    mode=null;locked=false;revision=10;voucherCents=300;amounts=defaultSettings.amounts
    const beforeEdits=saves.length,validTariffUrl=path+'?tab=tokens&event='+eventId
    await tariffEvidence?.start(page)
    await go(validTariffUrl)
    const [tileLabel,addLabel,earlierLabel,laterLabel,removeLabel,invalidLabel]=tileEditLabels[locale]
    const form=page.locator('[data-token-settings]')
    const tileField=(index)=>form.getByLabel(tileLabel+' '+index,{exact:true})
    const tileAction=(label,index)=>form.getByRole('button',{name:label+' · '+tileLabel+' '+index,exact:true})
    const tileValues=()=>form.locator('fieldset fieldset input').evaluateAll(nodes=>nodes.map(node=>node.value))
    await tileField(5).waitFor()
    assert.equal(await tileAction(earlierLabel,1).isDisabled(),true)
    assert.equal(await tileAction(laterLabel,5).isDisabled(),true)
    await click(form.getByRole('button',{name:addLabel,exact:true}))
    await tileField(6).fill('15.00')
    await click(tileAction(earlierLabel,6))
    assert.deepEqual(await tileValues(),['2.00','5.00','10.00','20.00','15.00','50.00'])
    await click(tileAction(laterLabel,5))
    assert.deepEqual(await tileValues(),['2.00','5.00','10.00','20.00','50.00','15.00'])
    await click(tileAction(earlierLabel,6))
    await click(tileAction(removeLabel,2))
    assert.deepEqual(await tileValues(),['2.00','10.00','20.00','15.00','50.00'])
    await tileField(4).fill('20.00')
    await click(save)
    await form.getByRole('alert').getByText(invalidLabel,{exact:true}).waitFor()
    assert.equal(saves.length,beforeEdits)
    await tileField(4).fill('15.00')
    await click(save)
    await form.getByText(savedLabel,{exact:true}).waitFor()
    assert.equal(saves.length,beforeEdits+1)
    assert.equal(saves.at(-1).p_event,eventId)
    assert.equal(saves.at(-1).p_revision,10)
    assert.deepEqual(saves.at(-1).p_tiles,[200,1000,2000,1500,5000])
    await tariffEvidence?.finish(page)
    await go(validTariffUrl)
    await tileField(5).waitFor()
    assert.deepEqual(await tileValues(),['2.00','10.00','20.00','15.00','50.00'])
    console.log('PASS isolated signed cash settings stale event, token tile edits, tariff revision, layout, photo and activation recovery',locale,mobile?'mobile':'desktop')

   }finally{await ctx.close()}
  }))
  const failure=results.find(result=>result.status==='rejected')
  if(failure)throw failure.reason
 }
 tariffEvidence?.write()
 registerEvidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
