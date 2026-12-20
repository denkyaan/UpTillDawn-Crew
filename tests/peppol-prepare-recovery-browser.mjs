import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {peppolCopy,peppolFieldLabels,localeIndex} from '../lib/administration/peppol-copy.ts'
import {preparePeppol} from '../lib/administration/peppol.ts'
import {peppolInput} from './fixtures/peppol-input.mjs'

const id='11111111-1111-4111-8111-111111111111'
const {outputFiles:[fixture]}=await build({stdin:{sourcefile:'peppol-fixture.tsx',resolveDir:process.cwd(),loader:'tsx',contents:`
 import {createRoot} from 'react-dom/client'
 import PeppolPreparation from './components/administration/peppol-preparation'
 const locale=new URL(location.href).searchParams.get('lang')
 createRoot(document.querySelector('main')).render(<PeppolPreparation documentId="${id}" locale={locale}/>)
`},jsx:'automatic',bundle:true,write:false,outfile:'fixture.js',plugins:[{name:'fixture-link',setup(build){
 build.onResolve({filter:/^next\/link$/},()=>({path:'link',namespace:'fixture'}))
 build.onLoad({filter:/.*/,namespace:'fixture'},()=>({loader:'jsx',resolveDir:process.cwd(),contents:'export default props=><a {...props}/> '}))
}}]})
const server=createServer((req,res)=>{
 if(req.url==='/fixture.js'){
  res.setHeader('content-type','text/javascript')
  return res.end(fixture.contents)
 }
 if(req.url.startsWith('/banking?')){
  res.setHeader('content-type','text/html')
  return res.end('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script src="/fixture.js"></script>')
 }
 res.writeHead(404).end()
})
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [locale,copy] of Object.entries(peppolCopy)){
  for(const mobile of [true,false]){
   const page=await browser.newPage({viewport:mobile?{width:390,height:844}:{width:1280,height:800},
    isMobile:mobile,hasTouch:mobile,locale:locale==='en'?'en-US':locale})
   page.on('pageerror',error=>console.error(error.message))
   page.setDefaultTimeout(7500)
   const checks=[]
   let mode='unknown'
   const shipment=peppolInput()
   shipment.document.delivery_date='2026-10-30'
   await page.route('**/api/administration/peppol/prepare*',async route=>{
    const req=route.request()
    if(req.method()==='GET'){
     assert.equal(new URL(req.url()).searchParams.get('documentId'),id)
     checks.push('check')
     if(mode==='unknown')return route.fulfill({status:503,json:{error:'not available'}})
     if(mode==='delivery'){
      const {issues,xml}=preparePeppol(shipment)
      return route.fulfill({json:{document:{id},ready:Boolean(xml),issues}})
     }
     return route.fulfill({json:{document:{id},ready:true,issues:[]}})
    }
    assert.equal(req.method(),'POST')
    assert.deepEqual(req.postDataJSON(),{documentId:id})
    checks.push('prepare locally')
    if(mode==='wrong')return route.fulfill({status:200,json:{unexpected:true}})
    return route.fulfill({contentType:'application/xml',body:'<Invoice>Fixture only</Invoice>'})
   })
   const url='http://127.0.0.1:'+server.address().port+'/banking?lang='+locale
   await page.goto(url)
   const check=page.getByRole('button',{name:copy.check,exact:true})
   const download=page.getByRole('button',{name:copy.download,exact:true})
   const alert=page.getByRole('alert')
   await check.click()
   await alert.getByText(copy.error,{exact:true}).waitFor()
   assert.equal(await download.count(),0)
   mode='delivery'
   await check.click()
   const missing=page.getByRole('status').getByRole('listitem')
   const country=peppolFieldLabels.delivery_country[localeIndex[locale]]
   await missing.getByText(`${copy.document}: ${country} — ${copy.required}`,{exact:true}).waitFor()
   assert.equal(await missing.count(),1)
   assert.equal(await download.count(),0)
   shipment.document.delivery_country='BE'
   await check.click()
   await page.getByRole('status').getByText(copy.ready,{exact:true}).waitFor()
   mode='wrong'
   await check.click()
   await download.click()
   await alert.getByText(copy.error,{exact:true}).waitFor()
   assert.equal(await download.count(),0)
   mode='ready'
   await check.click()
   const file=page.waitForEvent('download')
   await download.click()
   assert.equal((await file).suggestedFilename(),'peppol-'+id+'.xml')
   assert.equal(page.url(),url)
   assert.deepEqual(checks,['check','check','check','check','prepare locally','check','prepare locally'])
   await page.close()
   console.log(locale,mobile?'mobile':'desktop','passed')
  }
 }
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve))}
