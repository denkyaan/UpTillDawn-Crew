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
const statement={id:'fixture-statement',transaction_id:'FIXTURE-1',booked_on:'2026-11-09',direction:'credit',amount_cents:3000,payment_reference:'INV-1',description:'Synthetic row',linked_document_id:null,posted_payment_id:null,ignored_at:null,ignored_reason:null,provider_settled:false}
const source='transaction_id,booked_on,direction,amount,currency,payment_reference,description\nFIXTURE-1,2026-11-09,credit,30.00,EUR,INV-1,Synthetic row\n'
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 for(const [locale,[refresh,failed,importLabel,preview]] of Object.entries(labels))for(const mobile of [false,true]){
  const page=await browser.newPage({locale,viewport:{width:mobile?390:1280,height:840},isMobile:mobile,hasTouch:mobile})
  page.setDefaultTimeout(4000)
  let reads=0,mode='ready',writes=0
  const pending=[]
  try{
   await evidence?.start(page)
   await page.clock.install()
   await page.route('**/*',async r=>{
    const u=new URL(r.request().url()),method=r.request().method()
    if(u.origin!==origin)return r.abort()
    if(u.pathname!=='/api/administration/bank-statements')return r.continue()
    if(method!=='GET'){writes++;return r.abort()}
    reads++
    if(mode==='stall'){await new Promise(resolve=>pending.push(resolve));return r.abort().catch(()=>{})}
    return r.fulfill({json:{statements:[statement],invoices:[],existingPayments:[],canApprove:reads!==4}})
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
