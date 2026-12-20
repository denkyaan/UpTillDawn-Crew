import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {eventPayRecordedCoverage,reportProviderTransactions} from '../lib/administration/provider-transaction-report.ts'

import {administrationReportResponse} from '../modern/src/api/native-administration-reports.ts'

const event='aaaabbbb-cccc-dddd-eeee-000000000001'
const row={id:'aaaabbbb-cccc-dddd-eeee-000000000002',provider:'eventpay',
 external_event_id:'RAVE-OLD',event_id:event,enabled:true}
const compiled=await build({stdin:{sourcefile:'mapping-recovery.tsx',resolveDir:process.cwd(),loader:'tsx',contents:`
 import {createRoot} from 'react-dom/client'
 import ProviderTransactionWorkspace from './components/administration/provider-transaction-workspace'
 createRoot(document.querySelector('#root')).render(<ProviderTransactionWorkspace locale={new URLSearchParams(location.search).get('locale')} events={[{id:'${event}',name:'Fixture event'}]}/>)
`},jsx:'automatic',bundle:true,write:false,define:{'process.env.NEXT_PUBLIC_SUPABASE_URL':'location.origin','process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY':JSON.stringify('sb_publishable_loopback_only')}})
const server=createServer((req,res)=>{
 if(req.url==='/fixture.js'){res.setHeader('content-type','text/javascript');return res.end(compiled.outputFiles[0].contents)}
 res.end('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><div id="root"></div><script src="/fixture.js"></script>')
})
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
const origin='http://127.0.0.1:'+server.address().port
const labels={
 nl:['Providerbetalingen en terugbetalingen','Transactie-CSV (max. 1 MB, 500 regels)','Transacties registreren','Afstemming CSV','Overzicht opnieuw laden'],
 en:['Provider payments and refunds','Transaction CSV (max 1 MB, 500 rows)','Record transactions','Reconciliation CSV','Reload report'],
 fr:['Paiements et remboursements fournisseur','CSV transactions (max. 1 Mo, 500 lignes)','Enregistrer les transactions','CSV rapprochement','Recharger le rapport'],
 de:['Anbieterzahlungen und Rückerstattungen','Transaktions-CSV (max. 1 MB, 500 Zeilen)','Transaktionen erfassen','Abgleich CSV','Bericht neu laden'],
}
const refreshLabels={nl:'Koppelingen vernieuwen',en:'Refresh mappings',fr:'Actualiser les associations',de:'Zuordnungen aktualisieren'}
const mappingErrors={
 nl:'Koppelingen konden niet worden geladen. Probeer opnieuw.',
 en:'Could not load mappings. Try again.',
 fr:'Impossible de charger les associations. Réessayez.',
 de:'Zuordnungen konnten nicht geladen werden. Versuche es erneut.',
}
const unknownLabels={
 nl:'Opslag kon niet worden bevestigd.',
 en:'The save could not be confirmed.',
 fr:'L’enregistrement n’a pas pu être confirmé.',
 de:'Die Speicherung konnte nicht bestätigt werden.',
}
const scenarios=process.env.UPT_PROVIDER_ORDER_ONLY==='1'?['page-order']:process.env.UPT_PROVIDER_REFUND_ONLY==='1'?['refund']:process.env.UPT_PROVIDER_MAPPING_SHAPE_ONLY==='1'?['mapping-shape']:process.env.UPT_PROVIDER_MAPPING_RETENTION_ONLY==='1'?['retention']:process.env.UPT_PROVIDER_WRITE_ONLY==='1'?['write']
 :process.env.UPT_PROVIDER_DEADLINE_ONLY==='1'?['read']:['first','read','write','retention','mapping-shape','refund']
const source='transaction_id,external_event_id,category,sale_reference,status,amount,currency,occurred_at\nBAR-1,RAVE-OLD,bar,ORDER-1,paid,8.00,EUR,2026-12-05T12:00:00Z\n'
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [locale,[title,fileLabel,record,download,retry]] of Object.entries(labels)){
  for(const variant of scenarios)for(const mobile of [false,true]){
   const deadlineOnly=variant==='read',writeOnly=variant==='write',retentionOnly=variant==='retention'
   const page=await browser.newPage({viewport:mobile?{width:390,height:844}:{width:1280,height:800},hasTouch:mobile})
   let imports=0,reportReads=0,mappingReads=0,reportUp=deadlineOnly||writeOnly||retentionOnly||variant==='mapping-shape',mappingUp=true
   let mappingStalled=deadlineOnly,reportStalled=false,importResponse='normal',externalId=row.external_event_id
   let ordered=false
   let returnedMappings=variant==='mapping-shape'?[row,null]:null
   try{
    if(deadlineOnly||writeOnly)await page.addInitScript(()=>{
     const fetchResponse=window.fetch.bind(window)
     window.fetch=async(...args)=>{
      const response=await fetchResponse(...args)
      if(response.headers.get('x-fixture-stall')==='fetch')return new Promise(()=>{})
      if(response.headers.get('x-fixture-stall')==='body')response.json=()=>new Promise(()=>{})
      return response
     }
     const startTimer=window.setTimeout.bind(window)
     window.setTimeout=(callback,delay,...args)=>startTimer(callback,delay===8500||delay===20000?550:delay,...args)
    })
    await page.route('**/rest/v1/events?*',async route=>{
     assert.equal(route.request().method(),'GET')
     assert.equal(new URL(route.request().url()).searchParams.get('id'),'in.('+event+')')
     return route.fulfill({json:[{id:event,name:'Fixture event'}]})
    })
    await page.route('**/api/administration/provider-mappings',async route=>{
     assert.equal(route.request().method(),'GET')
     mappingReads++
     if(mappingStalled)return route.fulfill({json:{mappings:[row]},headers:{'x-fixture-stall':'body'}})
     return route.fulfill(mappingUp?{json:{mappings:returnedMappings??[{...row,external_event_id:externalId}],canActivate:true}}:{status:503})
    })
    if(variant==='page-order')await page.route('**/api/administration/provider-transactions**',async route=>{
     assert.equal(route.request().method(),'GET')
     reportReads++
     const rows=Array.from({length:501},(_,i)=>({id:'aaaabbbb-cccc-dddd-eeee-'+String(501-i).padStart(12,'0'),
      event_id:event,provider:'eventpay',transaction_id:'BAR-'+i,category:'bar',sale_reference:'ORDER-'+i,
      status:'paid',amount_cents:800,currency:'EUR',occurred_at:'2026-12-05T12:00:00Z'}))
     if(!ordered)rows[500].occurred_at='2026-12-05T13:00:00.000001+01:00'
     const q={select:()=>q,order:()=>q,range:(a,b)=>Promise.resolve({data:rows.slice(a,b+1),count:rows.length,error:null})}
     const db={rpc:async name=>{assert.equal(name,'upt_can_manage_administration');return {data:true,error:null}},
      from:table=>{assert.equal(table,'admin_provider_transactions');return q}}
     const response=await administrationReportResponse(db,'provider-transactions',route.request().url())
     return route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:await response.text()})
    })
    else await page.route('**/api/administration/provider-transactions',async route=>{
     if(route.request().method()==='POST'){
      imports++
      const req=route.request()
      const submitted=await new Response(req.postDataBuffer(),{headers:{'content-type':req.headers()['content-type']}}).formData()
      assert.equal(submitted.get('mappingId'),row.id)
      assert.equal(await submitted.get('file').text(),source)
      if(importResponse==='body')return route.fulfill({json:{result:{inserted:1,skipped:0}},headers:{'x-fixture-stall':'body'}})
      if(importResponse==='invalid')return route.fulfill({json:{result:{inserted:1,skipped:1}}})
      if(importResponse==='gateway')return route.fulfill({status:503,json:{}})
      return route.fulfill({json:{result:writeOnly?{inserted:0,skipped:1}:{inserted:1,skipped:0}}})
     }
     assert.equal(route.request().method(),'GET')
     reportReads++
     if(variant==='refund'){
      const paid={id:row.id,event_id:event,provider:'eventpay',transaction_id:'BAR-1',category:'bar',sale_reference:'ORDER-1',status:'paid',amount_cents:800,currency:'EUR',occurred_at:'2026-12-05T12:00:00Z'}
      const movements=[{...paid,id:'aaaabbbb-cccc-dddd-eeee-000000000003',event_id:event.toUpperCase(),status:'refunded',amount_cents:300},paid]
      return route.fulfill({json:{transactionCount:2,report:reportProviderTransactions(movements),
       eventPayRecordedCoverage:eventPayRecordedCoverage(movements)}})
     }
     if(reportStalled)return route.fulfill({json:{},headers:{'x-fixture-stall':'fetch'}})
     if(!reportUp)return route.fulfill({status:503,json:{error:'reconciliation_unavailable_or_too_large'}})
     const totals={bar:800,merch:0,tokens:0,tickets:0,topups:0}
     return route.fulfill({json:{transactionCount:1,
      report:{events:[{eventId:event,netCents:totals,paidCents:totals,refundedCents:{...totals,bar:0},acceptedTransactions:1}],totals,acceptedCount:1,exceptions:{conflicts:[],unmatched:[],duplicates:[],pending:[]}},
      eventPayRecordedCoverage:[{eventId:event,count:1,lastTransactionAt:'2026-12-05T12:00:00Z',lastRecordedAt:null}]}})
    })
    await page.goto(origin+'/?locale='+locale)
    const panel=page.getByRole('region',{name:title})
    if(variant==='page-order'){
     const link=panel.getByRole('link',{name:download,exact:true})
     const refresh=panel.getByRole('button',{name:retry,exact:true})
     const file=panel.getByLabel(fileLabel,{exact:true})
     await panel.locator('[data-provider-report-state="failed"]').waitFor()
     assert.equal(await link.count(),0,'contradictory pages cannot produce a download')
     await file.setInputFiles({name:'fixture.csv',mimeType:'text/csv',buffer:Buffer.from(source)})
     ordered=true
     await (mobile?refresh.tap():refresh.click())
     await link.waitFor()
     assert.match(await file.inputValue(),/fixture\.csv$/)
     const {status,csv}=await page.evaluate(async url=>{
      const response=await fetch(url)
      return {status:response.status,csv:await response.text()}
     },await link.getAttribute('href'))
     assert.equal(status,200)
     assert.ok(csv.split("\r\n").some(line=>line.endsWith('";"bar";"400800";"0";"400800";"501";"sale"')),'all 501 confirmed transactions contribute to the exported Bar total')
     assert.deepEqual({mappingReads,reportReads,imports},{mappingReads:1,reportReads:3,imports:0})
     console.log('PASS provider page ordering and export recovery',locale,mobile?'mobile':'desktop')
     continue
    }
    if(variant==='refund'){
     const money=new Intl.NumberFormat(locale,{style:'currency',currency:'EUR'}).format(5)
     const bar=panel.getByText('Bar',{exact:true}).locator('..')
     await bar.getByText(money,{exact:true}).waitFor()
     await panel.getByRole('link',{name:download,exact:true}).waitFor()
     assert.deepEqual({mappingReads,reportReads,imports},{mappingReads:1,reportReads:1,imports:0})
     console.log('PASS provider report deducts the refund in the same event',locale,mobile?'mobile':'desktop')
     continue
    }
    if(variant==='mapping-shape'){
     page.setDefaultTimeout(2500)
     const file=panel.getByLabel(fileLabel,{exact:true})
     const report=panel.getByRole('link',{name:download,exact:true})
     const refresh=panel.getByRole('button',{name:refreshLabels[locale],exact:true})
     const alert=panel.getByRole('alert').filter({hasText:mappingErrors[locale]})
     const click=async locator=>mobile?locator.tap():locator.click()
     for(const invalid of [[row,{...row,id:row.id.toUpperCase()}],[row,{...row,id:'invalid'}]]){
      await alert.waitFor()
      await report.waitFor()
      assert.equal(await file.count(),0,'partial or ambiguous metadata must not enable an import')
      returnedMappings=invalid
      await Promise.all([page.waitForResponse('**/api/administration/provider-mappings'),click(refresh)])
     }
     await alert.waitFor()
     returnedMappings=[row,{...row,id:'aaaabbbb-cccc-dddd-eeee-000000000003',enabled:false}]
     await click(refresh)
     await file.waitFor()
     assert.equal(await panel.locator('select option').count(),1,'only confirmed active mappings are selectable')
     assert.deepEqual({mappingReads,reportReads,imports},{mappingReads:4,reportReads:1,imports:0})
     console.log('PASS provider mapping snapshots reject malformed or ambiguous rows',locale,mobile?'mobile':'desktop')
     continue
    }
    if(deadlineOnly){
     const file=panel.getByLabel(fileLabel,{exact:true})
     const link=panel.getByRole('link',{name:download,exact:true})
     const retryReport=panel.getByRole('button',{name:retry,exact:true})
     const click=async locator=>mobile?locator.tap():locator.click()
     await link.waitFor()
     await panel.getByRole('alert').filter({hasText:mappingErrors[locale]}).waitFor({timeout:2000})
     assert.equal(await file.count(),0,'unconfirmed mappings must not allow a CSV import')
     mappingStalled=false
     await click(panel.getByRole('button',{name:refreshLabels[locale],exact:true}))
     await file.waitFor({timeout:2000})
     assert.equal(reportReads,1,'mapping recovery must not discard an independently confirmed report')
     await link.waitFor()
     await file.setInputFiles({name:'fixture.csv',mimeType:'text/csv',buffer:Buffer.from(source)})
     reportStalled=true
     await click(retryReport)
     await panel.locator('[data-provider-report-state="failed"]').waitFor({timeout:2000})
     assert.equal(await link.count(),0,'unconfirmed report cannot download')
     assert.match(await file.inputValue(),/fixture\.csv$/)
     assert.equal(await panel.getByRole('button',{name:record,exact:true}).isEnabled(),true)
     reportStalled=false
     await click(retryReport)
     await link.waitFor({timeout:2000})
     assert.match(await file.inputValue(),/fixture\.csv$/)
     assert.deepEqual({mappingReads,reportReads,imports},{mappingReads:2,reportReads:3,imports:0})
     console.log('PASS provider read deadlines',locale,mobile?'mobile':'desktop')
     continue
    }
    if(writeOnly){
     const file=panel.getByLabel(fileLabel,{exact:true})
     const recordButton=panel.getByRole('button',{name:record,exact:true})
     const feedback=panel.locator('[data-provider-import-feedback]')
     const unknown=feedback.filter({hasText:unknownLabels[locale]})
     const click=async locator=>mobile?locator.tap():locator.click()
     const malformed=source+'\nBAR-2,RAVE-OLD,bar,ORDER-2,paid,0.00,EUR,2026-12-05T12:00:00Z\n'
     await file.setInputFiles({name:'invalid.csv',mimeType:'text/csv',buffer:Buffer.from(malformed)})
     await panel.getByRole('status').filter({hasText:/\(4\)$/}).waitFor()
     assert.equal(await recordButton.isDisabled(),true)
     assert.equal(imports,0)
     await file.setInputFiles({name:'fixture.csv',mimeType:'text/csv',buffer:Buffer.from(source)})
     for(const [index,response] of ['body','invalid','gateway'].entries()){
      importResponse=response
      if(response==='body')await recordButton.evaluate(button=>{button.click();button.click()})
      else await click(recordButton)
      await unknown.waitFor({timeout:2000})
      assert.match(await file.inputValue(),/fixture\.csv$/)
      assert.equal(imports,index+1,'there is only one upload per deliberate click')
      assert.equal(reportReads,1,'an unconfirmed receipt does not imply a new report')
     }
     await click(panel.getByRole('button',{name:retry,exact:true}))
     await panel.getByRole('link',{name:download,exact:true}).waitFor()
     assert.equal(imports,3,'checking the report never sends another import')
     importResponse='normal'
     await click(recordButton)
     await feedback.filter({hasText:': 0'}).filter({hasText:': 1'}).waitFor()
     assert.equal(imports,4)
     assert.equal(await unknown.count(),0)
     assert.match(await file.inputValue(),/fixture\.csv$/)
     console.log('PASS provider import confirmation recovery',locale,mobile?'mobile':'desktop')
     continue
    }
    if(retentionOnly){
     const file=panel.getByLabel(fileLabel,{exact:true})
     const input=panel.locator('input[type="file"]')
     const refresh=panel.getByRole('button',{name:refreshLabels[locale],exact:true})
     const click=locator=>mobile?locator.tap():locator.click()
     const record=panel.getByRole('button',{name:labels[locale][2],exact:true})
     await file.waitFor()
     await file.setInputFiles({name:'fixture.csv',mimeType:'text/csv',buffer:Buffer.from(source)})
     await record.and(panel.locator('button:not([disabled])')).waitFor()
     await click(refresh)
     await record.and(panel.locator('button:not([disabled])')).waitFor()
     assert.match(await file.inputValue(),/fixture\.csv$/,'confirmed same mapping must retain the selected CSV')
     assert.equal(mappingReads,2)
     mappingUp=false
     await click(refresh)
     await panel.getByRole('alert').filter({hasText:mappingErrors[locale]}).waitFor()
     assert.equal(await input.isVisible(),false)
     assert.equal(await input.isDisabled(),true)
     assert.equal(await record.count(),0,'unverified mapping cannot expose the import action')
     assert.match(await input.inputValue(),/fixture\.csv$/,'temporarily unavailable mapping must not lose the local file')
     mappingUp=true
     await click(refresh)
     await record.and(panel.locator('button:not([disabled])')).waitFor()
     assert.match(await file.inputValue(),/fixture\.csv$/)
     returnedMappings=[row,{...row,enabled:null}]
     await click(refresh)
     await panel.getByRole('alert').filter({hasText:mappingErrors[locale]}).waitFor()
     assert.equal(await record.count(),0)
     assert.match(await input.inputValue(),/fixture\.csv$/,'malformed refresh must also retain the local file without permitting a write')
     returnedMappings=null
     await click(refresh)
     await record.and(panel.locator('button:not([disabled])')).waitFor()
     assert.match(await file.inputValue(),/fixture\.csv$/)
     externalId='RAVE-CHANGED'
     await click(refresh)
     await panel.getByRole('combobox').locator('option').filter({hasText:externalId}).waitFor({state:'attached'})
     assert.equal(await record.isDisabled(),true,'a changed mapping cannot reuse the old staged CSV')
     assert.equal(await file.inputValue(),'','the old file input must also be cleared')
     assert.equal(reportReads,1)
     assert.equal(imports,0)
     console.log('PASS staged CSV survives unchanged or temporarily unavailable mappings and never imports to a changed mapping',locale,mobile?'mobile':'desktop')
     continue
    }
    await panel.getByRole('alert').waitFor()
    const file=panel.getByLabel(fileLabel,{exact:true})
    await file.waitFor({timeout:1500})
    const link=panel.getByRole('link',{name:download,exact:true})
    const retryReport=panel.getByRole('button',{name:retry,exact:true})
    assert.equal(await link.count(),0,'unconfirmed report cannot download')
    assert.equal(await panel.locator('aside time').count(),0,'missing EventPay report cannot imply freshness')
    await file.setInputFiles({name:'fixture.csv',mimeType:'text/csv',buffer:Buffer.from(source)})
    const click=async locator=>mobile?locator.tap():locator.click()
    reportUp=true
    await click(retryReport)
    await link.waitFor()
    assert.equal(mappingReads,1,'report retry does not reread mapping or reset the staged file')
    assert.match(await file.inputValue(),/fixture\.csv$/)
    assert.equal(imports,0,'retry must not import')
    reportUp=false
    await click(retryReport)
    await panel.getByRole('alert').waitFor()
    assert.equal(await link.count(),0)
    await Promise.all([
     page.waitForResponse(response=>response.url().endsWith('/api/administration/provider-transactions')&&response.request().method()==='GET'),
     click(panel.getByRole('button',{name:record,exact:true})),
    ])
    await panel.locator('[data-provider-import-feedback]').filter({hasText:': 1'}).waitFor()
    assert.equal(imports,1)
    assert.equal(mappingReads,1)
    assert.equal(reportReads,4,'only the report refreshes after recording')
    mappingUp=false;reportUp=true
    await page.reload()
    await link.waitFor()
    assert.equal(await file.count(),0,'failed mapping must never allow import')
    assert.equal(imports,1)
   }finally{await page.close()}
  }
 }
 console.log('Provider transaction report and CSV import tested independently in four languages on desktop and mobile.')
}finally{
 await browser?.close()
 await new Promise(resolve=>server.close(resolve))
}
