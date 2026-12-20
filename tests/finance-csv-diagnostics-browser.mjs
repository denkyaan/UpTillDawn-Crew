import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {build} from 'esbuild'
import {chromium} from 'playwright'

const fixture=await build({stdin:{sourcefile:'csv-diagnostics.tsx',resolveDir:process.cwd(),loader:'tsx',contents:`
 import {createRoot} from 'react-dom/client'
 import Bank from './components/administration/bank-statement-workspace'
 import Invoice from './components/administration/invoice-line-csv-import'
 const locale=new URLSearchParams(location.search).get('locale')
 createRoot(document.querySelector('main')).render(<><div data-kind="bank"><Bank locale={locale}/></div>
 <div data-kind="invoice"><Invoice locale={locale} drafts={[{id:'10000000-0000-4000-8000-000000000001',label:'Fixture draft'}]}/></div></>)
`},jsx:'automatic',bundle:true,write:false,define:{'process.env.NODE_ENV':'"production"'},
 plugins:[{name:'fixture-navigation',setup(b){
  b.onResolve({filter:/^next\/navigation$/},()=>({path:'router',namespace:'fixture'}))
  b.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:'export const useRouter=()=>({refresh(){}})'}))
 }}]})
const server=createServer((req,res)=>{
 if(req.url==='/fixture.js'){res.setHeader('content-type','text/javascript');return res.end(fixture.outputFiles[0].contents)}
 res.end('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script src="/fixture.js"></script>')
})
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
const origin='http://127.0.0.1:'+server.address().port
const labels={
 nl:['Banktransacties importeren','Regels toevoegen aan concept'],
 en:['Import bank transactions','Add lines to draft'],
 fr:['Importer les transactions','Ajouter les lignes au brouillon'],
 de:['Banktransaktionen importieren','Positionen ergänzen'],
}
const inputs={
 bank:['transaction_id,booked_on,direction,amount,currency,payment_reference,description','BANK-1,2026-12-20,credit,60.00,EUR,Reference,Fixture bank transfer'],
 invoice:['description,quantity,unit_price,vat_rate','Fixture service,1,60.00,21'],
}
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 const tests=Object.entries(labels).flatMap(([locale,names])=>[false,true].map(mobile=>({locale,names,mobile})))
 await Promise.all(tests.map(async({locale,names,mobile})=>{
  const page=await browser.newPage({locale,viewport:{width:mobile?390:1280,height:840},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'})
  try{
   let writes=0, bankReads=0
   await page.route('**/*',async r=>{
    const url=new URL(r.request().url()),method=r.request().method()
    if(url.origin!==origin)return r.abort()
    if(method!=='GET'){writes++;return r.abort()}
    if(url.pathname==='/api/administration/bank-statements'){bankReads++;return r.fulfill({json:{statements:[],invoices:[],existingPayments:[],canApprove:true}})}
    return r.continue()
   })
   await page.goto(origin+'/?locale='+locale)
   await page.locator('[data-kind=invoice] select').selectOption({label:'Fixture draft'})
   for(const [index,[kind,[header,valid]]] of Object.entries(inputs).entries()){
    const current=page.locator('[data-kind='+kind+']')
    const file=current.locator('input[type=file]')
    const save=current.getByRole('button',{name:names[index],exact:true})
    const put=content=>file.setInputFiles({name:'fixture.csv',mimeType:'text/csv',buffer:Buffer.from(content)})
    await put('')
    assert.equal(await file.inputValue(),'',kind+' discards the empty selection so the corrected filename can be chosen again')
    assert.equal(await save.isDisabled(),true)
    await put([header,valid,'','"first','second"x,1,60.00,21'].join('\r\n'))
    await current.getByText(/\(5\)$/).waitFor()
    assert.equal(await save.isDisabled(),true)
    await put(['"'+header+'"',valid].join('\n'))
    await current.getByText(/\(1\)$/).waitFor()
    assert.equal(await save.isDisabled(),true)
    await put([header,valid].join('\n'))
    await save.and(page.locator('button:not([disabled])')).waitFor()
    assert.equal(await current.getByText(/\((5|1)\)$/).count(),0)
   }
   assert.equal(bankReads,1)
   assert.equal(writes,0)
   console.log('PASS bank and invoice CSV diagnostics and corrected local preview',locale,mobile?'mobile':'desktop')
  }finally{await page.close()}
 }))
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve))}
