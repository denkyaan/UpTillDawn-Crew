import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {chromium} from 'playwright'
import {decode} from '../../lib/migration/wire.ts'
import {finalFinanceResponse} from '../src/api/native-final-finance-actions.ts'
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
const finance='/admin/management/finance',invoices='/admin/management/invoices',bank='/admin/management/banking'
const id='bbb16c71-1399-436e-a5ea-a2f3eacc965d'
const invoice={id,kind:'sales_invoice',status:'draft',gross_amount:10,net_amount:10,tax_amount:0,currency:'EUR',
 document_number:'INVOICE-FIXTURE',issue_date:'2026-03-08',due_date:'2026-04-08',created_at:'2026-03-08T10:00:00Z'}
const draftAttemptOnly=process.env.UPT_FINANCE_DRAFT_ATTEMPT_ONLY==='1'
const lineInputOnly=process.env.UPT_FINANCE_LINE_INPUT_ONLY==='1'
const lineInputAction='app/(app)/portals/administration/finance/page.tsx#addInvoiceLine'
const administrationNavOnly=process.env.UPT_ADMINISTRATION_NAV_ACTIVE_ONLY==='1'
const draftAction='app/(app)/portals/administration/finance/page.tsx#createDraft'
const draftLabels={
 nl:['Opslaan is niet bevestigd.', 'Hetzelfde concept opnieuw bevestigen','Concept opgeslagen.'],
 en:['Saving was not confirmed.', 'Reconfirm the same draft','Draft saved.'],
 fr:['L’enregistrement n’est pas confirmé.', 'Reconfirmer le même brouillon','Brouillon enregistré.'],
 de:['Das Speichern wurde nicht bestätigt.', 'Denselben Entwurf erneut bestätigen','Entwurf gespeichert.'],
}
const attachmentConfirmationOnly=process.env.UPT_FINANCE_ATTACHMENT_CONFIRMATION_ONLY==='1'
const invalidSettlementOnly=process.env.UPT_FINANCE_INVALID_SETTLEMENT_ONLY==='1'
const statusWorkspaceOnly=process.env.UPT_FINANCE_STATUS_WORKSPACE_ONLY==='1'
const statusAction='app/(app)/portals/administration/finance/page.tsx#updateFinancialStatus'
const attachmentConfirmation={
 nl:'Opslaan van de bijlage is niet bevestigd.',
 fr:'L’enregistrement de la pièce jointe n’est pas confirmé.',
 en:'Saving the attachment could not be confirmed.',
 de:'Das Speichern des Anhangs ist nicht bestätigt.',
}
const paymentConfirmationOnly=process.env.UPT_FINANCE_PAYMENT_CONFIRMATION_ONLY==='1'
const paymentConfirmation={
 nl:'De boeking is niet bevestigd.',
 fr:'L’enregistrement du paiement n’est pas confirmé.',
 en:'The payment record was not confirmed.',
 de:'Die Buchung ist nicht bestätigt.',
}
const csvOnly=process.env.UPT_FINANCE_CSV_ONLY==='1'
const reconciliationOnly=process.env.UPT_FINANCE_RECONCILIATION_CSV_ONLY==='1'
const reconciliationFailure={
 nl:'CSV kon niet worden opgehaald. Probeer opnieuw.',
 fr:'Impossible de récupérer le CSV. Réessayez.',
 en:'Could not download the CSV. Try again.',
 de:'Die CSV konnte nicht geladen werden. Versuche es erneut.',
}

const csvBefore=csvOnly&&process.env.UPT_FINANCE_CSV_BEFORE==='1'
const csvCopy={
 nl:['Financieel CSV-overzicht tijdelijk niet beschikbaar.','Dit overzicht bevat te veel records voor één export.'],
 fr:['Le rapport financier CSV est temporairement indisponible.','Ce rapport contient trop de données pour un seul export.'],
 en:['The finance CSV report is temporarily unavailable.','This report contains too many records for one export.'],
 de:['Der Finanzbericht als CSV ist vorübergehend nicht verfügbar.','Dieser Bericht enthält zu viele Datensätze für einen einzigen Export.'],
}
const shellAiOnly=process.env.UPT_FINANCE_SHELL_AI_ONLY==='1'
const shellAiLabels={
 nl:['Administratie AI','Welke operationele problemen vragen aandacht?','Administratieve AI-assistent'],
 fr:['IA administrative','Quels problèmes opérationnels demandent une attention ?','Assistant IA administratif'],
 en:['Administration AI','Which operational issues need attention?','Administration AI assistant'],
 de:['Verwaltungs-KI','Welche betrieblichen Probleme brauchen Aufmerksamkeit?','Verwaltungs-KI-Assistent'],
}
const panelAssets=shellAiOnly?Object.entries(JSON.parse(await readFile(resolve(root,'.vite/manifest.json'),'utf8')))
 .filter(([path])=>path.split('?')[0].endsWith('/components/layout/admin-ai-panel.tsx')):[]
if(shellAiOnly)assert.equal(panelAssets.length,1,'AI panel stays in a separate production chunk')
const panelAsset=panelAssets[0]?.[1].file??null
const ledgerShapeOnly=process.env.UPT_FINANCE_LEDGER_SHAPE_ONLY==='1'
const ledgerShapeBefore=ledgerShapeOnly&&process.env.UPT_FINANCE_LEDGER_SHAPE_BEFORE==='1'
const ledgerDeadlineOnly=process.env.UPT_FINANCE_LEDGER_DEADLINE_ONLY==='1'
const ledgerDeadlineBefore=ledgerDeadlineOnly&&process.env.UPT_FINANCE_LEDGER_DEADLINE_BEFORE==='1'
const ledgerRetryCopy={
 nl:'Opnieuw controleren',fr:'Vérifier à nouveau',en:'Check again',de:'Erneut prüfen',
}
const linesOnly=process.env.UPT_FINANCE_LINES_ONLY==='1'
const cataloguesOnly=process.env.UPT_FINANCE_CATALOGUES_ONLY==='1'
const fixtureId=(prefix,i)=>prefix+'000000-0000-4000-8000-'+String(i).padStart(12,'0')
const eventChoices=Array.from({length:501},(_,i)=>({id:fixtureId('a8',i),name:'Fixture event '+i}))
const partyChoices=Array.from({length:501},(_,i)=>({id:fixtureId('a9',i),name:'Fixture counterparty '+i,kind:'customer'}))
const olderEvent=eventChoices.at(-1),olderParty=partyChoices.at(-1)
const paymentRowsOnly=process.env.UPT_FINANCE_PAYMENT_ROWS_ONLY==='1'
const currencyOnly=process.env.UPT_FINANCE_DOCUMENT_CURRENCY_ONLY==='1'
const relatedOnly=currencyOnly||paymentRowsOnly||process.env.UPT_FINANCE_RELATED_ONLY==='1'
const downloadOnly=process.env.UPT_FINANCE_DOWNLOAD_ONLY==='1'
const downloadBefore=downloadOnly&&process.env.UPT_FINANCE_DOWNLOAD_BEFORE==='1'
const approvedDownload='https://storage.example.invalid/storage/v1/object/sign/admin-financial-attachments/private.pdf?token=fixture-only'
const downloadFailure={
 nl:'De bijlage kon niet worden gedownload. Probeer opnieuw.',
 fr:'Impossible de télécharger la pièce jointe. Réessayez.',
 en:'The attachment could not be downloaded. Try again.',
 de:'Der Anhang konnte nicht heruntergeladen werden. Versuche es erneut.',
}

const relatedRows={
 admin_financial_payments:['payments',1000,{document_id:id,amount:2,paid_on:'2026-03-08',bank_reference:'Fixture retained payment'},'Fixture retained payment'],
 admin_payment_reminders:['reminders',500,{document_id:id,reminder_number:1,subject:'Fixture retained reminder',recipient_email:'qa@example.invalid',status:'draft',body:'Only synthetic.',revision:1,created_at:'2026-03-08T10:00:00+00:00'},'Fixture retained reminder'],
 admin_financial_attachments:['attachments',200,{document_id:id,storage_path:'synthetic/visible.pdf',original_name:'Fixture retained attachment.pdf',sha256:'0'.repeat(64),created_at:'2026-03-08'},'Fixture retained attachment.pdf'],
}
const reloadRelated={nl:'Opnieuw laden',en:'Reload',fr:'Recharger',de:'Neu laden'}
const originalsOnly=process.env.UPT_FINANCE_ORIGINALS_ONLY==='1'
const originalLabels={nl:'Facturen opnieuw laden',en:'Reload invoices',fr:'Recharger les factures',de:'Rechnungen neu laden'}
const originalExamples=Array.from({length:501},(_,i)=>({...invoice,id:fixtureId('b3',i),document_number:'Archived source '+(i+1),status:i%2?'paid':'issued'}))
const catalogueCopy={
 nl:['Keuzelijsten opnieuw laden','Huidige relatie niet beschikbaar'],
 en:['Reload selection lists','Current counterparty unavailable'],
 fr:['Recharger les listes','Contact actuel indisponible'],
 de:['Auswahllisten neu laden','Aktueller Geschäftspartner nicht verfügbar'],
}
const financeEvidence=process.env.UPT_LOCAL_ROUTE_SOURCE_MAP==='1'?builtBrowserChunkEvidence({
 root:resolve(import.meta.dirname,'../..'),dist:root,origin,resetOnNavigation:draftAttemptOnly||attachmentConfirmationOnly,fixture:attachmentConfirmationOnly?'finance-attachment-confirmation-routed':draftAttemptOnly?'finance-draft-attempt-routed':shellAiOnly?'finance-lazy-ai-chrome-routed':'finance-lines-routed',
 tracked:draftAttemptOnly?['components/administration/finance-draft-create-form.tsx']:shellAiOnly?['components/layout/admin-ai-panel.tsx']:['app/(app)/portals/administration/finance/page.tsx'],
}):null
const fullLine={id:'ab82a3fe-203a-420f-9f67-9d26a0939814',document_id:id,description:'Fixture visible invoice line',quantity:1,unit_price:5,vat_rate:0,created_at:'2026-03-08T10:00:00Z'}
const otherLine={...fullLine,id:'ab82a3fe-203a-420f-9f67-9d26a0939815',description:'Fixture second visible line'}
const lineCopy={
 nl:['Factuurregels konden niet volledig worden geladen.','Factuurregels opnieuw laden','Factuurregel toevoegen'],
 fr:['Impossible de charger toutes les lignes de facture.','Recharger les lignes de facture','Ajouter une ligne'],
 en:['Invoice lines could not all be loaded.','Reload invoice lines','Add invoice line'],
 de:['Nicht alle Rechnungspositionen konnten geladen werden.','Rechnungspositionen erneut laden','Rechnungsposition hinzufügen'],
}
async function expectValue(read,expected){
 for(let attempt=0;attempt<80;attempt++){
  if(read()===expected)return
  await new Promise(resolve=>setTimeout(resolve,100))
 }
 assert.equal(read(),expected)
}
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const locale of ['nl','fr','en','de'])for(const mobile of [false,true]){
  if((csvBefore||ledgerShapeBefore)&&(locale!=='nl'||mobile))continue
  const context=await browser.newContext({locale,viewport:{width:mobile?390:1280,height:844},serviceWorkers:'block',isMobile:mobile,hasTouch:mobile})
  const page=await context.newPage()
  page.setDefaultTimeout(12_000)
  let panelLoads=0
  let csvState='failed',csvReads=0,releaseCsv=()=>{}
  let invoiceStatus='issued'
  let brokenLedger=false,financeListReads=0
  let holdLedger=false,ledgerStarted=0,releaseLedger=()=>{}
  let draftSaves=0,unexpectedWrites=0,lineFixture=cataloguesOnly,incompleteLines=false,ledgerOutage=false
  let relatedFixture=false,failedRelated='',brokenPayment=null,brokenReminder=null,failedScan=false,expandedAttachments=false,originalFixture=''
  let documentCurrency='EUR'
  const draftAttempts=[],draftRows=new Map()
  let draftGatewayFailures=0,draftReceiptReads=0,draftAccepted=0
  let lineDocumentReads=0
  const lineWrites=[]
  const lineDb={
   auth:{getUser:async()=>({data:{user:actor},error:null})},
   rpc:async key=>{
    if(key==='upt_current_session_context')return {data:[profile],error:null}
    assert.equal(key,'upt_is_admin')
    return {data:true,error:null}
   },
   from(table){
    let payload
    const q={select:()=>q,eq:()=>q,retry:()=>q,abortSignal:()=>q,
     maybeSingle:async()=>{
      assert.equal(table,'admin_financial_documents')
      lineDocumentReads++
      return {data:{id,status:'draft'},error:null}
     },
     insert(value){payload=value;return q},
     then(resolve,reject){
      assert.equal(table,'admin_financial_lines')
      lineWrites.push(payload)
      return Promise.resolve({data:[{id:payload.id}],error:null}).then(resolve,reject)
     },
    }
    return q
   },
  }

  const draftDb={
   auth:{getUser:async()=>({data:{user:actor},error:null})},
   rpc:async key=>{
    if(key==='upt_current_session_context')return {data:[profile],error:null}
    assert.equal(key,'upt_is_admin')
    return {data:true,error:null}
   },
   from(table){
    assert.equal(table,'admin_financial_documents')
    let values,selected
    const filters=[]
    const q={insert(payload){values=payload;return q},select(fields){selected=fields;return q},
     eq(key,value){filters.push([key,value]);return q},
     retry(value){assert.equal(value,false);return q},
     abortSignal(signal){assert.ok(signal instanceof AbortSignal);return q},
     maybeSingle:async()=>{
      draftReceiptReads++
      const row=draftRows.get(filters[0]?.[1])
      assert.ok(row)
      assert.deepEqual(filters,[['id',row.id],['created_by',actorId]])
      assert.match(selected,/created_by/)
      return {data:row,error:null}
     },
     then(ok,bad){
      assert.equal(selected,'id')
      assert.deepEqual(filters,[])
      let result={data:null,error:{code:'23505'}}
      if(!draftRows.has(values.id)){
       draftRows.set(values.id,{...values,created_by:actorId})
       draftAccepted++
       result={data:[{id:values.id}],error:null}
      }
      return Promise.resolve(result).then(ok,bad)
     },
    }
    return q
   },
  }
  const statusWrites=[]
  const statusDb={
   auth:{getUser:async()=>({data:{user:actor},error:null})},
   rpc:async key=>{
    if(key==='upt_current_session_context')return {data:[profile],error:null}
    assert.ok(['upt_is_admin','upt_can_manage_administration'].includes(key),key)
    return {data:true,error:null}
   },
   from(table){
    assert.equal(table,'admin_financial_documents')
    let update,selected
    const filters=[]
    const q={eq:(column,value)=>{filters.push([column,value]);return q},retry:()=>q,abortSignal:()=>q,
     select:fields=>{selected=fields;return q},
     update:patch=>{update=patch;return q},
     maybeSingle:async()=>{
      assert.equal(selected,'id,status')
      assert.deepEqual(filters,[['id',id]])
      assert.equal(update,undefined)
      return {data:{id,status:invoiceStatus},error:null}
     },
     then(ok,bad){
      assert.deepEqual(filters,[['id',id],['status','approved']])
      assert.deepEqual(update,{status:'issued'})
      assert.equal(selected,'id,status')
      statusWrites.push(update)
      invoiceStatus=update.status
      return Promise.resolve({data:[{id,status:invoiceStatus}],error:null}).then(ok,bad)
     },
    }
    return q
   },
  }
  const originalReads=[]
  const relatedReads=[],scanReads=[]
  let downloadState="failed",downloadChecks=0,downloadFiles=0,releaseDownload=()=>{}
  const catalogueReads=[]
  let failCatalogue=null
  const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS','access-control-expose-headers':'Content-Range'}
  try{
   if(ledgerDeadlineOnly||downloadOnly&&!downloadBefore||csvOnly&&!csvBefore)await page.clock.install()
   await context.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
   await context.routeWebSocket('**/*',ws=>ws.close())
   await context.route('**/*',async r=>{
    const loc=new URL(r.request().url()),method=r.request().method(),key=loc.pathname.split('/').at(-1)
    if(panelAsset&&loc.origin===origin&&loc.pathname==='/'+panelAsset)panelLoads++
    if(reconciliationOnly&&loc.origin===origin&&method==='GET'&&loc.pathname==='/api/administration/finance/summary/export'){
     csvReads++
     if(csvState==='invalid')return r.fulfill({status:200,json:{reference:'not CSV'}})
     if(csvState==='ready')return r.fulfill({status:200,body:'"status";"invoice_count"\r\n"unpaid";"1"\r\n',headers:{
      'content-type':'text/csv; charset=utf-8','content-disposition':'attachment; filename="invoice-reconciliation-summary.csv"',
     }})
     return r.fulfill({status:503,json:{error:'fixture_ledger_unavailable'}})
    }
    if(csvOnly&&loc.origin===origin&&method==='GET'&&loc.pathname==='/api/administration/finance/export'){
     csvReads++
     if(csvState==='limited')return r.fulfill({status:413,json:{error:'fixture_limit'}})
     if(csvState==='invalid')return r.fulfill({status:200,json:{reference:'not CSV'}})
     if(csvState==='held')await new Promise(resolve=>{releaseCsv=resolve})
     if(csvState==='held'||csvState==='ready')return r.fulfill({status:200,body:'"Name";"Paid"\r\n"Fictief";"7.50"\r\n',headers:{
      'content-type':'text/csv; charset=utf-8','content-disposition':'attachment; filename="administration-finance.csv"',
     }})
     return r.fulfill({status:503,json:{error:'fixture_ledger_unavailable'}})
    }
    if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
    if(loc.origin===origin&&method==='POST'&&loc.pathname==='/api/migration/actions'){
     const action=r.request().headers()['x-uptilldawn-action-hint']
     if(statusWorkspaceOnly&&action===statusAction){
      const response=await finalFinanceResponse(new Request(loc,{method,headers:r.request().headers(),
       body:r.request().postDataBuffer()}),statusDb,statusAction)
      return r.fulfill({status:response.status,body:await response.text(),contentType:'application/json'})
     }
     if(lineInputOnly&&action===lineInputAction){
      const response=await finalFinanceResponse(new Request(loc,{method,headers:r.request().headers(),
       body:r.request().postDataBuffer()}),lineDb,lineInputAction)
      return r.fulfill({status:response.status,body:await response.text(),contentType:'application/json'})
     }
     if(draftAttemptOnly&&action===draftAction){
      const req=new Request(loc,{method,headers:r.request().headers(),body:r.request().postDataBuffer()})
      const wire=await req.clone().formData(),[fields]=decode(JSON.parse(wire.get('_args')),wire)
      draftAttempts.push(Object.fromEntries(fields.entries()))
      const response=await finalFinanceResponse(req,draftDb,draftAction)
      assert.equal(response.status,200)
      assert.equal(decode((await response.clone().json()).value,new FormData()),'saved')
      if(draftGatewayFailures>0){
       draftGatewayFailures--
       return r.fulfill({status:503,json:{error:'fixture transport unavailable'}})
      }
      return r.fulfill({status:response.status,body:await response.text(),contentType:'application/json'})
     }
     assert.match(action,/finance\/page\.tsx#createCounterparty$/)
     assert.ok(r.request().postData().includes('admin_finance_workspace'))
     draftSaves++
     return r.fulfill({status:200,json:{redirect:finance}})
    }
    if(loc.origin===origin&&method==='POST'&&loc.pathname==='/api/migration/view-data'){
     const key=r.request().postDataJSON().id
     return r.fulfill({status:200,json:{value:key==='external-services'?[]:null}})
    }
    if(loc.origin===origin&&method==='GET'&&loc.pathname.endsWith('/peppol/prepare')){
     assert.equal(loc.searchParams.get('documentId'),id)
     return r.fulfill({status:200,json:{ready:false,issues:[]}})
    }
    if(downloadOnly&&loc.origin===origin&&method==='GET'&&loc.pathname.includes('/finance/attachments/')){
     assert.equal(loc.pathname,'/api/administration/finance/attachments/'+fixtureId('b1',1))
     assert.equal(loc.searchParams.get('download'),downloadBefore?null:'prepare')
     downloadChecks++
     if(downloadState==='held') {
      await new Promise(resolve=>{releaseDownload=resolve})
      return r.fulfill({status:200,json:{href:approvedDownload}}).catch(()=>{})
     }
     if(downloadState==='broken')return r.fulfill({status:200,json:{}})
     if(downloadState==='ready')return r.fulfill({status:200,json:{href:approvedDownload}})
     return r.fulfill({status:503,json:{error:'attachment_download_failed'}})
    }
    if(downloadOnly&&r.request().url()===approvedDownload){
     downloadFiles++
     return r.fulfill({status:200,body:'%PDF-1.7 synthetic',headers:{
      'Content-Type':'application/pdf','Content-Disposition':'attachment; filename="fixture-invoice.pdf"',
     }})
    }
    if(loc.origin===origin&&method==='POST')unexpectedWrites++
    if(loc.origin!==database)return r.fulfill({status:404,json:{}})
    if(method==='OPTIONS')return r.fulfill({status:204,headers})
    if(cataloguesOnly&&(key==='events'&&loc.searchParams.get('select')==='id,name'||
       key==='admin_counterparties'&&loc.searchParams.get('select')?.includes('payment_terms_days'))){
     const rows=key==='events'?eventChoices:partyChoices
     const offset=Number(loc.searchParams.get('offset')||0),limit=Number(loc.searchParams.get('limit')||500)
     catalogueReads.push([key,offset,loc.searchParams.get('order')])
     const pageRows=rows.slice(offset,offset+limit)
     if(failCatalogue===key&&offset===500)return r.fulfill({status:200,json:[],headers:{...headers,'content-range':'*/501'}})
     return r.fulfill({status:200,json:pageRows,headers:{...headers,'content-range':`${offset}-${offset+pageRows.length-1}/501`}})
    }
    if(ledgerShapeOnly&&key==='admin_financial_documents')financeListReads++
    if(brokenLedger&&key==='upt_administration_finance_summary'){
     ledgerStarted++
     return r.fulfill({status:200,json:{documents:'1',drafts:'1',paid_cents:'not-a-number',outstanding_cents:'0',overdue_cents:'0',overdue_1_30:'0',overdue_31_60:'0',overdue_61_plus:'0'},headers})
    }
    if(ledgerDeadlineOnly&&holdLedger&&key==='upt_administration_finance_summary'){
     ledgerStarted++
     await new Promise(resolve=>{releaseLedger=resolve})
     return r.abort().catch(()=>{})
    }
    if(lineFixture&&ledgerOutage&&key==='upt_administration_finance_summary')return r.fulfill({status:503,json:{code:'PGRST000',message:'PRIVATE diagnostic'},headers:{...headers,'retry-after':'0','access-control-expose-headers':'Retry-After'}})
    if(lineFixture&&key==='admin_financial_lines'){
     const scope=loc.searchParams.get('document_id'),start=Number(loc.searchParams.get('offset')||0),limit=Number(loc.searchParams.get('limit')||500)
     if(scope)assert.equal(scope,`in.(${id})`)
     const outside=Array.from({length:500},(_,i)=>({...fullLine,id:'other-'+i,document_id:eventId,description:'Unrelated line'}))
     const firstLine=currencyOnly?{...fullLine,unit_price:5.1234}:fullLine
     const rows=(scope?[firstLine,otherLine]:[...outside,firstLine,otherLine]).slice(start,start+(incompleteLines?1:limit))
     return r.fulfill({status:200,json:rows,headers:{...headers,'content-range':`${start}-${start+rows.length-1}/${scope?2:502}`}})
    }
    if(key==='admin_financial_documents'&&loc.searchParams.get('select')==='id,kind,status,document_number,gross_amount,currency'){
     const scope=[loc.searchParams.get('kind'),loc.searchParams.get('status'),loc.searchParams.get('currency'),loc.searchParams.get('order')]
     assert.deepEqual(scope,['in.(sales_invoice,purchase_invoice)','in.(approved,issued,paid)','eq.EUR','created_at.desc,id.asc'])
     const offset=Number(loc.searchParams.get('offset')||0),limit=Number(loc.searchParams.get('limit')||500)
     originalReads.push(offset)
     const rows=originalFixture&&originalFixture!=='empty'?originalExamples:[]
     const part=originalFixture==='short'&&offset>0?[]:rows.slice(offset,offset+limit)
     const total=rows.length
     return r.fulfill({status:200,json:part,headers:{...headers,'content-range':(part.length?`${offset}-${offset+part.length-1}`:'*')+'/'+total}})
    }
    if(relatedFixture&&Object.hasOwn(relatedRows,key)){
     const [kind,foreignCount,row]=relatedRows[key]
     const scope=loc.searchParams.get('document_id'),limit=Number(loc.searchParams.get('limit')||1000)
     const offset=Number(loc.searchParams.get('offset')||0)
     relatedReads.push([kind,scope,offset,loc.searchParams.get('order')])
     const rows=[...Array.from({length:scope?0:foreignCount},(_,i)=>({...row,id:fixtureId('b0',i),document_id:eventId})),
      {...row,id:fixtureId('b1',1),...(kind==='payments'?brokenPayment:kind==='reminders'?brokenReminder:{})}]
     if(expandedAttachments&&kind==='attachments')for(let i=1;i<=420;i++)rows.push({...row,id:fixtureId('b2',i),
      storage_path:'synthetic/batch-'+i+'.pdf',original_name:'Fixture bulk attachment '+i+'.pdf'})
     const part=kind===failedRelated?[]:rows.slice(offset,offset+limit)
     return r.fulfill({status:200,json:part,headers:{...headers,'content-range':(part.length?`${offset}-${offset+part.length-1}`:'*')+'/'+rows.length}})
    }
    if(relatedFixture&&key==='upload_security_scans'){
     assert.equal(loc.searchParams.get('bucket_id'),'eq.admin-financial-attachments')
     if(failedScan)return r.fulfill({status:503,json:{code:'PGRST000',message:'PRIVATE diagnostic'},headers:{...headers,'retry-after':'0','access-control-expose-headers':'Retry-After'}})
     const paths=loc.searchParams.get('storage_path').slice(4,-1).split(',')
     scanReads.push(paths.length)
     return r.fulfill({status:200,json:paths.map(storage_path=>({storage_path,status:'clean'})),headers})
    }
    let json=key==='upt_current_session_context'?[profile]:loc.pathname==='/auth/v1/user'?actor:
     key==='upt_is_admin'||key==='upt_can_manage_administration'?true:
     key==='upt_chat_unread_total'||key==='upt_notification_badge_count'?0:
     key==='events'?[event]:
     reconciliationOnly&&key==='upt_administration_finance_summary'?{unpaid:'1',partial:'0',settled:'2',overpaid:'0'}:
     key==='upt_administration_finance_summary'?{documents:lineFixture?'1':'0',drafts:lineFixture?'1':'0',paid_cents:'0',outstanding_cents:'0',overdue_cents:'0',overdue_1_30:'0',overdue_31_60:'0',overdue_61_plus:'0'}:
     lineFixture&&key==='upt_administration_document_balances'?[{id,paid_cents:relatedFixture?'200':'0',credited_cents:'0',outstanding_cents:relatedFixture?'800':'1000'}]:
     invalidSettlementOnly&&key==='admin_financial_payments'?[{
      id:fixtureId('b1',1),amount:invoice.gross_amount,paid_on:'2026-03-08',bank_reference:'Synthetic settlement'
     }]:
     key==='admin_financial_documents'&&loc.searchParams.get('kind')!=='eq.credit_note'?[invalidSettlementOnly||statusWorkspaceOnly?{...invoice,status:invoiceStatus}:relatedFixture?{...invoice,status:'issued',currency:documentCurrency}:cataloguesOnly?{...invoice,counterparty_id:olderParty.id}:invoice]:[]
    if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
    return r.fulfill({status:200,json,headers:{...headers,'content-range':Array.isArray(json)&&json.length===0?'*/0':'0-0/'+(Array.isArray(json)?json.length:1)}})
   })
   const tap=target=>mobile?target.tap({timeout:15_000}):target.click({timeout:15_000})
   if(administrationNavOnly){
    await page.goto(origin+'/portals/administration/finance',{waitUntil:'domcontentloaded'})
    const financeTab=page.locator('button[data-administration-category="finance"]')
    await financeTab.waitFor()
    if(!mobile){
     await financeTab.focus()
     await page.keyboard.press('Enter')
     await page.locator('#administration-subtabs a:focus').waitFor()
     await page.keyboard.press('Escape')
     await page.locator('#administration-subtabs').waitFor({state:'hidden'})
     assert.equal(await financeTab.evaluate(button=>button===button.ownerDocument.activeElement),true)
    }
    await tap(financeTab)
    const activeFinance=page.locator('a[data-administration-subtab="finance"][aria-current="page"]')
    await activeFinance.waitFor()
    assert.equal(await activeFinance.getAttribute('href'),'/portals/administration/finance')
    const home=page.locator('a[data-administration-category="overview"]')
    await tap(home)
    await page.waitForURL(u=>u.pathname==='/portals/administration')
    await page.locator('a[data-administration-category="overview"][aria-current="page"]').waitFor()
    await page.locator('#administration-subtabs').waitFor({state:'hidden'})
    assert.equal(unexpectedWrites,0)
    console.log('PASS active Administration navigation stays in its own portal',locale,mobile?'mobile':'desktop')
    continue
   }
   if(lineInputOnly){
    const target=(locale==='fr'||locale==='de')===mobile?finance:'/portals/administration/finance'
    const add=lineCopy[locale][2]
    lineFixture=true
    const open=()=>page.goto(origin+target,{waitUntil:'domcontentloaded'})
    await open()
    const form=page.locator('form').filter({has:page.getByRole('button',{name:add,exact:true})})
    const write=async invalid=>{
     await form.locator('input[name="description"]').fill('Fictional beverage')
     await form.locator('input[name="unit_price"]').fill('2.50')
     if(invalid)await form.evaluate(element=>{
      const duplicate=document.createElement('input')
      duplicate.type='hidden';duplicate.name='unit_price';duplicate.value='9.99';element.append(duplicate)
     })
     const settled=page.waitForResponse(response=>response.request().headers()['x-uptilldawn-action-hint']===lineInputAction)
     await tap(form.getByRole('button',{name:add,exact:true}))
     const result=await (await settled).json()
     const expected=target+(invalid?'?error=1':'')
     assert.deepEqual(result,{redirect:expected})
     await page.waitForURL(u=>u.pathname+u.search===expected)
    }
    await write(true)
    assert.equal(lineDocumentReads,0)
    assert.equal(lineWrites.length,0)
    await open()
    await write(false)
    assert.equal(lineDocumentReads,1)
    assert.equal(lineWrites.length,1)
    assert.deepEqual({...lineWrites[0],id:null},{id:null,document_id:id,
     description:'Fictional beverage',quantity:1,unit_price:2.5,vat_rate:21})
    assert.equal(unexpectedWrites,0)
    console.log('PASS ambiguous price rejected, corrected invoice line saved once in the same workspace',target,locale,mobile?'mobile':'desktop')
    continue
   }
   if(draftAttemptOnly){
    const [warn,retry,saved]=draftLabels[locale]
    for(const target of [finance,'/portals/administration/finance']){
     const prior=draftAttempts.length,accepted=draftAccepted,checks=draftReceiptReads
     draftGatewayFailures=1
     await financeEvidence?.start(page)
     await page.goto(origin+target,{waitUntil:'domcontentloaded'})
     const form=page.locator('[data-finance-draft-create]')
     const field=name=>form.locator('[name="'+name+'"]')
     const submit=form.locator('button[type="submit"]')
     const fields={document_number:'DRAFT-FIXTURE-ONLY',notes:'Fixture notes must remain',net_amount:'5',tax_amount:'1'}
     for(const [name,value] of Object.entries(fields))await field(name).fill(value)
     await tap(submit)
     await form.getByRole('alert').getByText(warn,{exact:false}).waitFor()
     assert.equal(page.url(),origin+target)
     for(const [name,value] of Object.entries(fields)){
      assert.equal(await field(name).inputValue(),value)
      assert.equal(await field(name).isDisabled(),true)
     }
     assert.equal(draftAttempts.length,prior+1)
     assert.equal(draftAccepted,accepted+1)
     await tap(form.getByRole('button',{name:retry,exact:true}))
     await form.getByRole('status').getByText(saved,{exact:true}).waitFor()
     assert.equal(draftAttempts.length,prior+2)
     assert.deepEqual(draftAttempts[prior+1],draftAttempts[prior])
     assert.equal(draftAccepted,accepted+1)
     assert.equal(draftReceiptReads,checks+1)
     assert.equal(await field('document_number').inputValue(),'')
     assert.equal(page.url(),origin+target)
     assert.equal(unexpectedWrites,0)
     await financeEvidence?.finish(page)
     console.log('PASS finance draft keeps input and reconfirms once after a lost response',target,locale,mobile?'mobile':'desktop')
    }
    continue
   }
   if(reconciliationOnly){
    for(const target of [bank,'/portals/administration/modules/banking']){
     const url=origin+target+'?fixture=reconciliation'
     await page.goto(url,{waitUntil:'domcontentloaded'})
     const link=page.locator('a[href="/api/administration/finance/summary/export"]')
     const alert=link.locator('..').getByRole('alert')
     const before=csvReads
     for(const state of ['failed','invalid']){
      csvState=state
      await Promise.all([page.waitForResponse(r=>r.url().endsWith('/finance/summary/export')),tap(link)])
      await alert.getByText(reconciliationFailure[locale],{exact:true}).waitFor()
      assert.equal(page.url(),url)
     }
     csvState='ready'
     const pendingFile=page.waitForEvent('download')
     await tap(link)
     const file=await pendingFile
     assert.equal(file.suggestedFilename(),'invoice-reconciliation-summary.csv')
     assert.match(await readFile(await file.path(),'utf8'),/"unpaid";"1"/)
     await alert.waitFor({state:'detached'})
     assert.equal(page.url(),url)
     assert.equal(csvReads,before+3)
     assert.equal(draftSaves+unexpectedWrites,0)
     console.log('PASS reconciliation CSV remains in banking workspace',target,locale,mobile?'mobile':'desktop')
    }
    continue
   }
   if(csvOnly){
    for(const target of [finance,'/portals/administration/finance']){
     const url=origin+target+'?fixture=finance#finance-document-list'
     csvState='failed'
     const before=csvReads
     await page.goto(url,{waitUntil:'domcontentloaded'})
     const link=page.locator('a[href="/api/administration/finance/export"]')
     await link.waitFor()
     const failure=page.getByRole('alert').filter({hasText:csvCopy[locale][0]})
     const limited=page.getByRole('alert').filter({hasText:csvCopy[locale][1]})
     await Promise.all([page.waitForResponse(r=>r.url().endsWith('/api/administration/finance/export')),tap(link)])
     if(csvBefore){
      await page.waitForURL(/\/api\/administration\/finance\/export$/)
      assert.match(await page.locator('body').textContent(),/fixture_ledger_unavailable/)
      console.log('REPRO financial export replaces the selected finance view with JSON',target)
      continue
     }
     await failure.waitFor()
     assert.equal(page.url(),url)
     csvState='held'
     const held=page.waitForRequest(r=>r.url().endsWith('/api/administration/finance/export'))
     await tap(link)
     await held
     await expectValue(()=>csvReads,before+2)
     await tap(link)
     assert.equal(csvReads,before+2,'the same in-flight export is never sent twice')
     await page.clock.fastForward(30_001)
     await failure.waitFor()
     assert.equal(page.url(),url)
     releaseCsv()
     csvState='limited'
     await tap(link)
     await limited.waitFor()
     assert.equal(page.url(),url)
     csvState='invalid'
     await tap(link)
     await failure.waitFor()
     assert.equal(page.url(),url)
     csvState='ready'
     const pendingFile=page.waitForEvent('download')
     await tap(link)
     const file=await pendingFile
     assert.equal(file.suggestedFilename(),'administration-finance.csv')
     assert.match(await readFile(await file.path(),'utf8'),/"Fictief";"7\.50"/)
     assert.equal(page.url(),url)
     assert.equal(await failure.count()+await limited.count(),0)
     assert.equal(csvReads,before+5)
     assert.equal(draftSaves+unexpectedWrites,0)
     console.log('PASS finance CSV recovery and exact download without leaving',target,locale,mobile?'mobile':'desktop')
    }
    continue
   }
   if(downloadOnly){
    relatedFixture=true;lineFixture=true
    for(const target of [finance,'/portals/administration/finance']){
     const url=origin+target+'?fixture=finance#finance-document-list'
     await financeEvidence?.start(page)
     await page.goto(url,{waitUntil:'domcontentloaded'})
     const record=page.locator('#finance-document-'+id)
     const link=record.getByRole('link',{name:'Fixture retained attachment.pdf',exact:true})
     const failure=record.getByRole('alert').filter({hasText:downloadFailure[locale]})
     const before=downloadChecks,filesBefore=downloadFiles
     downloadState='failed'
     await link.waitFor()
     await Promise.all([page.waitForResponse(r=>r.url().includes('/finance/attachments/')&&r.status()===503),tap(link)])

     if(downloadBefore){
      await page.waitForURL(/\/api\/administration\/finance\/attachments\//)
      assert.match(await page.locator('body').textContent(),/attachment_download_failed/)
      console.log('REPRO attachment click replaces finance dossier with an API error',target,locale,mobile?'mobile':'desktop')
      continue
     }
     await failure.waitFor()
     assert.equal(page.url(),url)
     await record.getByText('Fixture retained payment',{exact:false}).first().waitFor()
     assert.equal(downloadFiles,filesBefore)
     downloadState='held'
     await tap(link)
     await expectValue(()=>downloadChecks,before+2)
     await tap(link)
     assert.equal(downloadChecks,before+2,'Only one request while preparing the same file')
     await page.clock.fastForward(10_000)
     await failure.waitFor()
     assert.equal(page.url(),url)
     releaseDownload()
     downloadState='broken'
     await tap(link)
     await expectValue(()=>downloadChecks,before+3)
     await failure.waitFor()
     assert.equal(downloadFiles,filesBefore,'Neither late nor incomplete responses initiate a download')
     downloadState='ready'
     const received=page.waitForEvent('download')
     await tap(link)
     const download=await received
     assert.equal(download.suggestedFilename(),'fixture-invoice.pdf')
     assert.equal(await download.failure(),null)
     assert.equal(downloadFiles,filesBefore+1)
     assert.equal(downloadChecks,before+4)
     assert.equal(page.url(),url)
     assert.equal(await failure.count(),0)
     assert.equal(draftSaves+unexpectedWrites,0)
     await financeEvidence?.finish(page)
     console.log('PASS attachment prepare, same-page retry and actual download',target,locale,mobile?'mobile':'desktop')
    }
    continue
   }
   if(shellAiOnly){
    const [officeLabel,adminInput,officeTitle]=shellAiLabels[locale]
    for(const target of [finance,'/portals/administration/finance']){
     const url=origin+target
     const loaded=panelLoads
     await financeEvidence?.start(page)
     await page.goto(url,{waitUntil:'domcontentloaded'})
     const launcher=page.locator('button[aria-expanded].bg-violet-600').filter({has:page.locator('span[class="sm:hidden"]')})
     await launcher.waitFor()
     assert.equal(panelLoads,loaded,'the closed panel does not load its client chunk')
     await (mobile?launcher.tap():launcher.click())
     await page.getByPlaceholder(adminInput,{exact:true}).waitFor()
     assert.ok(panelLoads>loaded,'opening the panel loads its client chunk')
     const workspaceTabs=launcher.locator('xpath=..').locator('button[aria-pressed]')
     assert.equal(await workspaceTabs.count(),2)
     const officeTab=workspaceTabs.last()
     assert.ok((await officeTab.textContent())?.trim(),officeLabel)
     await (mobile?officeTab.tap():officeTab.click())
     await page.getByRole('heading',{name:officeTitle,exact:true}).waitFor()
     const adminTab=workspaceTabs.first()
     await (mobile?adminTab.tap():adminTab.click())
     await page.getByPlaceholder(adminInput,{exact:true}).waitFor()
     await page.evaluate(()=>window.dispatchEvent(new CustomEvent('uptilldawn-navigation-expanded',{detail:{open:true}})))
     await page.getByPlaceholder(adminInput,{exact:true}).waitFor({state:'detached'})
     assert.equal(await launcher.getAttribute('aria-expanded'),'false')
     assert.equal(page.url(),url)
     assert.equal(draftSaves+unexpectedWrites,0)
     await financeEvidence?.finish(page)
     console.log('PASS AI client panel stays lazy and keeps both workspaces',target,locale,mobile?'mobile':'desktop')
    }
    continue
   }
   if(ledgerShapeOnly){
    for(const target of [finance,'/portals/administration/finance']){
     const url=origin+target+'?fixture=ledger-shape'
     ledgerStarted=0
     lineFixture=true
     brokenLedger=true
     financeListReads=0
     await financeEvidence?.start(page)
     await page.goto(url,{waitUntil:'domcontentloaded'})
     await expectValue(()=>ledgerStarted,1)
     const unavailable=page.locator('[data-finance-ledger-unavailable]')
     if(ledgerShapeBefore){
      await expectValue(()=>financeListReads>0,true)
      assert.equal(await unavailable.count(),0)
      console.log('REPRO invalid ledger continues to the finance view instead of offering a same-portal retry',target,locale)
      continue
     }
     await unavailable.getByRole('alert').waitFor()
     assert.equal(financeListReads,0,'do not render or query finance lists using an invalid ledger')
     assert.equal(page.url(),url)
     brokenLedger=false
     await tap(unavailable.getByRole('link',{name:ledgerRetryCopy[locale],exact:true}))
     await page.locator('#finance-document-'+id).waitFor()
     assert.equal(await unavailable.count(),0)
     assert.equal(page.url(),url)
     assert.equal(draftSaves+unexpectedWrites,0)
     await financeEvidence?.finish(page)
     console.log('PASS invalid ledger recovers via read-only retry',target,locale,mobile?'mobile':'desktop')
    }
    continue
   }
   if(ledgerDeadlineOnly){
    for(const target of [finance,'/portals/administration/finance']){
     const url=origin+target+'?fixture=ledger'
     holdLedger=true
     ledgerStarted=0
     lineFixture=true
     await financeEvidence?.start(page)
     await page.goto(url,{waitUntil:'domcontentloaded'})
     await expectValue(()=>ledgerStarted,1)
     await page.clock.fastForward(8050)
     const unavailable=page.locator('[data-finance-ledger-unavailable]')
     if(ledgerDeadlineBefore){
      assert.equal(await unavailable.count(),0)
      assert.equal(await page.locator('#finance-document-'+id).count(),0)
      holdLedger=false
      releaseLedger()
      await financeEvidence?.finish(page)
      console.log('REPRO ledger view never offers retry after request stalls',target,locale,mobile?'mobile':'desktop')
      continue
     }
     await unavailable.getByRole('alert').waitFor()
     assert.equal(await page.locator('#finance-document-'+id).count(),0)
     assert.equal(page.url(),url)
     holdLedger=false
     releaseLedger()
     const retry=unavailable.getByRole('link',{name:ledgerRetryCopy[locale],exact:true})
     await (mobile?retry.tap():retry.click())
     await page.locator('#finance-document-'+id).waitFor()
     assert.equal(await unavailable.count(),0)
     assert.equal(page.url(),url)
     assert.equal(draftSaves+unexpectedWrites,0)
     await financeEvidence?.finish(page)
     console.log('PASS stalled ledger can recover without writes in the same portal',target,locale,mobile?'mobile':'desktop')
    }
    continue
   }
   if(paymentConfirmationOnly){
    for(const target of [finance,'/portals/administration/finance']){
     const url=origin+target+'?paymentUnconfirmed=1'
     await page.goto(url,{waitUntil:'domcontentloaded'})
     await page.getByRole('alert').filter({hasText:paymentConfirmation[locale]}).waitFor()
     assert.equal(page.url(),url,'stay in the exact workspace when confirming a recorded payment')
     assert.equal(draftSaves+unexpectedWrites,0)
     console.log('PASS payment receipt warning without replay',target,locale,mobile?'mobile':'desktop')
    }
    continue
   }
   if(statusWorkspaceOnly){
    lineFixture=true
    for(const target of [finance,'/portals/administration/finance']){
     invoiceStatus='approved'
     const url=origin+target
     const before=statusWrites.length
     await page.goto(url,{waitUntil:'domcontentloaded'})
     const status=page.locator('form').filter({has:page.locator('input[name="status"][value="issued"]')})
     await status.waitFor()
     const marker=status.locator('input[name="admin_finance_workspace"]')
     const expectedWorkspace=target===finance?'admin':null
     const sentWorkspace=await marker.count()?await marker.getAttribute('value'):null
     const requestOutcome=page.waitForResponse(item=>item.request().headers()['x-uptilldawn-action-hint']===statusAction)
     await tap(status.getByRole('button'))
     const response=await requestOutcome
     assert.equal(response.status(),200)
     assert.equal((await response.json()).redirect,target,'status update stays in the opened finance portal')
     assert.equal(sentWorkspace,expectedWorkspace)
     await expectValue(()=>statusWrites.length,before+1)
     assert.equal(page.url(),url)
     assert.equal(unexpectedWrites,0)
     console.log('PASS status change remains in the selected finance portal',target,locale,mobile?'mobile':'desktop')
    }
    continue
   }
   if(invalidSettlementOnly){
    const warning={
     nl:'Er is een betaling of creditnota geboekt terwijl de factuurstatus dit niet toelaat.',
     fr:'Un paiement ou une note de crédit a été enregistré alors que le statut de la facture ne le permet pas.',
     en:'A payment or credit note was recorded while the invoice status does not allow it.',
     de:'Eine Zahlung oder Gutschrift wurde erfasst, obwohl der Rechnungsstatus dies nicht zulässt.',
    }[locale]
    for(const target of [invoices,'/portals/administration/modules/invoices']){
     const url=origin+target+'/'+id
     for(const status of ['review','void','issued']){
      invoiceStatus=status
      await page.goto(url,{waitUntil:'domcontentloaded'})
      await page.getByText('Synthetic settlement',{exact:false}).waitFor()
      if(status==='issued'){
       const progress=page.getByRole('progressbar')
       await progress.waitFor()
       assert.equal(await progress.getAttribute('aria-valuenow'),'100')
       assert.equal(await page.getByText(warning,{exact:true}).count(),0)
      }else{
       await page.getByText(warning,{exact:true}).waitFor()
       assert.equal(await page.getByRole('progressbar').count(),0)
      }
      assert.equal(page.url(),url)
      assert.equal(draftSaves+unexpectedWrites,0)
     }
     console.log('PASS invalid invoice settlement is flagged in the same portal without claiming a completed payment',target,locale,mobile?'mobile':'desktop')
    }
    continue
   }
   if(attachmentConfirmationOnly){
    for(const target of [finance,'/portals/administration/finance']){
     const url=origin+target+'?attachmentUnconfirmed=1'
     await financeEvidence?.start(page)
     await page.goto(url,{waitUntil:'domcontentloaded'})
     await page.getByRole('alert').filter({hasText:attachmentConfirmation[locale]}).waitFor()
     assert.equal(page.url(),url,'stay in the exact workspace when confirming an attachment')
     assert.equal(draftSaves+unexpectedWrites,0)
     await financeEvidence?.finish(page)
     console.log('PASS attachment confirmation warning in the same workspace',target,locale,mobile?'mobile':'desktop')
    }
    continue
   }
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
   const checkLines=async routes=>{
    const [warn,retry,add]=lineCopy[locale]
    for(const target of routes){
     const url=origin+target+'?fixture=finance#finance-document-list'
     lineFixture=true;incompleteLines=false
     await page.goto(url,{waitUntil:'domcontentloaded'})
     const record=page.locator('#finance-document-'+id)
     await record.waitFor()
     const line=record.locator('[data-finance-line="'+fullLine.id+'"]').getByText('Fixture visible invoice line',{exact:false})
     assert.equal(await line.count(),1,'older lines from other invoices must not hide this invoice line')
     assert.equal(await record.locator('[data-finance-line="'+otherLine.id+'"]').getByText('Fixture second visible line',{exact:false}).count(),1)
     assert.equal(await page.getByText('Unrelated line',{exact:false}).count(),0)
     incompleteLines=true
     await page.reload({waitUntil:'domcontentloaded'})
     const warning=page.getByText(warn,{exact:true})
     await warning.waitFor()
     assert.equal(await line.count(),0)
     assert.equal(await record.getByRole('button',{name:add,exact:true}).count(),0)
     incompleteLines=false
     await tap(page.getByRole('link',{name:retry,exact:true}))
     await line.waitFor()
     assert.equal(new URL(page.url()).pathname,target)
     assert.equal(new URL(page.url()).searchParams.get('fixture'),'finance')
     ledgerOutage=true
     await page.reload({waitUntil:'domcontentloaded'})
     const unavailable=page.locator('[data-finance-ledger-unavailable]')
     await unavailable.getByRole('alert').waitFor()
     assert.equal(await record.count(),0)
     assert.equal(await page.getByText('PRIVATE diagnostic',{exact:false}).count(),0)
     ledgerOutage=false
     await tap(unavailable.getByRole('link'))
     await line.waitFor()
     assert.equal(new URL(page.url()).pathname,target)
     assert.equal(draftSaves+unexpectedWrites,0)
     console.log('PASS finance lines are scoped and incomplete data can be reloaded',target,locale,mobile?'mobile':'desktop')
    }
    lineFixture=false
   }
   if(originalsOnly||(!cataloguesOnly&&!linesOnly&&!relatedOnly)){
    const routes=originalsOnly?[finance,'/portals/administration/finance']:[(locale==='fr'||locale==='de')===mobile?finance:'/portals/administration/finance']
    for(const target of routes){
     const url=origin+target+'?fixture=finance'
     lineFixture=true;originalFixture='complete';originalReads.length=0
     await financeEvidence?.start(page)
     await page.goto(url,{waitUntil:'domcontentloaded'})
     const field=page.locator('select[name="original_invoice_id"]')
     const form=page.locator('form').filter({has:field})
     const type=form.locator('select[name="kind"]')
     const creditChoice=type.locator('option[value="credit_note"]')
     const archived=originalExamples.at(-1)
     await field.selectOption(archived.id)
     assert.equal(await field.inputValue(),archived.id)
     assert.equal(await creditChoice.isDisabled(),false)
     assert.equal(await page.locator('#finance-document-'+archived.id).count(),0)
     assert.deepEqual(originalReads,[0,500])
     originalFixture='short'
     await page.reload({waitUntil:'domcontentloaded'})
     const warning=page.locator('[data-original-invoices-unavailable]')
     await warning.getByRole('alert').waitFor()
     assert.equal(await field.isDisabled(),true)
     assert.equal(await creditChoice.isDisabled(),true)
     assert.equal(await form.locator('button[type="submit"]').isEnabled(),true)
     originalFixture='complete'
     await tap(warning.getByRole('link',{name:originalLabels[locale],exact:true}))
     await field.selectOption(archived.id)
     assert.equal(page.url(),url)
     originalFixture='empty'
     await page.reload({waitUntil:'domcontentloaded'})
     await page.locator('[data-original-invoices-empty]').waitFor()
     assert.equal(await warning.count(),0)
     assert.equal(await creditChoice.isDisabled(),true)
     assert.equal(draftSaves+unexpectedWrites,0)
     await financeEvidence?.finish(page)
     console.log('PASS older original invoices selectable with same-portal recovery',target,locale,mobile?'mobile':'desktop')
    }
    lineFixture=false;originalFixture=''
    if(originalsOnly)continue
   }
   if(currencyOnly){
    relatedFixture=true;lineFixture=true
    const formatLocale={nl:'nl-BE',fr:'fr-BE',de:'de-BE',en:'en-BE'}[locale]
    for(const target of [finance,'/portals/administration/finance']){
     for(const currency of ['EUR','CHF']){
      documentCurrency=currency
      await page.goto(origin+target+'?fixture=finance&related=1&currency='+currency+'#finance-document-list',{waitUntil:'domcontentloaded'})
      const [priceLabel,paidLabel,outstandingLabel]=await page.evaluate(({formatLocale,currency})=>
       [[5.1234,4],[2,undefined],[8,undefined]].map(([amount,maximumFractionDigits])=>
        new Intl.NumberFormat(formatLocale,{style:'currency',currency,maximumFractionDigits}).format(amount)),{formatLocale,currency})
      const normalize=text=>text.replace(/\s/gu,' ')
      const record=page.locator('#finance-document-'+id)
      const line=record.locator('[data-finance-line="'+fullLine.id+'"]')
      await line.waitFor()
      const unit=normalize(await line.innerText())
      assert.ok(unit.includes(normalize(priceLabel)),target+' '+locale+' '+currency+' unit price: '+unit+' expected '+priceLabel)
      const payment=record.getByText('Fixture retained payment',{exact:false})
      assert.ok(normalize(await payment.innerText()).includes(normalize(paidLabel)),target+' '+locale+' '+currency+' payment history')
      assert.ok(normalize(await record.innerText()).includes(normalize(outstandingLabel)),target+' '+locale+' '+currency+' balance')
      assert.equal(draftSaves+unexpectedWrites,0)
     }
     console.log('PASS balances, recorded payments and line prices use the invoice currency',target,locale,mobile?'mobile':'desktop')
    }
    continue
   }
   if(relatedOnly||(!cataloguesOnly&&!linesOnly)){
    relatedFixture=true;lineFixture=true
    const routes=relatedOnly?[finance,'/portals/administration/finance']:[(locale==='fr'||locale==='de')===mobile?finance:'/portals/administration/finance']
    for(const target of routes){
     const url=origin+target+'?fixture=finance&related=1#finance-document-list'
     relatedReads.length=0
     await financeEvidence?.start(page)
     const open=()=>page.goto(url,{waitUntil:'domcontentloaded'})
     await open()
     const record=page.locator('#finance-document-'+id)
     const attachment=record.locator('a[href^="/api/administration/finance/attachments/"]')
     await attachment.waitFor()
     for(const [kind,,,label] of Object.values(relatedRows)){
      await record.getByText(label,{exact:false}).first().waitFor()
      assert.deepEqual(relatedReads.filter(e=>e[0]===kind),[[kind,'in.('+id+')',0,'created_at.desc,id.asc']])
     }
     if(paymentRowsOnly){
      for(const field of [{amount:'2.001'},{paid_on:'2026-02-30'},{bank_reference:123}]){
       brokenPayment=field
       await page.reload({waitUntil:'domcontentloaded'})
       const warning=record.locator('[data-finance-related-unavailable="payments"]')
       await warning.getByRole('alert').waitFor()
       assert.equal(await record.getByText('Fixture retained payment',{exact:false}).count(),0)
       assert.equal(await record.locator('form input[name="payment_id"]').count(),0)
       await record.getByText('Fixture retained reminder',{exact:false}).first().waitFor()
       await attachment.waitFor()
       brokenPayment=null
       await tap(warning.getByRole('link',{name:reloadRelated[locale],exact:true}))
       await record.getByText('Fixture retained payment',{exact:false}).waitFor()
       assert.equal(new URL(page.url()).pathname+new URL(page.url()).search,target+'?fixture=finance&related=1')
      }
      for(const field of [{revision:0},{recipient_email:'missing-recipient'}]){
       brokenReminder=field
       await page.reload({waitUntil:'domcontentloaded'})
       const warning=record.locator('[data-finance-related-unavailable="reminders"]')
       await warning.getByRole('alert').waitFor()
       assert.equal(await record.getByText('Fixture retained reminder',{exact:false}).count(),0)
       assert.equal(await record.locator('form input[name="reminder_id"]').count(),0)
       await record.getByText('Fixture retained payment',{exact:false}).first().waitFor()
       await attachment.waitFor()
       brokenReminder=null
       await tap(warning.getByRole('link',{name:reloadRelated[locale],exact:true}))
       await record.getByText('Fixture retained reminder',{exact:false}).first().waitFor()
       assert.equal(new URL(page.url()).pathname+new URL(page.url()).search,target+'?fixture=finance&related=1')
      }
      assert.equal(draftSaves+unexpectedWrites,0)
      await financeEvidence?.finish(page)
      console.log('PASS invalid finance payment and reminder histories recover in the same portal',target,locale,mobile?'mobile':'desktop')
      continue
     }
     for(const [kind,,,label] of Object.values(relatedRows)){
      failedRelated=kind
      await page.reload({waitUntil:'domcontentloaded'})
      const warning=record.locator('[data-finance-related-unavailable="'+kind+'"]')
      await warning.getByRole('alert').waitFor()
      assert.equal(await record.getByText(label,{exact:false}).count(),0)
      for(const [other,,,otherLabel] of Object.values(relatedRows))if(other!==kind)
       await record.getByText(otherLabel,{exact:false}).first().waitFor()
      if(kind==='payments')assert.equal(await record.locator('form input[name="payment_id"]').count(),0)
      if(kind==='reminders')assert.equal(await record.locator('form textarea[name="body"]').count(),0)
      failedRelated=''
      await tap(warning.getByRole('link',{name:reloadRelated[locale],exact:true}))
      await record.getByText(label,{exact:false}).first().waitFor()
      assert.equal(new URL(page.url()).pathname+new URL(page.url()).search,target+'?fixture=finance&related=1')
     }
     failedScan=true
     await page.reload({waitUntil:'domcontentloaded'})
     await record.getByText('Fixture retained attachment.pdf',{exact:false}).waitFor()
     assert.equal(await attachment.count(),0)
     failedScan=false
     await page.reload({waitUntil:'domcontentloaded'})
     await attachment.waitFor()
     if(relatedOnly&&locale==='nl'&&!mobile&&target===finance){
      expandedAttachments=true;scanReads.length=0
      await page.reload({waitUntil:'domcontentloaded'})
      const finalAttachment=record.getByText('Fixture bulk attachment 420.pdf',{exact:false})
      await finalAttachment.waitFor()
      assert.equal(await finalAttachment.locator('xpath=ancestor::a').count(),0)
      assert.match(await finalAttachment.textContent(),/Scanstatus niet beschikbaar/)
      assert.deepEqual(scanReads,Array(12).fill(35))
      expandedAttachments=false
     }
     assert.equal(draftSaves+unexpectedWrites,0)
     await financeEvidence?.finish(page)
     console.log('PASS scoped finance payments, reminders and attachments with independent recovery',target,locale,mobile?'mobile':'desktop')
    }
    relatedFixture=false;lineFixture=false
    if(relatedOnly)continue
   }
   if(cataloguesOnly){
    const target=[finance,'/portals/administration/finance'][Number((locale==='nl'||locale==='fr')===mobile)]
    const read=()=>page.goto(origin+target,{waitUntil:'domcontentloaded'})
    const draft=page.locator('form').filter({has:page.locator('select[name="event_id"]')})
    const linkForm=page.locator('form').filter({has:page.locator('input[name="document_id"][value="'+id+'"]')})
     .filter({has:page.locator('select[name="counterparty_id"]')})
    const savedParty=linkForm.locator('select[name="counterparty_id"]')
    const invalid=page.locator('[data-finance-catalogue-unavailable]')
    const chooseEvent=draft.locator('select[name="event_id"]')
    const chooseParty=draft.locator('select[name="counterparty_id"]')
    await read()
    await chooseEvent.selectOption(olderEvent.id)
    await chooseParty.selectOption(olderParty.id)
    assert.equal(await savedParty.inputValue(),olderParty.id)
    assert.ok(catalogueReads.some(([kind,offset,order])=>kind==='events'&&offset===500&&order==='start_at.desc,id.asc'))
    assert.ok(catalogueReads.some(([kind,offset,order])=>kind==='admin_counterparties'&&offset===500&&order==='name.asc,id.asc'))
    failCatalogue='events'
    await read()
    await invalid.getByRole('alert').waitFor()
    assert.equal(await chooseEvent.isDisabled(),true)
    assert.equal(await chooseEvent.locator('option').count(),1)
    assert.equal(await draft.locator('button[type="submit"]').isDisabled(),true)
    assert.equal(await savedParty.inputValue(),olderParty.id,'a separate event outage must not clear the confirmed relationship')
    assert.equal(await linkForm.getByRole('button').isEnabled(),true)
    failCatalogue='admin_counterparties'
    await tap(invalid.getByRole('link',{name:catalogueCopy[locale][0],exact:true}))
    await page.waitForFunction(()=>document.querySelector('select[name="event_id"]')?.disabled===false)
    await invalid.getByRole('alert').waitFor()
    assert.equal(await chooseParty.isDisabled(),true)
    assert.equal(await draft.locator('button[type="submit"]').isDisabled(),true)
    assert.equal(await savedParty.inputValue(),olderParty.id)
    assert.equal(await savedParty.locator('option:checked').textContent(),catalogueCopy[locale][1])
    assert.equal(await linkForm.getByRole('button').isDisabled(),true)
    failCatalogue=null
    await tap(invalid.getByRole('link',{name:catalogueCopy[locale][0],exact:true}))
    await invalid.waitFor({state:'detached'})
    await chooseEvent.selectOption(olderEvent.id)
    await chooseParty.selectOption(olderParty.id)
    assert.equal(await savedParty.inputValue(),olderParty.id)
    assert.equal(await linkForm.getByRole('button').isEnabled(),true)
    assert.equal(new URL(page.url()).pathname,target)
    assert.equal(draftSaves+unexpectedWrites,0)
    console.log('PASS finance catalogue pagination, linked draft preserved and same-portal recovery',target,locale,mobile?'mobile':'desktop')
    continue
   }
   await financeEvidence?.start(page)
   await checkLines(linesOnly?[finance,'/portals/administration/finance']:[finance])
   await financeEvidence?.finish(page)
   if(linesOnly)continue
   const otherPortals=[]
   page.on('framenavigated',frame=>{if(frame===page.mainFrame()&&frame.url().startsWith(origin+'/portals/'))otherPortals.push(frame.url())})
   await page.goto(origin+'/admin')
   await page.locator('main h1.font-black').waitFor({state:'visible'})
   await open('manage','admin-invoices')
   const filter=page.locator('form').filter({has:page.locator('select[name="invoiceKind"]')})
   await filter.locator('select[name="invoiceKind"]').selectOption('sales_invoice')
   await tap(filter.locator('button'))
   await page.waitForURL(u=>u.pathname===invoices&&u.searchParams.get('invoiceKind')==='sales_invoice')
   await tap(page.locator('main a[href="'+invoices+'/'+id+'"]'))
   await path(invoices+'/'+id)
   await page.locator('[data-invoice-combined]').waitFor()
   await tap(page.locator('main a[href="'+invoices+'/'+id+'/peppol"]'))
   await path(invoices+'/'+id+'/peppol')
   const prepare=page.locator('main section').filter({has:page.locator('h1')})
   const check=page.waitForResponse(r=>r.url().includes('/peppol/prepare?'))
   await tap(prepare.locator('button').first())
   assert.equal((await check).status(),200)
   await tap(page.locator('main a[href="'+finance+'/billing"]'))
   await path(finance+'/billing')
   await page.locator('main form input[name="admin_finance_workspace"]').waitFor({state:'attached'})
   await tap(page.locator('main a[href="'+invoices+'"]'))
   await path(invoices)
   await page.goto(origin+'/admin',{waitUntil:'domcontentloaded'})
   await page.locator('main h1.font-black').waitFor({state:'visible'})
   await open('manage','admin-banking')
   await tap(page.locator('main a[href="'+finance+'"]').first())
   await path(finance)
   const draft=page.locator('main form').filter({has:page.locator('input[name="name"]')})
   await draft.locator('input[name="name"]').fill('Fixture contact')
   const savedDraft=page.waitForResponse(response=>new URL(response.url()).pathname==='/api/migration/actions'
    &&response.request().method()==='POST'
    &&/finance\/page\.tsx#createCounterparty$/.test(response.request().headers()['x-uptilldawn-action-hint']||''))
   await tap(draft.locator('button'))
   assert.equal((await savedDraft).status(),200)
   assert.equal(new URL(page.url()).pathname,finance)
   assert.equal(draftSaves,1)
   assert.equal(unexpectedWrites,0)
   assert.deepEqual(otherPortals,[])
   console.log('PASS Admin invoice filters/detail/Peppol/billing, bank-to-finance and sandbox contact save',locale,mobile?'mobile':'desktop')
  }catch(error){console.error('Admin-only finance fixture route',locale,mobile?'mobile':'desktop',new URL(page.url()).pathname);throw error}
  finally{releaseLedger();releaseDownload();await context.close()}
 }
 financeEvidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
