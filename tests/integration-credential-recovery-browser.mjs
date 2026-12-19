import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {resolve} from 'node:path'
import {browserEvidencePlan} from '../modern/tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'..')
const port=39608,origin='http://127.0.0.1:'+port
const plan=browserEvidencePlan({root,fixture:'original-integration-credential-recovery',
 tracked:['components/admin/integration-credential-manager.tsx'],bundleUrl:origin+'/fixture.js'})

const {outputFiles}=await build({outfile:'fixture.js',...plan.buildOptions,stdin:{sourcefile:'credential-fixture.tsx',resolveDir:root,loader:'tsx',contents:`
 import {createRoot} from 'react-dom/client'
 import {IntegrationCredentialManager} from './components/admin/integration-credential-manager'
 const locale=new URL(location.href).searchParams.get('lang')
 createRoot(document.querySelector('main')).render(<IntegrationCredentialManager initialLocale={locale} provider="banking"/>)
`},jsx:'automatic',bundle:true,write:false})
const fixture=outputFiles.find(file=>file.path.endsWith('.js'))
const evidence=plan.track(outputFiles)
const server=createServer((req,res)=>{
 if(req.url==='/fixture.js'){
  res.setHeader('content-type','text/javascript; charset=utf-8')
  return res.end(fixture.contents)
 }
 if(req.url.startsWith('/banking?')){
  res.setHeader('content-type','text/html; charset=utf-8')
  return res.end('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script src="/fixture.js"></script>')
 }
 res.writeHead(404).end()
})
await new Promise(resolve=>server.listen(port,'127.0.0.1',resolve))
const labels={
 nl:['Opslaan of vervangen','Opnieuw laden','De wijziging kon niet worden bevestigd.','Instellingen veilig opgeslagen.','Client ID','Client Secret','Verbinding niet bevestigd.'],
 fr:['Enregistrer ou remplacer','Actualiser','Modification non confirmée.','Configuration enregistrée.','Identifiant client','Secret client','Connexion non confirmée.'],
 en:['Save or replace','Reload','The change could not be confirmed.','Credentials saved securely.','Client ID','Client Secret','Connection not confirmed.'],
 de:['Speichern oder ersetzen','Neu laden','Die Änderung konnte nicht bestätigt werden.','Zugangsdaten sicher gespeichert.','Client ID','Client Secret','Verbindung nicht bestätigt.']
}
const state={integrations:[],audit:[],secureStoreAvailable:true,weeztixOauthReady:false,weeztixOauthCallbackUrl:null}
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [locale,[saveText,reloadText,unknown,saved,client,secret,unconfirmed]] of Object.entries(labels)){
  for(const mobile of [true,false]){
   const page=await browser.newPage({viewport:mobile?{width:390,height:844}:{width:1280,height:800},
    isMobile:mobile,hasTouch:mobile,locale:locale==='en'?'en-US':locale})
   await page.routeWebSocket('**/*',ws=>ws.close())
   await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort())
   await evidence?.start(page)
   const writes=[]
   let readCount=0,brokenRead=true,receipt=false
   await page.addInitScript(()=>{
    window.changes=[]
    window.addEventListener('uptilldawn-integration-credentials-changed',e=>window.changes.push(e.detail))
   })
   await page.route('**/api/administration/integrations',async route=>{
    if(route.request().method()==='GET'){
     ++readCount
     return brokenRead?route.fulfill({status:503,json:{error:'fixture'}}):route.fulfill({json:state})
    }
    writes.push(route.request().postDataJSON())
    return route.fulfill({json:receipt?{ok:true,configured:true}:{ok:true}})
   })
   const url=origin+'/banking?lang='+locale
   await page.goto(url)
   const save=page.getByRole('button',{name:saveText,exact:true})
   const reload=page.getByRole('button',{name:reloadText,exact:true})
   const draft=page.getByLabel(client,{exact:true})
   await reload.waitFor()
   assert.equal(await save.isDisabled(),true)
   await page.getByText(unconfirmed,{exact:true}).first().waitFor()
   brokenRead=false
   await reload.click()
   await draft.fill('synthetic-client')
   await page.getByLabel(secret,{exact:true}).fill('synthetic-secret')
   await save.click()
   await page.getByRole('alert').getByText(unknown,{exact:false}).waitFor()
   assert.equal(await draft.inputValue(),'synthetic-client')
   assert.equal(await save.isDisabled(),true)
   assert.equal(writes.length,1)
   assert.deepEqual(await page.evaluate(()=>window.changes),[])
   await reload.click()
   await reload.waitFor({state:'detached'})
   assert.equal(writes.length,1,'status reload must never replay a save')
   brokenRead=true
   receipt=true
   await save.click()
   await page.getByRole('status').getByText(saved,{exact:false}).waitFor()
   await reload.waitFor()
   assert.equal(await draft.inputValue(),'')
   assert.deepEqual(await page.evaluate(()=>window.changes),[{provider:'banking',action:'saved'}])
   assert.equal(writes.length,2)
   assert.equal(readCount,4)
   assert.equal(page.url(),url)
   await evidence?.finish(page)
   await page.close()
   console.log(locale,mobile?'mobile':'desktop','passed')
  }
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve))}
