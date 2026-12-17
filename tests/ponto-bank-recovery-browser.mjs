import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {build} from 'esbuild'
import {chromium} from 'playwright'

const {outputFiles:[fixture]}=await build({stdin:{sourcefile:'ponto-fixture.tsx',resolveDir:process.cwd(),loader:'tsx',contents:`
 import {createRoot} from 'react-dom/client'
 import PontoBankImport from './components/administration/ponto-bank-import'
 const locale=new URL(location.href).searchParams.get('lang')
 createRoot(document.querySelector('main')).render(<PontoBankImport initialLocale={locale}/>)
`},jsx:'automatic',bundle:true,write:false,outfile:'fixture.js'})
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
const account='11111111-1111-4111-8111-111111111111'
const cursor='22222222-2222-4222-8222-222222222222'
const label={
 nl:['Banktransacties ophalen','Rekeningen vernieuwen','De import kon niet worden bevestigd.','Nieuw toegevoegd'],
 fr:['Importer les opérations','Actualiser les comptes','Importation non confirmée.','Nouvelles écritures'],
 en:['Fetch bank transactions','Refresh accounts','Import could not be confirmed.','Newly added'],
 de:['Bankbuchungen abrufen','Konten aktualisieren','Der Import konnte nicht bestätigt werden.','Neu hinzugefügt']
}
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [locale,[importText,refreshText,warning,added]] of Object.entries(label)){
  for(const mobile of [true,false]){
   const page=await browser.newPage({viewport:mobile?{width:390,height:844}:{width:1280,height:800},
    isMobile:mobile,hasTouch:mobile,locale:locale==='en'?'en-US':locale})
   const requests=[]
   let mode=mobile?'transport':'invalid'
   let refreshes=0
   await page.route('**/api/administration/integrations/ponto',async route=>{
    if(route.request().method()==='GET'){
     ++refreshes
     return route.fulfill({json:{accounts:[{id:account}]}})
    }
    requests.push(route.request().postDataJSON())
    if(mode==='transport')return route.abort('failed')
    if(mode==='invalid')return route.fulfill({json:{inserted:-1,skipped:2,nextCursor:cursor}})
    if(mode==='first'||mode==='repeat')return route.fulfill({json:{inserted:1,skipped:0,nextCursor:cursor}})
    return route.fulfill({json:{inserted:1,skipped:0,nextCursor:null}})
   })
   const url='http://127.0.0.1:'+server.address().port+'/banking?lang='+locale
   await page.goto(url)
   const action=page.getByRole('button',{name:importText,exact:true})
   await action.click()
   await page.getByRole('alert').getByText(warning,{exact:false}).waitFor()
   assert.equal(await action.isDisabled(),true)
   assert.equal(await page.getByRole('combobox').isDisabled(),true)
   assert.deepEqual(requests,[{accountId:account,after:null}])
   assert.equal(await page.getByRole('status').getByText(added+':',{exact:false}).count(),0)
   await page.getByRole('button',{name:refreshText,exact:true}).click()
   await page.waitForFunction(()=>document.querySelector('button')?.disabled===false)
   assert.equal(refreshes,2)
   assert.equal(requests.length,1,'refresh must never replay the import')
   mode='confirmed'
   await action.click()
   await page.getByRole('status').getByText(added+': 1',{exact:false}).waitFor()
   assert.deepEqual(requests,[{accountId:account,after:null},{accountId:account,after:null}])
   assert.equal(await action.isDisabled(),true)
   assert.equal(page.url(),url)
   await page.getByRole('button',{name:refreshText,exact:true}).click()
   mode='first'
   await action.click()
   await page.getByRole('status').getByText(added+': 1',{exact:false}).waitFor()
   mode='repeat'
   const next=page.locator('section button').first()
   await next.click()
   await page.getByRole('alert').getByText(warning,{exact:false}).waitFor()
   assert.equal(await next.isDisabled(),true)
   assert.deepEqual(requests.slice(-2),[{accountId:account,after:null},{accountId:account,after:cursor}])
   assert.equal(page.url(),url)
   await page.close()
   console.log(locale,mobile?'mobile':'desktop','passed')
  }
 }
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve))}
