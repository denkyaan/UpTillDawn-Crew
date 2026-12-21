import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright'
import {builtBrowserChunkEvidence} from '../tooling/chromium-source-evidence.mjs'
import {nativeInvoiceLinesImport} from '../src/api/native-final-imports.ts'
import {peppolCopy,peppolReferenceHints,localeIndex} from '../../lib/administration/peppol-copy.ts'
const peppolBefore=process.env.UPT_PEPPOL_PREPARATION_BEFORE==='1',peppolOnly=peppolBefore||process.env.UPT_PEPPOL_PREPARATION_ONLY==='1'
const peppolHintsOnly=process.env.UPT_PEPPOL_FIELD_HINTS_ONLY==='1'
const peppolPageBefore=process.env.UPT_PEPPOL_PAGE_READ_BEFORE==='1',peppolPageOnly=peppolPageBefore||process.env.UPT_PEPPOL_PAGE_READ_ONLY==='1'


const financeLinesOnly=process.env.UPT_FINANCE_LINES_RECEIPT_ONLY==='1'
const historyRowsOnly=process.env.UPT_INVOICE_HISTORY_ROWS_ONLY==='1'
const financeScanOnly=process.env.UPT_FINANCE_REGISTER_SCAN_ONLY==='1'
const financeDeadlineOnly=financeScanOnly||process.env.UPT_FINANCE_REGISTER_DEADLINE_ONLY==='1'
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
const fileReadOnly=process.env.UPT_INVOICE_CSV_FILE_READ_ONLY==='1'
const importBefore=process.env.UPT_INVOICE_IMPORT_BEFORE==='1',importOnly=fileReadOnly||importBefore||process.env.UPT_INVOICE_IMPORT_ONLY==='1'
const importCopy={
 nl:['Factuurregels in één keer importeren','Regels toevoegen aan concept','Resultaat van de import niet bevestigd','Opnieuw proberen met hetzelfde bestand','Identiek bestand eerder geïmporteerd'],
 en:['Import invoice lines in bulk','Add lines to draft','Import outcome not confirmed','Retry with the same file','Identical file already imported'],
 fr:['Importer les lignes de facture en une fois','Ajouter les lignes au brouillon','Résultat de l’import non confirmé','Réessayer avec le même fichier','Fichier identique déjà importé'],
 de:['Rechnungspositionen gesammelt importieren','Positionen ergänzen','Importergebnis nicht bestätigt','Mit derselben Datei erneut versuchen','Identische Datei bereits importiert'],
}
let origin
const database='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,database,'DISPOSABLE_CI_DATABASE_REQUIRED')
const root=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)

const actorId='8bf9ce34-a2c7-4a1f-bfff-76b309e31be4', eventId='77aa86bc-306a-4f69-be21-2fcff741642d', shiftId='22712aba-2273-4ad0-9c0f-d0e828eb86e2', workplaceId='20894b90-415e-4e06-9b9c-38405d9e2764'
const actor={id:actorId,email:'office@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const profile={id:actorId,role:'admin',effective_role:'admin',approved:true,account_blocked:false,is_owner:false,full_name:'Fictieve medewerker',email:actor.email,verified_email:actor.email}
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
await new Promise(r=>server.listen(0,'127.0.0.1',r))
origin='http://127.0.0.1:'+server.address().port
const evidence=process.env.UPT_LOCAL_ROUTE_SOURCE_MAP==='1'?builtBrowserChunkEvidence({
 root:resolve(import.meta.dirname,'../..'),dist:root,origin,resetOnNavigation:true,fixture:peppolPageOnly?'peppol-page-read-routed':peppolOnly?'peppol-prepare-retry-routed':importOnly?'office-invoice-csv-recovery-routed':'office-invoice-detail-routed',
 tracked:[peppolPageOnly?'app/(app)/portals/administration/modules/invoices/[id]/peppol/page.tsx':peppolOnly?'components/administration/peppol-preparation.tsx':importOnly?'components/administration/invoice-line-csv-import.tsx':'app/(app)/portals/administration/modules/invoices/[id]/page.tsx'],
}):null
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 const copies={nl:['Vervallen openstaande facturen op deze pagina','Volgende'],fr:['Factures impayées échues sur cette page','Suivant'],en:['Overdue unpaid invoices on this page','Next'],de:['Überfällige unbezahlte Rechnungen auf dieser Seite','Weiter']}
 const g=(i)=>'635fed14-00f9-4add-ae55-'+String(i).padStart(12,'0')
 const records=Array.from({length:51},(_,i)=>({id:g(i+1),kind:'sales_invoice',status:i<50?'paid':'issued',gross_amount:10,currency:'EUR',due_date:'2025-01-01',issue_date:'2024-12-01',document_number:'INVOICE-FIXTURE-'+(i+1)}))
 const balanceBefore=process.env.UPT_FINANCE_BALANCE_BEFORE==='1', balancePath='/portals/administration/finance'
 const labels={
  nl:['Documentstanden konden niet volledig worden gecontroleerd.','Opnieuw controleren','Als betaald markeren','Annuleren','Openstaand saldo'],
  en:['Document balances could not be fully verified.','Check again','Mark as paid','Void','Outstanding balance'],
  fr:['Les soldes des documents n’ont pas pu être vérifiés.','Vérifier à nouveau','Marquer comme payé','Annuler','Solde restant'],
  de:['Die Dokumentensalden konnten nicht vollständig geprüft werden.','Erneut prüfen','Als bezahlt markieren','Stornieren','Offener Betrag'],
 }
 const data=records.slice(0,2).map((d,i)=>({...d,status:importOnly?'draft':'issued',document_number:'BALANCE-FIXTURE-'+(i+1),net_amount:10,tax_amount:0,
  counterparty_id:null,created_at:'2026-03-08T10:00:00Z',original_invoice_id:null,notes:null}))
 const first={id:data[0].id,paid_cents:'0',credited_cents:'0',outstanding_cents:'1000'}
 const second={id:data[1].id,paid_cents:'200',credited_cents:'0',outstanding_cents:'800'}
 const summary={documents:'2',drafts:'0',paid_cents:'200',outstanding_cents:'1800',overdue_cents:'1800',overdue_1_30:'0',overdue_31_60:'0',overdue_61_plus:'2'}
 const partialBefore=process.env.UPT_INVOICE_PARTIAL_BEFORE==='1'
 const loadCopy={
  nl:['Gegevens konden niet geladen worden','Betalingen getoond',"Creditnota's getoond",'Herinneringen getoond'],
  en:['Unable to load data','Payments displayed','Credit notes displayed','Reminders displayed'],
  fr:['Impossible de charger les données','Paiements affichés','Notes de crédit affichées','Rappels affichés'],
  de:['Daten konnten nicht geladen werden','Angezeigte Zahlungen','Angezeigte Gutschriften','Angezeigte Erinnerungen'],
 }
 const detailOnly=process.env.UPT_INVOICE_DETAIL_ONLY==='1',detailBefore=process.env.UPT_INVOICE_DETAIL_BEFORE==='1'
 const deadlineOnly=process.env.UPT_INVOICE_DETAIL_DEADLINE_ONLY==='1',deadlineBefore=process.env.UPT_INVOICE_DETAIL_DEADLINE_BEFORE==='1'
 const detailLabels={
  nl:['Opnieuw proberen','Historiek onvolledig','Afstemming niet beschikbaar zolang gegevens ontbreken','Nog openstaand na verrekening'],
  en:['Try again','Incomplete history','Reconciliation unavailable until all records are loaded','Outstanding after credits'],
  fr:['Réessayer','Historique incomplet','Rapprochement indisponible tant que les données sont incomplètes','Solde après compensation'],
  de:['Erneut versuchen','Unvollständiger Verlauf','Abgleich erst bei vollständigen Daten verfügbar','Offen nach Verrechnung'],
 }
 const paymentRows=Array.from({length:101},(_,i)=>({id:g(200+i),amount:i===0?0.02:0.01,paid_on:'2026-03-08',bank_reference:null,note:null}))
 const creditRows=Array.from({length:101},(_,i)=>({id:g(500+i),status:'issued',currency:'EUR',gross_amount:0.01,document_number:'CREDIT-'+i}))
 for(const [locale,[invoice,next]] of Object.entries(copies))for(const mobile of [false,true]){
  if((detailBefore||partialBefore||deadlineBefore||peppolPageBefore)&&(locale!=='nl'||mobile))continue
  const ctx=await browser.newContext({locale,serviceWorkers:'block',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
  try{
   await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
   await ctx.routeWebSocket('**/*',ws=>ws.close())
   let invalidLines=false
   let writes=0, finance=importOnly||financeDeadlineOnly||financeLinesOnly, balanceCase=importOnly||financeLinesOnly?'ready':'duplicate',detailCase=null,importMode='stall'
   const imports=[]
   let stalledRead, stalledRequests=0
   let peppolState='ready',peppolGets=0,peppolDownloads=0
   await ctx.route('**/*',async r=>{
    const loc=new URL(r.request().url()), method=r.request().method(), key=loc.pathname.split('/').at(-1)
    if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
    if(loc.origin===origin&&loc.pathname==='/api/migration/view-data'&&method==='POST'){
     const body=r.request().postDataJSON(); assert.equal(body.id,'external-services');return r.fulfill({status:200,json:{value:[]}})
    }
    if((peppolOnly||peppolPageOnly)&&loc.origin===origin&&loc.pathname==='/api/administration/peppol/prepare'){
     if(method==='GET'){
      assert.equal(loc.searchParams.get('documentId'),first.id)
      peppolGets++
      if(peppolState==='held')return
      if(peppolState==='unavailable')return r.fulfill({status:503,json:{error:'fixture only'}})
      if(peppolState==='unready')return r.fulfill({json:{ready:false,issues:[{path:'buyer.name',code:'required'}]}})
      return r.fulfill({json:{ready:true,issues:[]}})
     }
     assert.equal(method,'POST')
     assert.deepEqual(r.request().postDataJSON(),{documentId:first.id})
     peppolDownloads++
     if(peppolState==='not-xml')return r.fulfill({status:200,json:{unexpected:true}})
     return r.fulfill({contentType:'application/xml; charset=utf-8',body:'<Invoice>Local fixture only</Invoice>'})
    }
    if(importOnly&&loc.origin===origin&&loc.pathname==='/api/administration/finance/invoice-lines/import'){
     assert.equal(method,'POST')
     const request=new Request(loc,{method,headers:r.request().headers(),body:r.request().postDataBuffer()})
     const form=await request.clone().formData(),file=form.get('file')
     imports.push({documentId:form.get('documentId'),requestId:form.get('requestId'),filename:file.name,contents:await file.text()})
     if(importMode==='stall')return
     if(importMode==='wrong')return r.fulfill({status:200,json:{documentId:second.id,inserted:1,skipped:0}})
     if(importMode==='bad-count')return r.fulfill({status:200,json:{documentId:first.id,inserted:-1,skipped:2}})
     let attempts=0
     const response=await nativeInvoiceLinesImport({rpc(name,args){
      assert.equal(name,'upt_admin_import_invoice_lines_csv')
      assert.equal(args.p_request,form.get('requestId'))
      assert.equal(args.p_document,form.get('documentId'))
      attempts++
      const result=importMode==='unavailable'?{data:null,error:{code:'PGRST000'}}:
       {data:{documentId:first.id,inserted:0,skipped:1},error:null}
      return {retry(flag){assert.equal(flag,false);return this},abortSignal(signal){assert.equal(signal.aborted,false);return Promise.resolve(result)}}
     }},request)
     assert.equal(attempts,1)
     assert.equal(response.status,importMode==='unavailable'?503:200)
     return r.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:await response.text()})
    }
    if(!['GET','HEAD','OPTIONS'].includes(method)&&(loc.pathname.startsWith('/api/')||(loc.pathname.startsWith('/rest/v1/')&&!loc.pathname.includes('/rpc/'))))writes++
    if(loc.origin!==database){console.error('UNMAPPED',loc.pathname,loc.search,r.request().postData());return r.fulfill({status:404,json:{}})}
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
    if(method==='OPTIONS')return r.fulfill({status:204,headers})
    if(detailCase&&!peppolPageOnly&&!peppolHintsOnly&&!financeDeadlineOnly&&['admin_financial_documents','admin_financial_payments','admin_payment_reminders'].includes(key)){
     const select=loc.searchParams.get('select')??'', range=Number(loc.searchParams.get('offset'))||0
     const counts=(start,end,count)=>({...headers,'content-range':count===0?'*/0':start+'-'+end+'/'+count,'access-control-expose-headers':'content-range'})
     const sourceRead=key==='admin_financial_documents'&&loc.searchParams.has('id')
     if(stalledRead&&(detailCase==='stall-document'&&sourceRead||detailCase==='stall-payment-totals'&&key==='admin_financial_payments'&&range===100)){
      stalledRequests++
      const current=stalledRead
      current.entered.resolve()
      await current.release.promise
      return r.abort().catch(()=>{})
     }
     if(key==='admin_financial_documents'&&loc.searchParams.has('id')){
      assert.equal(loc.searchParams.get('id'),'eq.'+first.id)
      if(detailCase==='source-error')return r.fulfill({status:503,json:{code:'PGRST000',message:'PRIVATE diagnostic'},headers:{...headers,'retry-after':'0','access-control-expose-headers':'Retry-After'}})
      const row={...data[0],gross_amount:detailCase==='no-total'?null:10,currency:'EUR'}
      return r.fulfill({status:200,json:(r.request().headers().accept||'').includes('application/vnd.pgrst.object')?row:[row],headers})
     }
     const failed=key==='admin_payment_reminders'?detailCase==='reminder-fault':
      key==='admin_financial_payments'?detailCase===(range?'payment-totals-fault':'payment-fault'):
      detailCase===(range?'credit-totals-fault':'credit-fault')
     if(failed)return r.fulfill({status:503,json:{code:'PGRST000',message:'PRIVATE diagnostic'},headers:{...headers,'retry-after':'0','access-control-expose-headers':'Retry-After'}})
     if(key==='admin_payment_reminders'){
      assert.equal(loc.searchParams.get('document_id'),'eq.'+first.id)
      return r.fulfill({status:200,json:[{id:g(800),reminder_number:1,subject:'Reminder fixture',recipient_email:detailCase==='bad-reminder-row'?'Not an address':'fixture@example.invalid',status:'draft',created_at:'2026-03-08T10:00:00Z'}],headers:counts(0,0,1)})
     }
     if(key==='admin_financial_payments'){
      assert.equal(loc.searchParams.get('document_id'),'eq.'+first.id)
      const page=range?(detailCase==='duplicate-payment'?[paymentRows[0]]:paymentRows.slice(100)):paymentRows.slice(0,100)
      if(!range&&detailCase==='bad-payment-row')page[0]={...page[0],paid_on:'2026-02-30'}
      return r.fulfill({status:200,json:page,headers:counts(range,range+page.length-1,detailCase==='capped-payments'?1001:range&&detailCase==='changed-count'?102:101)})
     }
     assert.equal(loc.searchParams.get('original_invoice_id'),'eq.'+first.id)
     assert.equal(loc.searchParams.get('kind'),'eq.credit_note')
     const page=range?(detailCase==='foreign-credit'?[{...creditRows[100],currency:'USD'}]:
      detailCase==='fraction-credit'?[{...creditRows[100],gross_amount:0.015}]:creditRows.slice(100)):creditRows.slice(0,100)
     assert.ok(select.includes('gross_amount'))
     return r.fulfill({status:200,json:page,headers:counts(range,range+page.length-1,101)})
    }
    if(financeDeadlineOnly&&stalledRead&&(detailCase==='finance-lines'&&key==='admin_financial_lines'||
       detailCase==='finance-balances'&&key==='upt_administration_document_balances'||
       detailCase==='finance-payment-list'&&key==='admin_financial_payments'||
       detailCase==='finance-counterparties'&&key==='admin_counterparties'||
       detailCase==='finance-scan'&&key==='upload_security_scans')){
     stalledRequests++;stalledRead.entered.resolve();await stalledRead.release.promise
    }
    if(financeScanOnly&&key==='admin_financial_attachments'){
     return r.fulfill({status:200,json:[{id:g(1800),document_id:first.id,original_name:'Fixture invoice.pdf',storage_path:'fixture/invoice.pdf',sha256:null}],
      headers:{...headers,'content-range':'0-0/1','access-control-expose-headers':'Content-Range'}})
    }
    if(financeScanOnly&&key==='upload_security_scans'){
     assert.equal(loc.searchParams.get('bucket_id'),'eq.admin-financial-attachments')
     return r.fulfill({status:200,json:[{storage_path:'fixture/invoice.pdf',status:'clean'}],headers})
    }
    if(financeDeadlineOnly&&(['admin_counterparties','events','admin_financial_payments','admin_payment_reminders','admin_financial_attachments'].includes(key)||
       key==='admin_financial_documents'&&loc.searchParams.get('kind')?.startsWith('in.'))){
     return r.fulfill({status:200,json:[],headers:{...headers,'content-range':'*/0','access-control-expose-headers':'Content-Range'}})
    }
    if(financeLinesOnly&&key==='admin_financial_lines'){
     assert.equal(loc.searchParams.get('document_id'),'in.('+first.id+','+second.id+')')
     const line={document_id:first.id,quantity:'1.00',unit_price:'6.25',vat_rate:'21.00',unit_code:null,vat_category:null,vat_exemption_reason:null}
     const items=[
      {...line,id:g(800),description:'Later receipt line',created_at:'2026-03-08T11:00:00.000002+01:00'},
      {...line,id:g(801),description:'Earlier receipt line',created_at:invalidLines?'2026-02-30T10:00:00Z':'2026-03-08T10:00:00.000001Z'},
     ]
     return r.fulfill({status:200,json:items,headers:{...headers,'content-range':'0-1/2','access-control-expose-headers':'Content-Range'}})
    }
    if(finance&&key==='admin_financial_lines')return r.fulfill({status:200,json:[],headers:{...headers,'content-range':'*/0','access-control-expose-headers':'Content-Range'}})
    if(finance&&key==='upt_administration_document_balances'){
     assert.deepEqual(r.request().postDataJSON().p_ids,[first.id,second.id])
     if(balanceCase==='error')return r.fulfill({status:503,json:{code:'PGRST000',message:'PRIVATE diagnostic'},headers:{...headers,'retry-after':'0','access-control-expose-headers':'Retry-After'}})
     return r.fulfill({status:200,json:balanceCase==='duplicate'?[first,first]:balanceCase==='wrong'?[first,{...second,id:g(999)}]:
      balanceCase==='malformed'?[first,{...second,outstanding_cents:'invalid'}]:balanceCase==='settled'?[first,{...second,paid_cents:'1000',outstanding_cents:'0'}]:[second,first],headers})
    }
    if((peppolPageOnly||peppolHintsOnly)&&['admin_financial_documents','admin_financial_lines'].includes(key)){
     const isDocument=key==='admin_financial_documents'
     assert.equal(loc.searchParams.get(isDocument?'id':'document_id'),'eq.'+first.id)
     if(stalledRead&&(detailCase==='peppol-doc-held'&&isDocument||detailCase==='peppol-lines-held'&&!isDocument)){
      const hold=stalledRead
      stalledRequests++
      hold.entered.resolve()
      await hold.release.promise
      return r.abort().catch(()=>{})
     }
     return r.fulfill({status:200,json:isDocument?data[0]:[],headers})
    }
    if(peppolOnly&&key==='admin_financial_documents')return r.fulfill({json:data[0],headers})
    const balanceSet=finance&&['upt_administration_finance_summary','admin_financial_documents'].includes(key)
    let json=balanceSet?(key==='upt_administration_finance_summary'?summary:data):key==='upt_current_session_context'?[profile]:loc.pathname==='/auth/v1/user'?actor:
     key==='upt_is_admin'||key==='upt_can_manage_administration'?true:
     key==='upt_my_portal_assignments'?[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]:
     key==='upt_chat_unread_total'||key==='upt_notification_badge_count'?0:
     key==='admin_financial_documents'&&loc.searchParams.get('select')?.includes('document_number,currency,issue_date')?records.slice(Number(loc.searchParams.get('offset'))||0,(Number(loc.searchParams.get('offset'))||0)+50):[]
    if(key==='admin_financial_documents'&&json.length){headers['content-range']=json.length>1?'0-49/51':'50-50/51';headers['access-control-expose-headers']='content-range'}
    if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
    return r.fulfill({status:200,json,headers})
   })
   const page=await ctx.newPage(), invoices='/portals/administration/modules/invoices'
   page.setDefaultTimeout(7500)
   if(peppolHintsOnly){
    detailCase='verified'
    for(const portal of ['/admin/management/invoices',invoices]){
     const url=origin+portal+'/'+first.id+'/peppol'
     await page.goto(url,{waitUntil:'domcontentloaded'})
     const summary=page.locator('summary').filter({hasText:peppolCopy[locale].reference})
     await summary.click().catch(async error=>{
      console.error('Peppol field fixture route',page.url(),(await page.locator('body').innerText()).slice(0,1200))
      throw error
     })
     const panel=summary.locator('..')
     const descriptions=new Set()
     for(const [name,hints] of Object.entries(peppolReferenceHints)){
      const input=panel.locator(`input[name="${name}"]`)
      await input.waitFor()
      const describedBy=await input.getAttribute('aria-describedby')
      assert.ok(describedBy)
      assert.ok(!descriptions.has(describedBy))
      descriptions.add(describedBy)
      const hint=panel.locator(`[id="${describedBy}"]`)
      assert.equal(await hint.textContent(),hints[localeIndex[locale]])
     }
     assert.equal(await page.locator(`main a[href="${portal}"]`).count(),1)
     assert.equal(page.url(),url)
     assert.equal(writes,0)
     console.log('PASS Peppol field hints and same-portal return',portal,locale,mobile?'mobile':'desktop')
    }
    continue
   }
   if(peppolPageOnly){
    const t=peppolCopy[locale], [retry]=detailLabels[locale]
    await page.clock.install()
    for(const portal of ['/admin/management/invoices','/portals/administration/modules/invoices']){
     const url=origin+portal+'/'+first.id+'/peppol?source=accounting'
     const panel=page.getByRole('region',{name:t.title,exact:true})
     const retryLink=page.getByRole('link',{name:retry,exact:true})
     for(const kind of ['peppol-doc-held','peppol-lines-held']){
      const hold={entered:Promise.withResolvers(),release:Promise.withResolvers()}
      detailCase=kind;stalledRead=hold;stalledRequests=0
      try{
       await evidence?.start(page)
       await page.goto(url,{waitUntil:'domcontentloaded'})
       await Promise.race([hold.entered.promise,page.waitForEvent('close',{timeout:10_000})])
       await page.clock.runFor(5_700)
       await retryLink.waitFor({timeout:3000})
       if(kind==='peppol-doc-held')assert.equal(await panel.count(),0)
       else {await panel.waitFor();assert.equal(await page.getByText(t.reference,{exact:true}).count(),0)}
       assert.equal(stalledRequests,1)
       detailCase='ok';hold.release.resolve()
       await evidence?.finish(page)
       await evidence?.start(page)
       await (mobile?retryLink.tap():retryLink.click())
       await panel.waitFor()
       await page.getByText(t.reference,{exact:true}).waitFor()
       assert.equal(await retryLink.count(),0)
       assert.equal(writes+peppolGets+peppolDownloads,0)
       assert.equal(page.url(),url)
       await evidence?.finish(page)
      }finally{hold.release.resolve();stalledRead=null}
     }
     console.log('PASS Peppol reads recover without a provider call or portal switch',portal,locale,mobile?'mobile':'desktop')
    }
    continue
   }
   if(peppolOnly){
    const t=peppolCopy[locale]
    await page.addInitScript(()=>{const timer=window.setTimeout.bind(window);window.setTimeout=(fn,ms,...args)=>timer(fn,ms===12000?850:ms,...args)})
    const tap=x=>mobile?x.tap():x.click()
    for(const base of ['/admin/management/invoices/','/portals/administration/modules/invoices/']){
     const url=origin+base+first.id+'/peppol?source=fixture'
     peppolState='ready'
     await evidence?.start(page)
     await page.goto(url,{waitUntil:'domcontentloaded'})
     const panel=page.getByRole('region',{name:t.title,exact:true})
     const check=panel.getByRole('button',{name:t.check,exact:true}), download=panel.getByRole('button',{name:t.download,exact:true})
     await tap(check)
     await download.waitFor()
     peppolState='unavailable'
     await tap(check)
     await panel.getByRole('alert').getByText(t.error,{exact:true}).waitFor()
     if(peppolBefore){
      assert.equal(await download.isEnabled(),true,'old export stays enabled after an unsuccessful recheck')
      peppolState='held'
      await tap(check)
      await panel.getByRole('button',{name:t.pending,exact:true}).waitFor()
      await assert.rejects(check.waitFor({timeout:1250}),{name:'TimeoutError'})
      assert.equal(peppolDownloads,0)
      console.log('Reproduced stale XML readiness and stalled data check',base,locale,mobile)
      continue
     }
     assert.equal(await download.count(),0)
     peppolState='held'
     await tap(check)
     await panel.getByText(t.error,{exact:true}).waitFor()
     assert.equal(await download.count(),0)
     peppolState='unready'
     await tap(check)
     await panel.getByText(t.missing,{exact:true}).waitFor()
     assert.equal(await download.count(),0)
     peppolState='ready'
     await tap(check)
     await download.waitFor()
     peppolState='not-xml'
     await tap(download)
     await panel.getByText(t.error,{exact:true}).waitFor()
     assert.equal(await download.count(),0)
     peppolState='ready'
     await tap(check)
     const file=page.waitForEvent('download')
     await tap(download)
     assert.equal((await file).suggestedFilename(),'peppol-'+first.id+'.xml')
     assert.equal(page.url(),url)
     await evidence?.finish(page)
     console.log('PASS Peppol check recovers; only a verified XML response downloads',base,locale,mobile)
    }
    assert.equal(writes,0)
    assert.equal(peppolGets,peppolBefore?6:12)
    assert.equal(peppolDownloads,peppolBefore?0:4)
    continue
   }
   if(importOnly){
    const [title,submit,unknown,retryImport,alreadyImported]=importCopy[locale]
    const path='/portals/administration/finance?source=csv'
    const panel=page.getByRole('region',{name:title,exact:true})
    const chooser=panel.locator('select'),fileInput=panel.locator('input[type=file]')
    const submitButton=panel.getByRole('button',{name:submit,exact:true})
    const csv='description,quantity,unit_price,vat_rate\nFixture line,1,1.00,21\n'
    const tap=x=>mobile?x.tap():x.click()
    const until=async count=>{for(let i=0;i<80&&imports.length<count;i++)await page.waitForTimeout(25);assert.equal(imports.length,count)}
    page.on('dialog',dialog=>dialog.accept())
    await page.clock.install()
    if(fileReadOnly)await page.addInitScript(stallSelectedCsv)
    await evidence?.start(page)
    await page.goto(origin+path,{waitUntil:'domcontentloaded'})
    await chooser.selectOption(first.id)
    if(fileReadOnly){
     const select=contents=>fileInput.setInputFiles({name:'retry-file-invoice.csv',mimeType:'text/csv',buffer:Buffer.from(contents)})
     for(const target of [path,'/admin/management/finance?source=csv']){
      if(target!==path){
       await evidence?.finish(page)
       await evidence?.start(page)
       await page.goto(origin+target,{waitUntil:'domcontentloaded'})
       await chooser.selectOption(first.id)
      }
     await select(csv.replace('Fixture line','Late invoice line'))
     await page.waitForFunction(()=>typeof window.releaseStalledCsv==='function')
     assert.equal(await submitButton.isDisabled(),true)
     await page.clock.fastForward(6500)
     await panel.getByText(unreadableFile[locale],{exact:true}).waitFor({timeout:1500})
     assert.equal(await fileInput.inputValue(),'')
     await select(csv)
     await submitButton.and(page.locator('button:not([disabled])')).waitFor()
     await page.evaluate(()=>window.releaseStalledCsv())
     assert.equal(await panel.getByText('Late invoice line').count(),0)
     assert.equal(await panel.getByText('Fixture line',{exact:true}).count(),1)
     assert.equal(imports.length,0)
     console.log('PASS stalled local invoice CSV can be selected again',target,locale,mobile?'mobile':'desktop')
     }
     await evidence?.finish(page)
     continue
    }
    await fileInput.setInputFiles({name:'fixture-lines.csv',mimeType:'text/csv',buffer:Buffer.from(csv)})
    await submitButton.and(page.locator('button:not([disabled])')).waitFor()
    await tap(submitButton)
    await until(1)
    await page.clock.fastForward(31000)
    if(importBefore){
     assert.equal(await fileInput.isDisabled(),true)
     assert.equal(await panel.getByRole('alert').count(),0)
     assert.equal(imports.length,1)
     console.log('Reproduced CSV import frozen on a lost response',locale,mobile?'mobile':'desktop')
     continue
    }
    const warning=panel.getByRole('alert').filter({hasText:unknown})
    await warning.waitFor()
    const again=panel.getByRole('button',{name:retryImport,exact:true})
    assert.equal(await fileInput.isDisabled(),true)
    assert.equal(await chooser.isDisabled(),true)
    assert.equal(await fileInput.evaluate(e=>e.files[0]?.name),'fixture-lines.csv')
    assert.equal(imports.length,1)
    for(const mode of ['unavailable','wrong','bad-count']){
     importMode=mode
     const before=imports.length
     await tap(again)
     await until(before+1)
     await again.and(page.locator('button:not([disabled])')).waitFor()
     await warning.waitFor()
     assert.equal(await fileInput.evaluate(e=>e.files[0]?.name),'fixture-lines.csv')
    }
    importMode='verified'
    await tap(again)
    await until(5)
    await warning.waitFor({state:'detached'})
    await panel.getByRole('status').filter({hasText:alreadyImported}).waitFor()
    await page.waitForFunction(()=>document.querySelector('input[type=file][accept=".csv,text/csv"]')?.files.length===0)
    assert.deepEqual(imports,Array(5).fill({documentId:first.id,requestId:imports[0].requestId,filename:'fixture-lines.csv',contents:csv}))
    assert.equal(page.url(),origin+path)
    assert.equal(writes,0)
    await evidence?.finish(page)
    console.log('PASS CSV import retains the exact draft/file and retries only on request',locale,mobile?'mobile':'desktop')
    continue
   }
   if(financeLinesOnly){
    const retryLabel={nl:'Factuurregels opnieuw laden',fr:'Recharger les lignes de facture',en:'Reload invoice lines',de:'Rechnungspositionen erneut laden'}[locale]
    for(const portal of ['/admin/management/finance',balancePath]){
     const url=origin+portal+'?conflict=1'
     const card=page.locator('#finance-document-'+first.id)
     const lines=card.locator('[data-finance-line]')
     const guard=page.locator('[data-finance-lines-unavailable]')
     invalidLines=true
     await page.goto(url,{waitUntil:'domcontentloaded'})
     await card.waitFor()
     await guard.getByRole('alert').waitFor()
     assert.equal(await lines.count(),0)
     invalidLines=false
     const retry=guard.getByRole('link',{name:retryLabel,exact:true})
     await (mobile?retry.tap():retry.click())
     await lines.first().waitFor()
     assert.deepEqual(await lines.evaluateAll(nodes=>nodes.map(node=>node.getAttribute('data-finance-line'))),[g(801),g(800)])
     await guard.waitFor({state:'hidden'})
     assert.equal(page.url(),url)
     assert.equal(writes,0)
     console.log('PASS routed finance line recovery and precise order',portal,locale,mobile?'mobile':'desktop')
    }
    continue
   }
   if(financeDeadlineOnly){
    await page.clock.install()
    for(const portal of ['/admin/management/finance',balancePath]){
     const url=origin+portal+'?conflict=1'
     for(const kind of (financeScanOnly?['finance-scan']:['finance-balances','finance-lines','finance-payment-list','finance-counterparties'])){
      detailCase=kind;balanceCase='ok';stalledRequests=0
      const hold={entered:Promise.withResolvers(),release:Promise.withResolvers()}
      stalledRead=hold
      try{
       await page.goto(url,{waitUntil:'domcontentloaded'})
       await Promise.race([hold.entered.promise,page.waitForEvent('close',{timeout:10_000})])
       await page.clock.runFor(7_750)
       const fallback=page.locator({
        'finance-balances':'[data-finance-document-balance-unavailable]',
        'finance-lines':'[data-finance-lines-unavailable]',
        'finance-payment-list':'[data-finance-related-unavailable="payments"]',
        'finance-counterparties':'[data-finance-catalogue-unavailable]',
        'finance-scan':'[data-finance-scan-status-unavailable]',
       }[kind]).first()
       const retryLink=fallback.getByRole('link')
       await retryLink.waitFor({timeout:4000})
       assert.equal(stalledRequests,1)
       const attachment=page.getByRole('link',{name:'Fixture invoice.pdf',exact:true})
       if(financeScanOnly){
        await page.getByText('Fixture invoice.pdf',{exact:false}).first().waitFor()
        assert.equal(await attachment.count(),0)
       }
       assert.equal(new URL(page.url()).pathname,portal)
       assert.equal(writes,0)
       detailCase=null
       hold.release.resolve()
       await (mobile?retryLink.tap():retryLink.click())
       await page.locator('#finance-document-'+second.id).waitFor()
       await fallback.waitFor({state:'hidden'})
       if(financeScanOnly)await attachment.waitFor()
       assert.equal(page.url(),url)
       assert.equal(writes,0)
      }finally{hold.release.resolve();stalledRead=null}
     }
     console.log('PASS finance register scoped deadline and same-portal retries',portal,locale,mobile?'mobile':'desktop')
    }
    continue
   }
   if(historyRowsOnly){
    const [retry,,unavailable,outstanding]=detailLabels[locale]
    for(const portal of ['/admin/management/invoices','/portals/administration/modules/invoices']){
     const url=origin+portal+'/'+first.id+'?source=accounting'
     const combined=page.locator('[data-invoice-combined]')
     const retryLink=page.getByRole('link',{name:retry,exact:true})
     const reminder=page.getByText('Reminder fixture',{exact:true})
     for(const bad of ['bad-payment-row','bad-reminder-row']){
      detailCase=bad
      await page.goto(url,{waitUntil:'domcontentloaded'})
      await retryLink.waitFor()
      if(bad==='bad-payment-row'){
       await reminder.waitFor()
       await combined.getByText(unavailable,{exact:true}).waitFor()
       assert.equal(await page.getByText('2026-02-30',{exact:false}).count(),0)
      }else{
       await combined.getByText(outstanding,{exact:true}).waitFor()
       assert.equal(await reminder.count(),0)
      }
      detailCase='ok'
      await (mobile?retryLink.tap():retryLink.click())
      await reminder.waitFor()
      await combined.getByText(outstanding,{exact:true}).waitFor()
      assert.equal(page.url(),url)
      assert.equal(writes,0)
     }
     console.log('PASS invalid invoice history rows recover in the same portal',portal,locale,mobile?'mobile':'desktop')
    }
    continue
   }
   if(deadlineOnly||deadlineBefore){
    const [retry,,unavailable,outstanding]=detailLabels[locale]
    await page.clock.install()
    for(const portal of ['/admin/management/invoices','/portals/administration/modules/invoices']){
     const url=origin+portal+'/'+first.id+'?source=accounting'
     for(const kind of ['stall-document','stall-payment-totals']){
      detailCase=kind
      const hold={entered:Promise.withResolvers(),release:Promise.withResolvers()}
      stalledRead=hold
      stalledRequests=0
      try{
       await evidence?.start(page)
       await page.goto(url,{waitUntil:'domcontentloaded'})
       await Promise.race([hold.entered.promise,page.waitForEvent('close',{timeout:10_000})])
       await page.clock.runFor(5_700)
       const retryLink=page.getByRole('link',{name:retry,exact:true})
       await retryLink.waitFor({timeout:3000})
       if(kind==='stall-payment-totals'){
        await page.getByText('Reminder fixture',{exact:true}).waitFor()
        const combined=page.locator('[data-invoice-combined]')
        await combined.getByText(unavailable,{exact:true}).waitFor()
        assert.equal(await combined.getByText(outstanding,{exact:true}).count(),0)
       }
       assert.equal(stalledRequests,1)
       detailCase='ok'
       hold.release.resolve()
       await evidence?.finish(page)
       await evidence?.start(page)
       await (mobile?retryLink.tap():retryLink.click())
       await page.locator('[data-invoice-combined]').getByText(outstanding,{exact:true}).waitFor()
       assert.equal(page.url(),url)
       assert.equal(writes,0)
       await evidence?.finish(page)
      }finally{hold.release.resolve();stalledRead=null}
     }
     console.log('PASS stalled invoice document or totals can recover without writes',portal,locale,mobile?'mobile':'desktop')
    }
    continue
   }
   if(!balanceBefore){
    const detail='/portals/administration/modules/invoices/'+first.id
    const [retry,incomplete,unavailable,outstanding]=detailLabels[locale]
    const combined=page.locator('[data-invoice-combined]'), payment=page.locator('[data-invoice-payment-summary]')
    if(detailBefore){
     detailCase='duplicate-payment'
     await page.goto(origin+detail,{waitUntil:'domcontentloaded'})
     await page.getByText(outstanding,{exact:true}).waitFor()
     assert.match(await page.getByText(outstanding,{exact:true}).locator('..').textContent(),/7[,.]96/u)
     console.log('Reproduced false verified invoice balance with a duplicate payment',locale);continue
    }
    detailCase='source-error'
    await evidence?.start(page)
    await page.goto(origin+detail+'?source=accounting',{waitUntil:'domcontentloaded'})
    const retryLink=page.getByRole('link',{name:retry,exact:true})
    await retryLink.waitFor()
    assert.equal(await page.getByText('PRIVATE diagnostic',{exact:false}).count(),0)
    detailCase='ok'
    await evidence?.finish(page)
    await evidence?.start(page)
    await (mobile?retryLink.tap():retryLink.click())
    await combined.getByText(outstanding,{exact:true}).waitFor()
    assert.equal(new URL(page.url()).pathname,detail)
    assert.equal(new URL(page.url()).searchParams.get('source'),'accounting')
    assert.match(await combined.getByText(outstanding,{exact:true}).locator('..').textContent(),/7[,.]97/u)
    const [loadError,paymentCount,creditCount,reminderCount]=loadCopy[locale]
    for(const [failure,failedCount] of [['payment-fault',paymentCount],['credit-fault',creditCount],['reminder-fault',reminderCount],['payment-totals-fault',null],['credit-totals-fault',null]]){
     detailCase=failure
     const url=origin+detail+'?source=accounting'
     await evidence?.finish(page)
     await evidence?.start(page)
     await page.goto(url,{waitUntil:'domcontentloaded'})
     if(failure==='reminder-fault')await page.getByText(loadError,{exact:true}).first().waitFor()
     else{
      await combined.getByText(unavailable,{exact:true}).waitFor()
      assert.equal(await combined.getByText(outstanding,{exact:true}).count(),0)
     }
     if(partialBefore){
      assert.equal(await retryLink.count(),0)
      console.log('REPRO: invoice failed read has no retry',failure);continue
     }
     await retryLink.waitFor()
     assert.equal(await retryLink.count(),1)
     assert.equal(await page.getByText('PRIVATE diagnostic',{exact:false}).count(),0)
     if(failedCount)assert.equal(await page.getByText(failedCount+':',{exact:false}).count(),0)
     detailCase='ok'
     await evidence?.finish(page)
     await evidence?.start(page)
     await (mobile?retryLink.tap():retryLink.click())
     await combined.getByText(outstanding,{exact:true}).waitFor()
     await page.getByText('Reminder fixture',{exact:true}).waitFor()
     assert.equal(page.url(),url)
     assert.match(await combined.getByText(outstanding,{exact:true}).locator('..').textContent(),/7[,.]97/u)
     assert.equal(await retryLink.count(),0)
    }
    if(partialBefore){assert.equal(writes,0);continue}
    for(const failure of ['duplicate-payment','changed-count','foreign-credit','fraction-credit','no-total','capped-payments']){
     detailCase=failure
     await evidence?.finish(page)
     await evidence?.start(page)
     await page.goto(origin+detail,{waitUntil:'domcontentloaded'})
     await combined.getByText(unavailable,{exact:true}).waitFor()
     assert.equal(await combined.getByText(outstanding,{exact:true}).count(),0)
     if(['duplicate-payment','changed-count'].includes(failure))await payment.getByText(incomplete,{exact:true}).waitFor()
     assert.equal(await retryLink.count(),0)
     if(failure==='no-total')assert.doesNotMatch(await payment.textContent(),/0[,.]00/u)
    }
    assert.equal(writes,0)
    await evidence?.finish(page)
    detailCase=null
    console.log('PASS Invoice detail retry and exact payment and credit history',locale,mobile?'mobile':'desktop')
    if(detailOnly)continue
   }
   if(!balanceBefore){
   await page.goto(origin+invoices+'?invoiceSort=issued_desc',{waitUntil:'domcontentloaded'})
   await page.getByText(invoice+': 0',{exact:true}).waitFor()
   const nextLink=page.getByRole('link',{name:next,exact:true})
   await nextLink.waitFor()
   await (mobile?nextLink.tap():nextLink.click())
   await page.getByText(invoice+': 1',{exact:true}).waitFor()
   assert.match(page.url(),/invoicePage=2/)
   assert.equal(writes,0)
   console.log('PASS Office invoice counts explicitly describe current page',locale,mobile?'mobile':'desktop')
   }
   finance=true
   const [warning,retry,paid,voidLabel,outstanding]=labels[locale]
   const secondCard=page.locator('#finance-document-'+second.id)
   const guard=page.locator('[data-finance-document-balance-unavailable]')
   for(const failure of ['duplicate','wrong','malformed','error']){
    balanceCase=failure
    await page.goto(origin+balancePath+'?conflict=1',{waitUntil:'domcontentloaded'})
    if(balanceBefore){
     await secondCard.getByRole('button',{name:paid,exact:true}).waitFor()
     await secondCard.getByRole('button',{name:voidLabel,exact:true}).waitFor()
     assert.match(await secondCard.getByText(outstanding,{exact:false}).textContent(),/0[,.]00/u)
     console.log('Reproduced missing balance displayed as paid and voidable',locale,mobile?'mobile':'desktop')
     break
    }
    await guard.getByText(warning,{exact:true}).waitFor()
    assert.equal(await page.locator('article[id^="finance-document-"]').count(),0)
    assert.equal(await page.getByRole('button',{name:paid,exact:true}).count(),0)
    assert.doesNotMatch(await guard.textContent(),/PRIVATE diagnostic/)
    balanceCase='ok'
    const retryLink=guard.getByRole('link',{name:retry,exact:true})
    await (mobile?retryLink.tap():retryLink.click())
    await secondCard.getByText(outstanding,{exact:false}).waitFor()
    assert.equal(new URL(page.url()).pathname,balancePath)
    assert.equal(new URL(page.url()).searchParams.get('conflict'),'1')
    assert.match(await secondCard.getByText(outstanding,{exact:false}).textContent(),/8[,.]00/u)
    assert.equal(await secondCard.getByRole('button',{name:paid,exact:true}).count(),0)
    assert.equal(await secondCard.getByRole('button',{name:voidLabel,exact:true}).count(),0)
   }
   if(!balanceBefore){
    balanceCase='settled'
    await page.goto(origin+balancePath,{waitUntil:'domcontentloaded'})
    await secondCard.getByRole('button',{name:paid,exact:true}).waitFor()
    assert.equal(await secondCard.getByRole('button',{name:voidLabel,exact:true}).count(),0)
    assert.match(await secondCard.getByText(outstanding,{exact:false}).textContent(),/0[,.]00/u)
   }
   assert.equal(writes,0)
   console.log('PASS documentary balances and retry scoped to financial administration',locale,mobile?'mobile':'desktop')
  }finally{await ctx.close()}
 }
 if(!importBefore&&!peppolBefore)evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
