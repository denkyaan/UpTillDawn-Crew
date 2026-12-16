/** Loopback only: no account session, provider requests, or database writes. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')
const locales={
 nl:['Verbinding testen','Meld opnieuw aan bij de provider.','Wacht even voordat je opnieuw test.','Verbindingscontrole niet gelukt','Bankrekening toegankelijk'],
 fr:['Tester la connexion','Reconnectez-vous au fournisseur.','Patientez un instant avant de relancer le test.','Connexion non vérifiée','Compte bancaire accessible'],
 en:['Test connection','Sign in to the provider again.','Wait a moment before testing again.','Connection verification failed','Bank account authorized'],
 de:['Verbindung prüfen','Melde dich erneut beim Anbieter an.','Warte kurz, bevor du erneut prüfst.','Verbindung konnte nicht bestätigt werden','Bankkonto autorisiert'],
}
let javascript
const server=createServer((req,res)=>{
 if(req.url==='/fixture.js'){res.writeHead(200,{'Content-Type':'text/javascript; charset=utf-8'});res.end(javascript)}
 else if(req.url?.startsWith('/api/')){res.writeHead(502);res.end()}
 else{res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><div id="root"></div><script src="/fixture.js"></script>')}
})
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok)})
const origin=`http://127.0.0.1:${server.address().port}`
let browser
try{
 const plan=browserEvidencePlan({root,fixture:'provider-probe-recovery',tracked:['components/admin/provider-connection-probe.tsx'],bundleUrl:origin+'/fixture.js'})
 const bundle=await build({...plan.buildOptions,absWorkingDir:root,alias:{'@':root},stdin:{contents:`
 import React from 'react'
 import {createRoot} from 'react-dom/client'
 import {ProviderConnectionProbe} from './components/admin/provider-connection-probe'
 createRoot(document.querySelector('#root')).render(<><section aria-label="SumUp"><ProviderConnectionProbe provider="sumup" initialLocale="nl"/></section><section aria-label="Ponto"><ProviderConnectionProbe provider="banking" initialLocale="nl"/></section></>)
 `,loader:'tsx',resolveDir:root},jsx:'automatic',bundle:true,write:false})
 javascript=bundle.outputFiles.find(file=>!file.path.endsWith('.map')).text
 const evidence=plan.track(bundle.outputFiles)
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [language,[check,reauthorize,wait,unavailable,connected]] of Object.entries(locales)){
  for(const mobile of [false,true]){
   const page=await browser.newPage({locale:language,viewport:mobile?{width:390,height:844}:{width:1320,height:920},isMobile:mobile,hasTouch:mobile})
   const logs=[];page.on('pageerror',err=>logs.push(err.message))
   let checks=0,lastRequest,finish
   const late=new Promise(resolve=>{finish=resolve})
   await page.route('**/api/admin/provider-connection-check',async route=>{
    const req=route.request()
    assert.equal(req.method(),'POST')
    checks++
    assert.deepEqual(req.postDataJSON(),{provider:checks===1?'sumup':'banking'})
    if(checks===1)return route.fulfill({status:409,json:{error:'provider_reauthorization_required'}})
    if(checks===2)return route.fulfill({json:{status:'connected',scope:'credentials_only'}})
    if(checks===3){lastRequest=req;await late;return route.fulfill({json:{status:'connected',scope:'bank_accounts_read_only'}}).catch(()=>{})}
    return route.fulfill({json:{status:'connected',scope:'bank_accounts_read_only'}})
   })
   try{
    await evidence?.start(page)
    await page.clock.install()
    await page.goto(origin+'/')
    const sumup=page.getByRole('region',{name:'SumUp'}).getByRole('button',{name:check,exact:true})
    const button=page.getByRole('region',{name:'Ponto'}).getByRole('button',{name:check,exact:true})
    const status=value=>page.getByRole('status').filter({hasText:value})
    await sumup.click()
    await status(reauthorize).waitFor()
    await sumup.click()
    await status(wait).waitFor()
    assert.equal(checks,1)
    await page.clock.fastForward(12_100)
    await button.click()
    await status(unavailable).waitFor()
    assert.equal(await status(connected).count(),0)
    await page.clock.fastForward(12_100)
    await button.click()
    await expectRequest()
    await page.clock.fastForward(20_100)
    await status(unavailable).waitFor()
    await button.waitFor()
    finish()
    await button.click()
    await status(connected).waitFor()
    assert.equal(checks,4)
    assert.deepEqual(logs,[])
    assert.equal(page.url(),origin+'/')
    await evidence?.finish(page)
    console.log(`PASS provider diagnostic recovery: ${language} ${mobile?'mobile':'desktop'}`)
   }finally{finish();await page.close()}
   async function expectRequest(){
    for(let i=0;i<100&&!lastRequest;i++)await new Promise(resolve=>setTimeout(resolve,10))
    assert.ok(lastRequest,'diagnostic was sent before advancing the timeout')
   }
  }
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(ok=>server.close(ok))}
