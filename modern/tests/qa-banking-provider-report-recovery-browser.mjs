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
const labelsOnly=process.env.UPT_BANK_PROVIDER_LABELS_ONLY==='1'
const pontoOnly=process.env.UPT_BANK_PONTO_ACCOUNTS_ONLY==='1'
const pontoBefore=process.env.UPT_BANK_PONTO_ACCOUNTS_BEFORE==='1'
const pontoCopy={
 nl:['Ponto · Banktransacties ophalen','Rekeningen laden…','Rekeningen ophalen mislukt. Controleer de Ponto-verbinding of banktoestemming.','Rekeningen vernieuwen','Banktransacties ophalen'],
 fr:['Ponto · Importer les opérations bancaires','Chargement des comptes…',"Impossible de charger les comptes. Vérifiez Ponto ou l'autorisation bancaire.",'Actualiser les comptes','Importer les opérations'],
 en:['Ponto · Import bank transactions','Loading accounts…','Could not load accounts. Check your Ponto connection or account consent.','Refresh accounts','Fetch bank transactions'],
 de:['Ponto · Bankbuchungen abrufen','Konten werden geladen…','Konten konnten nicht geladen werden. Ponto-Zugang oder Zustimmung prüfen.','Konten aktualisieren','Bankbuchungen abrufen'],
}
const pontoAccounts=['123e4567-e89b-42d3-a456-426614174000','123e4567-e89b-42d3-a456-426614174001']

const labelCopy={
 nl:['Evenementnamen zijn niet beschikbaar.','Evenementnamen opnieuw laden'],
 fr:['Les noms des événements sont indisponibles.','Recharger les noms des événements'],
 en:['Event names are unavailable.','Reload event names'],
 de:['Eventnamen sind nicht verfügbar.','Eventnamen neu laden'],
}
const oldMappedName='Fixture older mapped event'
const paymentSummaryOnly=process.env.UPT_BANK_PAYMENT_SUMMARY_ONLY==='1'
const unreadableFile={
 nl:'Het CSV-bestand kon niet gelezen worden. Selecteer het opnieuw.',
 fr:'Le fichier CSV n’a pas pu être lu. Sélectionnez-le à nouveau.',
 en:'The CSV file could not be read. Select it again.',
 de:'Die CSV-Datei konnte nicht gelesen werden. Wähle sie erneut aus.',
}
const stallSelectedCsv=()=>{
 const original=File.prototype.text
 File.prototype.text=function(){
  if(!this.name.startsWith('retry-file-')||window.releaseStalledCsv)return original.call(this)
  return new Promise(resolve=>{window.releaseStalledCsv=()=>original.call(this).then(resolve)})
 }
}
const providerFileOnly=process.env.UPT_PROVIDER_CSV_FILE_READ_ONLY==='1'
const providerConfirmOnly=process.env.UPT_PROVIDER_CSV_CONFIRMATION_ONLY==='1'
const nativeImport=providerConfirmOnly?(await import('../src/api/native-provider-mutations.ts')).nativeProviderTransactionsImport:null
const providerReceiptCopy={
 nl:'Opslag kon niet worden bevestigd. Controleer het rapport vóór je hetzelfde bestand opnieuw probeert.',
 fr:'L’enregistrement n’a pas pu être confirmé. Vérifiez le rapport avant de réessayer avec le même fichier.',
 en:'The save could not be confirmed. Check the report before retrying the same file.',
 de:'Die Speicherung konnte nicht bestätigt werden. Prüfe den Bericht, bevor du dieselbe Datei erneut versuchst.',
}
const bankCsvOnly=process.env.UPT_BANK_CSV_RECOVERY_ONLY==='1'
const bankCsvCopy={
 nl:['Bankafschriften en factuurafstemming','Banktransacties importeren','Het CSV-bestand kon niet worden gelezen. Selecteer het opnieuw.','Opslaan niet bevestigd. Vernieuw de gegevens voor je opnieuw probeert.','Gegevens vernieuwen'],
 fr:['Relevés bancaires et rapprochement des factures','Importer les transactions','Impossible de lire le fichier CSV. Sélectionnez-le de nouveau.','Enregistrement non confirmé. Actualisez les données avant de réessayer.','Actualiser'],
 en:['Bank statements and invoice matching','Import bank transactions','The CSV file could not be read. Select it again.',"Saving wasn't confirmed. Refresh the data before trying again.",'Refresh data'],
 de:['Kontoauszüge und Rechnungsabgleich','Banktransaktionen importieren','Die CSV-Datei konnte nicht gelesen werden. Wähle sie erneut aus.','Speichern nicht bestätigt. Aktualisiere die Daten, bevor du es erneut versuchst.','Aktualisieren'],
}
const bankCsv='transaction_id,booked_on,direction,amount,currency,payment_reference,description\nFIXTURE-1,2026-03-01,credit,3.55,EUR,Ref 1,Synthetic deposit\n'
const settlementOnly=process.env.UPT_BANK_SETTLEMENT_ONLY==='1'
const longHistory=process.env.UPT_BANK_SETTLEMENT_LONG_HISTORY==='1'
const rows=Array.from({length:501},(_,n)=>({id:'10000000-0000-4000-8000-'+(n+1).toString(16).padStart(12,'0'),
 event_id:eventId,provider:'eventix',status:'paid',amount_cents:500,transaction_id:'T-'+(n+1)}))
const bankId='20000000-0000-4000-8000-000000000001'
const navigation={nl:['Vorige','Volgende'],fr:['Précédente','Suivante'],en:['Previous','Next'],de:['Zurück','Weiter']}
const evidence=process.env.UPT_LOCAL_ROUTE_SOURCE_MAP==='1'?await builtBrowserChunkEvidence({
 root:resolve(import.meta.dirname,'../..'),dist:root,origin,fixture:providerConfirmOnly?'provider-import-confirmation-routed':bankCsvOnly?'bank-csv-recovery-routed':pontoOnly?'ponto-account-retry-routed':longHistory?'provider-settlement-page-routed':settlementOnly?'provider-settlement-retry-routed':'provider-transaction-report-routed',
 tracked:bankCsvOnly?['components/administration/bank-statement-workspace.tsx','lib/request-deadline.ts']:pontoOnly?['components/administration/ponto-bank-import.tsx']:settlementOnly||longHistory?['components/administration/provider-bank-settlement-workspace.tsx','lib/request-deadline.ts']:
  ['components/administration/provider-transaction-workspace.tsx','lib/administration/provider-transaction-overview.ts'],
}):null
const settlementCopy={
 nl:['Provideruitbetalingen koppelen aan bank','Vernieuwen','Register onvolledig of niet beschikbaar.','Geen beschikbare bank- of providerregels.'],
 fr:['Rapprocher les virements fournisseurs','Actualiser','Registre incomplet ou indisponible.','Aucune transaction ou crédit disponible.'],
 en:['Match provider payouts to bank credits','Refresh data','Register incomplete or unavailable.','No eligible bank or provider records.'],
 de:['Anbieterauszahlungen mit Bankgutschriften abgleichen','Aktualisieren','Register unvollständig oder nicht verfügbar.','Keine verfügbaren Bank- oder Anbietertransaktionen.'],
}
const labels={nl:'Overzicht opnieuw laden',en:'Reload report',fr:'Recharger le rapport',de:'Bericht neu laden'}
const mapping={id:'09f2211b-304a-4862-949d-fa6ecf150fd9',provider:'eventpay',external_event_id:'RAVE-FIXTURE',event_id:labelsOnly?previousEventId:eventId,enabled:true}
const source='transaction_id,external_event_id,category,sale_reference,status,amount,currency,occurred_at\nTEST-1,RAVE-FIXTURE,bar,ORDER-1,paid,8.00,EUR,2026-12-05T12:00:00Z\n'
const totals={bar:800,merch:0,tokens:0,tickets:0,topups:0}
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 const checkProfile=async([locale,retry],mobile)=>{
  const ctx=await browser.newContext({locale,viewport:{width:mobile?390:1280,height:844},serviceWorkers:'block',isMobile:mobile,hasTouch:mobile})
  const page=await ctx.newPage()
  let releaseSettlement=()=>{}
  try{
   if(settlementOnly||bankCsvOnly||providerFileOnly)await page.clock.install()
   if(providerFileOnly)await page.addInitScript(stallSelectedCsv)
   if(bankCsvOnly)await page.addInitScript(()=>{
    const fileText=File.prototype.text
    File.prototype.text=function(){
     if(this.name!=='held.csv')return fileText.call(this)
     window.finishHeldBankCsv=null
     return new Promise(resolve=>{window.finishHeldBankCsv=()=>fileText.call(this).then(resolve)})
    }
   })
   if(paymentSummaryOnly)await page.addInitScript(()=>{
    const real=window.setTimeout.bind(window)
    window.setTimeout=(fn,ms,...args)=>real(fn,ms===3250?650:ms,...args)
   })
   if(pontoOnly)await page.addInitScript(()=>{
    const real=window.setTimeout.bind(window)
    window.setTimeout=(fn,ms,...args)=>real(fn,ms===12000?1250:ms,...args)
   })
   await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
   await ctx.routeWebSocket('**/*',ws=>ws.close())
   let changes=0,mode='ready',reportReads=0,settlementReads=0,eventLabelReads=0,labelFailure=false
   let paymentFault='', paymentReads={payments:0,reminders:0}
   let pontoMode='held',pontoReads=0,bankWrites=0,bankReads=0
   let providerStage='mapping',providerLookups=0,providerWrites=0
   await ctx.route('**/*',async r=>{
    const loc=new URL(r.request().url()),method=r.request().method(),key=loc.pathname.split('/').at(-1)
    if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
    if(loc.origin===origin&&method==='POST'&&loc.pathname==='/api/migration/view-data'){
     const key=r.request().postDataJSON().id
     return r.fulfill({json:{value:key==='external-services-view'?{access:{ok:false},lookup:{available:false,rows:[]},events:null,oauthStorageReady:false,weeztixReady:false,oauthReady:{sumup:false,peppol:false}}:[]}})
    }
    if(bankCsvOnly&&loc.origin===origin&&key==='bank-statements'){
     if(method==='GET'){bankReads++;return r.fulfill({json:{statements:[],invoices:[],existingPayments:[],canApprove:true}})}
     assert.equal(method,'POST')
     bankWrites++
     return r.fulfill({status:503,json:{error:mode==='unreadable-bank-csv'?'bank_file_unreadable':'unexpected_import_result'}})
    }
    if(pontoOnly&&loc.origin===origin&&loc.pathname==='/api/administration/integrations/ponto'){
     if(method!=='GET'){changes++;return r.abort()}
     pontoReads++
     if(pontoMode==='held')return
     if(pontoMode==='failed')return r.fulfill({status:503,json:{}})
     return r.fulfill({json:{accounts:pontoAccounts.map(id=>({id}))}})
    }
    if(loc.origin===origin&&method==='GET'&&key==='provider-settlements'){
     settlementReads++
     if(settlementOnly&&settlementReads%2===1){
      await new Promise(resolve=>{releaseSettlement=resolve})
      return r.abort().catch(()=>{})
     }
     const bankStatements=longHistory?[{id:bankId,booked_on:'2026-12-01',transaction_id:'Fixture credit',amount_cents:1000,payment_reference:'Fixture only'}]:[]
     return r.fulfill({json:{bankStatements,transactions:longHistory?rows:[],settlements:[],canApprove:true}})
    }
    if(loc.origin===origin&&method==='GET'&&key==='provider-mappings')return r.fulfill({json:{mappings:[mapping]}})
    if(nativeImport&&loc.origin===origin&&method==='POST'&&key==='provider-transactions'){
     changes++
     const lookup={eq(){return lookup},async maybeSingle(){providerLookups++;return providerStage==='mapping'?{data:mapping}:{data:mapping,error:null}}}
     const db={from(table){assert.equal(table,'admin_provider_event_mappings');return {select:()=>lookup}},async rpc(name,payload){
      providerWrites++
      assert.equal(name,'upt_import_admin_provider_transactions')
      assert.equal(payload.p_mapping,mapping.id)
      assert.deepEqual(payload.p_rows,[{transactionId:'TEST-1',category:'bar',saleReference:'ORDER-1',status:'paid',amountCents:800,occurredAt:'2026-12-05T12:00:00.000Z'}])
      return providerStage==='gateway'?{data:null,error:{code:'503'}}:{data:{inserted:1,skipped:0}}
     }}
     const request=new Request(loc.href,{method,headers:await r.request().allHeaders(),body:r.request().postDataBuffer()})
     const reply=await nativeImport(db,request)
     return r.fulfill({status:reply.status,json:await reply.json()})
    }
    if(loc.origin===origin&&method==='GET'&&key==='provider-transactions'){
     reportReads++
     const exceptions={conflicts:mode==='partial'?null:[],unmatched:[],duplicates:[],pending:[]}
     const report={events:[{eventId:labelsOnly?previousEventId:eventId,netCents:totals,paidCents:totals,refundedCents:{...totals,bar:0},acceptedTransactions:1}],exceptions,totals,acceptedCount:1}
     const coverage=mode==='invalid-eventpay-time'?[{eventId,count:1,lastTransactionAt:'2026-02-31T14:00:00Z',lastRecordedAt:null}]:[]
     return r.fulfill({json:{report,transactionCount:mode==='contradictory-empty'?0:1,eventPayRecordedCoverage:coverage}})
    }
    if((loc.origin===origin&&method==='POST')||(loc.origin===database&&(method==='PATCH'||method==='DELETE'||method==='PUT'||method==='POST'&&!loc.pathname.startsWith('/rest/v1/rpc/')))){changes++}
    if(loc.origin!==database)return r.fulfill({status:404,json:{}})
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
    if(method==='OPTIONS')return r.fulfill({status:204,headers})
    if(labelsOnly&&key==='events'&&loc.searchParams.get('id')?.startsWith('in.')){
     assert.equal(loc.searchParams.get('id'),'in.('+previousEventId+')')
     assert.equal(loc.searchParams.get('select'),'id,name')
     eventLabelReads++
     if(labelFailure)return r.fulfill({status:503,json:{code:'PGRST000',message:'PRIVATE diagnostic'},headers})
     return r.fulfill({status:200,json:[{id:previousEventId,name:oldMappedName}],headers})
    }
    const paymentSource=key==='admin_financial_payments'?'payments':key==='admin_payment_reminders'?'reminders':null
    if(paymentSummaryOnly&&paymentSource){
     paymentReads[paymentSource]++
     if(paymentFault==='stalled-'+paymentSource)return
     if(paymentFault==='malformed-'+paymentSource)return r.fulfill({headers,json:[{id:bankId}]})
     const sample=paymentSource==='payments'?{id:bankId,document_id:eventId,amount:42.17,paid_on:'2026-03-01'}:
      {id:bankId,document_id:eventId,status:'draft',reminder_number:1,subject:'Synthetic reminder',recipient_email:'fixture@example.invalid',created_at:'2026-03-01T10:00:00Z'}
     return r.fulfill({headers,json:paymentFault==='empty'?[]:[sample]})
    }
    let json=key==='upt_current_session_context'?[profile]:loc.pathname==='/auth/v1/user'?actor:
     key==='upt_is_admin'||key==='upt_can_manage_administration'||pontoOnly&&key==='upt_can_manage_integrations'?true:
     key==='upt_chat_unread_total'||key==='upt_notification_badge_count'?0:
     key==='events'?(labelsOnly?[event]:[event,{...event,id:previousEventId,name:'Fictief vorig evenement'}]):[]
    if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
    return r.fulfill({status:200,json,headers})
   })



   for(const path of ['/admin/management/banking','/portals/administration/modules/banking']){
    mode='ready'
    labelFailure=labelsOnly
    const before=reportReads
    const target=origin+path+'?fixture=finance'
    await evidence?.start(page)
    if(paymentSummaryOnly){
     const retryText={nl:'Opnieuw proberen',fr:'Réessayer',en:'Try again',de:'Erneut versuchen'}[locale]
     const panel=page.locator('[data-qa-control="office-payment-summary"]')
     const recovery=panel.locator('[data-qa-control="work-queue-summary-retry"]')
     const alert=recovery.getByRole('alert')
     const value=name=>panel.locator('[data-payment-summary-count="'+name+'"]')
     for(const source of ['payments','reminders'])for(const defect of ['stalled','malformed']){
      const other=source==='payments'?'reminders':'payments'
      paymentFault=defect+'-'+source
      paymentReads={payments:0,reminders:0}
      await page.goto(target,{waitUntil:'domcontentloaded'})
      await alert.waitFor({timeout:5000})
      assert.equal(await value(source).textContent(),'—')
      assert.equal(await value(other).textContent(),'1')
      assert.deepEqual(paymentReads,{payments:1,reminders:1})
      const link=recovery.getByRole('link',{name:retryText,exact:true})
      paymentFault='empty'
      await (mobile?link.tap():link.click())
      await value(source).filter({hasText:/^0$/}).waitFor()
      assert.equal(await value(other).textContent(),'0')
      assert.equal(await alert.count(),0)
      assert.equal(page.url(),target)
      assert.equal(changes,0)
      console.log('PASS payment register preserves independent results',defect,source,path,locale,mobile?'mobile':'desktop')
     }
     await evidence?.finish(page)
     continue
    }
    if(bankCsvOnly){
     const [title,save,readAgain,needsRefresh,refresh]=bankCsvCopy[locale]
     const panel=page.getByRole('region',{name:title,exact:true})
     const input=panel.locator('input[type=file]')
     const submit=panel.getByRole('button',{name:save,exact:true})
     const reload=panel.getByRole('button',{name:refresh,exact:true})
     const select=name=>input.setInputFiles({name,mimeType:'text/csv',buffer:Buffer.from(bankCsv)})
     const press=control=>mobile?control.tap():control.click()
     const beforeWrites=bankWrites
     await page.goto(target,{waitUntil:'domcontentloaded'})
     await input.waitFor()
     await input.and(panel.locator('input:enabled')).waitFor()
     await select('held.csv')
     await page.waitForFunction(()=>typeof window.finishHeldBankCsv==='function')
     assert.equal(await submit.isDisabled(),true)
     await page.clock.fastForward(6_050)
     await panel.getByText(readAgain,{exact:true}).waitFor()
     await page.evaluate(()=>window.finishHeldBankCsv())
     assert.equal(await submit.isDisabled(),true)
     assert.equal(bankWrites,beforeWrites)
     await select('valid.csv')
     mode='unreadable-bank-csv'
     await press(submit)
     await panel.getByText(readAgain,{exact:true}).waitFor()
     assert.equal(await input.isEnabled(),true)
     assert.equal(await submit.isDisabled(),true)
     assert.equal(bankWrites,beforeWrites+1)
     await select('valid.csv')
     mode='unknown-bank-csv'
     await press(submit)
     await panel.getByText(needsRefresh,{exact:true}).waitFor()
     assert.equal(await input.isDisabled(),true)
     assert.equal(await submit.isDisabled(),true)
     assert.equal(bankWrites,beforeWrites+2)
     const beforeRefresh=bankReads
     await press(reload)
     await input.and(panel.locator('input:enabled')).waitFor()
     await submit.and(panel.locator('button:enabled')).waitFor()
     assert.equal(bankReads,beforeRefresh+1)
     assert.equal(bankWrites,beforeWrites+2)
     assert.equal(page.url(),target)
     assert.equal(changes,0)
     await evidence?.finish(page)
     console.log('PASS bank CSV retry distinguishes unreadable file from uncertain import',path,locale,mobile?'mobile':'desktop')
     continue
    }
    if(pontoOnly){
     pontoMode='held'
     const [title,loading,failed,refreshName,importName]=pontoCopy[locale]
     const panel=page.getByRole('region',{name:title,exact:true})
     const press=control=>mobile?control.tap():control.click()
     const beforePonto=pontoReads
     await page.goto(target,{waitUntil:'domcontentloaded'})
     await panel.getByText(loading,{exact:true}).waitFor()
     if(pontoBefore){
      await assert.rejects(panel.getByRole('alert').waitFor({timeout:1500}),{name:'TimeoutError'})
      assert.equal(pontoReads,beforePonto+1)
      assert.equal(await panel.getByRole('button',{name:refreshName,exact:true}).count(),0)
      assert.equal(changes,0)
      await evidence?.finish(page)
      console.log('Reproduced: Ponto account lookup has no recovery while held',path,locale,mobile?'mobile':'desktop')
      continue
     }
     await panel.getByRole('alert').getByText(failed,{exact:true}).waitFor()
     const refreshButton=panel.getByRole('button',{name:refreshName,exact:true})
     const importButton=panel.getByRole('button',{name:importName,exact:true})
     assert.equal(await importButton.isDisabled(),true)
     pontoMode='ready'
     await press(refreshButton)
     const selected=panel.getByRole('combobox')
     await selected.waitFor()
     assert.equal(await importButton.isEnabled(),true)
     await selected.selectOption(pontoAccounts[1])
     pontoMode='failed'
     await press(refreshButton)
     await panel.getByText(failed,{exact:true}).waitFor()
     assert.equal(await importButton.isDisabled(),true)
     assert.equal(await selected.isDisabled(),true)
     pontoMode='ready'
     await press(refreshButton)
     await selected.waitFor()
     assert.equal(await selected.inputValue(),pontoAccounts[1])
     assert.equal(await importButton.isEnabled(),true)
     assert.equal(pontoReads,beforePonto+4)
     assert.equal(page.url(),target)
     assert.equal(changes,0)
     await evidence?.finish(page)
     console.log('PASS Ponto account retries keep same portal and preserve a verified selection',path,locale,mobile?'mobile':'desktop')
     continue
    }
    if(longHistory){
     const [title]=settlementCopy[locale]
     const [previous,next]=navigation[locale]
     await page.goto(target,{waitUntil:'domcontentloaded'})
     const section=page.getByRole('region',{name:title,exact:true})
     const dropdowns=section.getByRole('combobox')
     await dropdowns.first().selectOption(bankId)
     await dropdowns.nth(1).selectOption('eventix|'+eventId)
     const first=section.getByText('T-1 (paid)',{exact:true}).locator('xpath=..').getByRole('checkbox')
     await first.check()
     const forward=section.getByRole('button',{name:next,exact:true})
     for(let current=2;current<=6;current++){
      await forward.click()
      await section.getByText(current+' / 6',{exact:true}).waitFor()
     }
     assert.equal(await forward.isDisabled(),true)
     const final=section.getByText('T-501 (paid)',{exact:true}).locator('xpath=..').getByRole('checkbox')
     await final.check()
     await section.locator('textarea').fill('Verified fixture only')
     const approval=section.getByRole('button').filter({hasText:/Admin/})
     assert.equal(await approval.isEnabled(),true,'Both selected pages contribute to the two-row match')
     const backward=section.getByRole('button',{name:previous,exact:true})
     for(let current=5;current>=1;current--){
      await backward.click()
      await section.getByText(current+' / 6',{exact:true}).waitFor()
     }
     assert.equal(await backward.isDisabled(),true)
     assert.equal(await first.isChecked(),true)
     if(locale==='nl'&&!mobile&&path.startsWith('/admin/')){
      // Select all on the first five pages while keeping only 500 selected.
      // Remove the existing row 501 first; then ensure it can be selected
      // again as soon as one other row is removed.
      for(let current=2;current<=6;current++){
       await forward.click()
       await section.getByText(current+' / 6',{exact:true}).waitFor()
      }
      await final.uncheck()
      for(let current=5;current>=1;current--){
       await backward.click()
       await section.getByText(current+' / 6',{exact:true}).waitFor()
      }
      for(let current=1;current<=5;current++){
       await section.getByRole('checkbox',{name:'Getoonde pagina kiezen',exact:true}).check()
       await forward.click()
       await section.getByText((current+1)+' / 6',{exact:true}).waitFor()
      }
      assert.equal(await final.isDisabled(),true)
      await backward.click()
      await section.getByText('5 / 6',{exact:true}).waitFor()
      await section.getByText('T-500 (paid)',{exact:true}).locator('xpath=..').getByRole('checkbox').uncheck()
      await forward.click()
      await section.getByText('6 / 6',{exact:true}).waitFor()
      await final.check()
      assert.equal(await final.isChecked(),true)
     }
     assert.equal(changes,0,'Paging and preview must never approve a settlement')
     assert.equal(page.url(),target)
     await evidence?.finish(page)
     console.log('PASS provider row 501 reachable with selection across pages',path,locale,mobile?'mobile':'desktop')
     continue
    }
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
    if(providerConfirmOnly){
     const uploadsBefore=changes,lookupsBefore=providerLookups,writesBefore=providerWrites
     const save=workspace.getByRole('button',{name:({nl:'Transacties registreren',fr:'Enregistrer les transactions',en:'Record transactions',de:'Transaktionen erfassen'})[locale],exact:true})
     const warning=workspace.getByText(providerReceiptCopy[locale],{exact:true})
     await file.setInputFiles({name:'fixture.csv',mimeType:'text/csv',buffer:Buffer.from(source)})
     for(const [index,stage] of ['mapping','import','gateway'].entries()){
      providerStage=stage
      const response=page.waitForResponse(r=>r.url()===origin+'/api/administration/provider-transactions'&&r.request().method()==='POST')
      await tap(save)
      assert.equal((await response).status(),503)
      await warning.waitFor()
      assert.equal(changes,uploadsBefore+index+1)
      assert.equal(providerLookups,lookupsBefore+index+1)
      assert.equal(providerWrites,writesBefore+index)
      assert.equal(page.url(),target)
      assert.match(await file.inputValue(),/fixture\.csv$/)
      if(!index){
       const checked=page.waitForResponse(r=>r.url()===origin+'/api/administration/provider-transactions'&&r.request().method()==='GET')
       await tap(retryReport)
       assert.equal((await checked).status(),200)
      }
     }
     await evidence?.finish(page)
     console.log('PASS provider import requires confirmed mapping and receipt',path,locale,mobile?'mobile':'desktop')
     continue
    }
    if(providerFileOnly){
     const select=contents=>file.setInputFiles({name:'retry-file-provider.csv',mimeType:'text/csv',buffer:Buffer.from(contents)})
     const save=workspace.getByRole('button',{name:({nl:'Transacties registreren',fr:'Enregistrer les transactions',en:'Record transactions',de:'Transaktionen erfassen'})[locale],exact:true})
     const name={nl:'Import gecontroleerd',fr:'Import vérifié',en:'Import validated',de:'Import geprüft'}[locale]
     await select('invalid late data')
     await page.waitForFunction(()=>typeof window.releaseStalledCsv==='function')
     assert.equal(await save.isDisabled(),true)
     await page.clock.fastForward(6500)
     await workspace.getByText(unreadableFile[locale],{exact:true}).waitFor({timeout:1500})
     assert.equal(await file.inputValue(),'')
     await select(source)
     await workspace.getByText(name+":",{exact:false}).waitFor()
     await page.evaluate(()=>window.releaseStalledCsv())
     assert.equal(await save.isDisabled(),false)
     assert.equal(changes,0)
     await evidence?.finish(page)
     console.log('PASS stalled local provider CSV can be selected again',path,locale,mobile?'mobile':'desktop')
     continue
    }
    await file.setInputFiles({name:'fixture.csv',mimeType:'text/csv',buffer:Buffer.from(source)})
    if(labelsOnly){
     const [labelWarn,labelRetry]=labelCopy[locale]
     await workspace.getByText(labelWarn,{exact:true}).waitFor()
     const scopedBefore=eventLabelReads
     labelFailure=false
     await tap(workspace.getByRole('button',{name:labelRetry,exact:true}))
     await workspace.getByRole('option',{name:new RegExp(oldMappedName)}).waitFor({state:'attached'})
     await workspace.getByText(oldMappedName,{exact:true}).waitFor()
     assert.equal(eventLabelReads,scopedBefore+1)
     assert.equal(reportReads,before+1,'retrying labels must not reload the report')
     assert.match(await file.inputValue(),/fixture\.csv$/)
     assert.equal(await workspace.getByText(labelWarn,{exact:true}).count(),0)
     assert.equal(page.url(),target)
     assert.equal(changes,0)
     await evidence?.finish(page)
     console.log('PASS older event names and independent retry with CSV retained',path,locale,mobile?'mobile':'desktop')
     continue
    }
    mode='partial'
    await tap(retryReport)
    await report.getByRole('alert').waitFor({timeout:15000})
    assert.equal(await report.getAttribute('data-provider-report-state'),'failed')
    assert.equal(await link.count(),0)
    assert.match(await file.inputValue(),/fixture\.csv$/)
    mode='contradictory-empty'
    await tap(retryReport)
    await report.getByRole('alert').waitFor({timeout:15000})
    assert.equal(await report.getAttribute('data-provider-report-state'),'failed','a contradictory count is not an empty register')
    assert.equal(await link.count(),0)
    assert.match(await file.inputValue(),/fixture\.csv$/)
    mode='invalid-eventpay-time'
    const invalidReceipt=page.waitForResponse(r=>r.url()===origin+'/api/administration/provider-transactions')
    await tap(retryReport)
    await invalidReceipt
    await report.getByRole('alert').waitFor({timeout:15000})
    assert.equal(await link.count(),0,'An invalid EventPay instant cannot unlock exports')
    assert.match(await file.inputValue(),/fixture\.csv$/)
    mode='ready'
    await tap(retryReport)
    await link.waitFor({timeout:15000})
    assert.equal(await report.getAttribute('data-provider-report-state'),'ready')
    assert.match(await file.inputValue(),/fixture\.csv$/)
    assert.equal(reportReads,before+5)
    assert.equal(page.url(),target)
    assert.equal(changes,0,'Read-only report retries must not import or register transactions')
    await evidence?.finish(page)
    console.log('PASS partial or contradictory provider report recovery',path,locale,mobile?'mobile':'desktop')
   }
  }finally{releaseSettlement();await ctx.close()}
 }
 const profiles=Object.entries(labels).flatMap(entry=>[false,true].map(mobile=>[entry,mobile]))
 // Separate cookies, routes, fixture counters and coverage samples per context.
 const width=process.env.UPT_SERIAL_BANKING_PROFILES==='1'?1:2
 for(let from=0;from<profiles.length;from+=width){
  const outcomes=await Promise.allSettled(profiles.slice(from,from+width).map(([entry,mobile])=>checkProfile(entry,mobile)))
  for(const outcome of outcomes)if(outcome.status==='rejected')throw outcome.reason
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
