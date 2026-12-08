import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {build} from 'esbuild'
import {chromium} from 'playwright'

const event='aaaabbbb-cccc-dddd-eeee-000000000001'
const row={id:'aaaabbbb-cccc-dddd-eeee-000000000002',provider:'eventpay',
 external_event_id:'RAVE-OLD',event_id:event,enabled:true}
const compiled=await build({stdin:{sourcefile:'mapping-recovery.tsx',resolveDir:process.cwd(),loader:'tsx',contents:`
 import {createRoot} from 'react-dom/client'
 import ProviderTransactionWorkspace from './components/administration/provider-transaction-workspace'
 createRoot(document.querySelector('#root')).render(<ProviderTransactionWorkspace locale={new URLSearchParams(location.search).get('locale')} events={[{id:'${event}',name:'Fixture event'}]}/>)
`},jsx:'automatic',bundle:true,write:false})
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
const source='transaction_id,external_event_id,category,sale_reference,status,amount,currency,occurred_at\nBAR-1,RAVE-OLD,bar,ORDER-1,paid,8.00,EUR,2026-12-05T12:00:00Z\n'
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [locale,[title,fileLabel,record,download,retry]] of Object.entries(labels)){
  for(const mobile of [false,true]){
   const page=await browser.newPage({viewport:mobile?{width:390,height:844}:{width:1280,height:800},hasTouch:mobile})
   let imports=0,reportReads=0,mappingReads=0,reportUp=false,mappingUp=true
   try{
    await page.route('**/api/administration/provider-mappings',async route=>{
     assert.equal(route.request().method(),'GET')
     mappingReads++
     return route.fulfill(mappingUp?{json:{mappings:[row],canActivate:true}}:{status:503})
    })
    await page.route('**/api/administration/provider-transactions',async route=>{
     if(route.request().method()==='POST'){
      imports++
      const req=route.request()
      const submitted=await new Response(req.postDataBuffer(),{headers:{'content-type':req.headers()['content-type']}}).formData()
      assert.equal(submitted.get('mappingId'),row.id)
      assert.equal(await submitted.get('file').text(),source)
      return route.fulfill({json:{result:{inserted:1,skipped:0}}})
     }
     assert.equal(route.request().method(),'GET')
     reportReads++
     if(!reportUp)return route.fulfill({status:503,json:{error:'reconciliation_unavailable_or_too_large'}})
     return route.fulfill({json:{transactionCount:1,
      report:{events:[],totals:{bar:800,merch:0,tokens:0,tickets:0,topups:0},exceptions:{conflicts:[],unmatched:[],duplicates:[],pending:[]}},
      eventPayRecordedCoverage:[{eventId:event,count:1,lastTransactionAt:'2026-12-05T12:00:00Z',lastRecordedAt:null}]}})
    })
    await page.goto(origin+'/?locale='+locale)
    const panel=page.getByRole('region',{name:title})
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
