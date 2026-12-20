import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {build} from 'esbuild'
import {chromium} from 'playwright'

import {browserEvidencePlan} from '../modern/tooling/chromium-source-evidence.mjs'

let javascript
const server=createServer((req,res)=>{
 if(req.url==='/fixture.js'){res.setHeader('content-type','text/javascript');return res.end(javascript)}
 res.end('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script src="/fixture.js"></script>')
})
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
const origin='http://127.0.0.1:'+server.address().port
const plan=browserEvidencePlan({root:process.cwd(),fixture:'bank-statement-refresh-recovery',bundleUrl:origin+'/fixture.js',
 tracked:['components/administration/bank-statement-workspace.tsx','lib/request-deadline.ts']})
const fixture=await build({...plan.buildOptions,stdin:{sourcefile:'bank-statement-refresh-fixture.tsx',resolveDir:process.cwd(),loader:'tsx',contents:`
 import {createRoot} from 'react-dom/client'
 import BankStatementWorkspace from './components/administration/bank-statement-workspace'
 createRoot(document.querySelector('main')).render(<BankStatementWorkspace locale={new URLSearchParams(location.search).get('locale')}/>)
`},jsx:'automatic',bundle:true,write:false,define:{'process.env.NODE_ENV':'"production"'}})
javascript=fixture.outputFiles.find(file=>!file.path.endsWith('.map')).contents
const evidence=plan.track(fixture.outputFiles)
const labels={
 nl:['Gegevens vernieuwen','Gegevens konden niet worden geladen of opgeslagen.','Banktransacties importeren','CSV gecontroleerd'],
 fr:['Actualiser','Impossible de charger ou d’enregistrer les données.','Importer les transactions','CSV vérifié'],
 en:['Refresh data','Unable to load or save bank data.','Import bank transactions','CSV validated'],
 de:['Aktualisieren','Bankdaten konnten nicht geladen oder gespeichert werden.','Banktransaktionen importieren','CSV geprüft'],
}
const receiptOnly=process.env.UPT_BANK_RECEIPT_ONLY==='1'
const receiptLabels={
 nl:["Opslaan niet bevestigd. Vernieuw de gegevens voor je opnieuw probeert.","Negeer met reden","Transactie als genegeerd gemarkeerd"],
 fr:["Enregistrement non confirmé. Actualisez les données avant de réessayer.","Ignorer avec motif","Transaction ignorée"],
 en:["Saving wasn't confirmed. Refresh the data before trying again.","Ignore with reason","Transaction marked ignored"],
 de:["Speichern nicht bestätigt. Aktualisiere die Daten, bevor du es erneut versuchst.","Mit Begründung ignorieren","Transaktion ignoriert"],
}
const statement={id:'10000000-0000-4000-8000-000000000001',transaction_id:'FIXTURE-1',booked_on:'2026-11-09',direction:'credit',amount_cents:3000,payment_reference:'INV-1',description:'Synthetic row',linked_document_id:null,posted_payment_id:null,ignored_at:null,ignored_reason:null,provider_settled:false}
const source='transaction_id,booked_on,direction,amount,currency,payment_reference,description\nFIXTURE-1,2026-11-09,credit,30.00,EUR,INV-1,Synthetic row\n'
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 for(const [locale,[refresh,failed,importLabel,preview]] of Object.entries(labels))for(const mobile of [false,true]){
  const page=await browser.newPage({locale,viewport:{width:mobile?390:1280,height:840},isMobile:mobile,hasTouch:mobile})
  page.setDefaultTimeout(4000)
  let reads=0,mode='ready',writes=0,imports=0,decisions=0
  const pending=[]
  try{
   await evidence?.start(page)
   await page.clock.install()
   await page.route('**/*',async r=>{
    const u=new URL(r.request().url()),method=r.request().method()
    if(u.origin!==origin)return r.abort()
    if(u.pathname!=='/api/administration/bank-statements')return r.continue()
    if(method!=='GET'){
     writes++
     if(receiptOnly&&method==='POST'){
      imports++
      const result=imports===1?{inserted:-1,skipped:2}:{inserted:0,skipped:1}
      return r.fulfill({json:{result,preview:{creditCents:3000,debitCents:0}}})
     }
     if(receiptOnly&&method==='PATCH'){
      decisions++
      assert.deepEqual(r.request().postDataJSON(),{action:'ignore',statementId:statement.id,reason:'Synthetic review only'})
      return r.fulfill({json:{result:{ignored:decisions===1,statementId:decisions===1?'10000000-0000-4000-8000-000000000002':statement.id}}})
     }
     return r.abort()
    }
    reads++
    if(mode==='stall'){await new Promise(resolve=>pending.push(resolve));return r.abort().catch(()=>{})}
    const row=receiptOnly&&decisions===2?{...statement,ignored_at:'2026-03-16T18:00:00Z',ignored_reason:'Synthetic review only'}:statement
    return r.fulfill({json:{statements:[row],invoices:[],existingPayments:[],canApprove:receiptOnly||reads!==4}})
   })
   await page.goto(origin+'/?locale='+locale)
   const file=page.locator('input[type=file]'),save=page.getByRole('button',{name:importLabel,exact:true})
   const reload=page.getByRole('button',{name:refresh,exact:true})
   const visiblePreview=page.getByRole('status').filter({hasText:preview})
   const ready=button=>button.and(page.locator('button:not([disabled])')).waitFor()
   const activate=button=>mobile?button.tap():button.click()
   await ready(reload)
   await file.setInputFiles({name:'fixture.csv',mimeType:'text/csv',buffer:Buffer.from(source)})
   await ready(save)
   if(receiptOnly){
    const [notConfirmed,ignoreLabel,ignoreSuccess]=receiptLabels[locale]
    const warning=page.getByRole('status').filter({hasText:notConfirmed})
    page.on('dialog',dialog=>dialog.accept())
    await activate(save)
    await warning.waitFor()
    assert.equal(imports,1)
    assert.equal(await save.isDisabled(),true)
    assert.match(await file.inputValue(),/fixture\.csv$/)
    await activate(reload)
    await ready(save)
    assert.equal(imports,1,'refresh only reads the register')
    await activate(save)
    await ready(reload)
    assert.equal(imports,2)
    assert.equal(await file.inputValue(),'','only a confirmed import clears the staged file')
    const reason=page.locator('li input'),ignore=page.getByRole('button',{name:ignoreLabel,exact:true})
    await reason.fill('Synthetic review only')
    await activate(ignore)
    await warning.waitFor()
    assert.equal(decisions,1)
    assert.equal(await ignore.isDisabled(),true)
    assert.equal(await reason.inputValue(),'Synthetic review only')
    assert.equal(await page.getByText(ignoreSuccess,{exact:true}).count(),0)
    await activate(reload)
    await ready(ignore)
    assert.equal(decisions,1,'a refresh does not replay bookkeeping')
    await activate(ignore)
    await page.getByRole('status').filter({hasText:ignoreSuccess}).waitFor()
    assert.equal(decisions,2)
    assert.equal(writes,4)
    assert.equal(page.url(),origin+'/?locale='+locale)
    await evidence?.finish(page,{route:'bank-statement-receipt-fixture',locale,mobile})
    console.log('PASS bank receipt verification and user-directed recovery',locale,mobile?'mobile':'desktop')
    continue
   }
   await activate(reload)
   await ready(reload)
   assert.match(await file.inputValue(),/fixture\.csv$/,'refresh must keep the staged CSV')
   await visiblePreview.waitFor()
   await ready(save)
   const bankReason=page.locator('li input')
   await bankReason.fill('Fixture review reason')
   mode='stall'
   await activate(reload)
   for(let i=0;i<100&&!pending.length;i++)await new Promise(r=>setTimeout(r,20))
   assert.equal(pending.length,1)
   assert.equal(await save.isDisabled(),true)
   assert.equal(await bankReason.isDisabled(),true)
   await page.clock.fastForward(9000)
   await page.getByText(failed,{exact:true}).waitFor()
   assert.match(await file.inputValue(),/fixture\.csv$/)
   await visiblePreview.waitFor()
   assert.equal(await save.isDisabled(),true)
   mode='ready'
   await activate(reload)
   await ready(save)
   assert.match(await file.inputValue(),/fixture\.csv$/)
   assert.equal(reads,4)
   assert.equal(await bankReason.count(),0,'review controls must respect updated permission')
   assert.equal(writes,0)
   await evidence?.finish(page,{route:'bank-statement-fixture',locale,mobile})
   console.log('PASS bank statement refresh retains CSV and handles stalled reads',locale,mobile?'mobile':'desktop')
  }finally{for(const r of pending)r();await page.close()}
 }
 evidence?.write()
}finally{
 await browser.close()
 await new Promise(resolve=>server.close(resolve))
}
