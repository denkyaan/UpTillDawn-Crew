import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')
const origin='http://127.0.0.1:39598',bundleUrl=origin+'/bundle.js'
const plan=browserEvidencePlan({root,fixture:'offline-ocr-prep-retry',
 tracked:['components/crew/offline-ocr-prep-button.tsx','lib/offline-ocr-precache.ts'],bundleUrl})
const {outputFiles}=await build({...plan.buildOptions,absWorkingDir:root,write:false,bundle:true,jsx:'automatic',
 stdin:{resolveDir:root,loader:'tsx',contents:`
 import {createRoot} from 'react-dom/client'
 import {OfflineOcrPrepButton} from './components/crew/offline-ocr-prep-button'
 const root=createRoot(document.querySelector('main'))
 window.fixtureLocale=locale=>root.render(<OfflineOcrPrepButton locale={locale}/>)
 window.fixtureLocale(document.documentElement.lang)
 `},define:{'process.env.NODE_ENV':'"production"'}})
const bundle=outputFiles.find(file=>!file.path.endsWith('.map')),evidence=plan.track(outputFiles)
const words={
 nl:['OCR offline voorbereiden','Offline voorbereiding mislukt.','OCR-bestanden opgeslagen','nld'],
 fr:["Préparer l'OCR hors ligne",'Préparation hors ligne impossible.','Fichiers OCR enregistrés','fra'],
 en:['Prepare OCR for offline use','Offline preparation failed.','OCR files saved','eng'],
 de:['OCR offline vorbereiten','Offline-Vorbereitung fehlgeschlagen.','OCR-Dateien für Offline-Nutzung gespeichert','deu'],
}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 for(const [locale,[open,unavailable,ready,language]] of Object.entries(words))await Promise.all([false,true].map(async mobile=>{
  const page=await browser.newPage({locale,viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
  try{
   page.setDefaultTimeout(7500)
   await page.clock.install()
   const assets=[],unexpected=[]
   const key='/vendor/ocr/manifest.json'
   let stalled=true
   await page.route('**/*',async r=>{
    const url=new URL(r.request().url())
    if(url.href===bundleUrl)return r.fulfill({contentType:'text/javascript',body:Buffer.from(bundle.contents)})
    if(url.href===origin+'/ocr')return r.fulfill({contentType:'text/html',body:'<!doctype html><html lang="'+locale+'"><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script src="/bundle.js"></script></html>'})
    if(url.origin===origin&&url.pathname.startsWith('/vendor/ocr/')){
     assert.equal(r.request().method(),'GET')
     assets.push(url.pathname)
     if(stalled&&url.pathname===key)return
     return r.fulfill({contentType:'application/octet-stream',body:'isolated offline fixture'})
    }
    unexpected.push(url.href);return r.abort()
   })
   await evidence?.start(page)
   await page.goto(origin+'/ocr',{waitUntil:'domcontentloaded'})
   const start=page.getByRole('button',{name:open,exact:true})
   const error=page.getByRole('alert').getByText(unavailable,{exact:false})
   const saved=page.getByRole('status').getByText(ready,{exact:false})
   const tap=target=>mobile?target.tap():target.click()
   await tap(start)
   await page.getByRole('status').getByText('17%',{exact:true}).waitFor()
   assert.equal(assets.length,3)
   await page.clock.fastForward(46000)
   await error.waitFor()
   assert.equal(await start.isEnabled(),true)
   assert.equal(await saved.count(),0)
   stalled=false
   await tap(start)
   await saved.waitFor()
   assert.equal(await error.count(),0)
   assert.equal(await start.isEnabled(),true)
   assert.equal(assets.length,13)
   assert.equal(assets.filter(path=>path===key).length,2)
   assert.ok(assets.includes('/vendor/ocr/lang/'+language+'.traineddata.gz'))
   const next=locale==='en'?'nl':'en'
   await page.evaluate(next=>window.fixtureLocale(next),next)
   await saved.waitFor({state:'detached'})
   assert.equal(await page.getByRole('status').count(),0,'previous locale does not mark new language ready')
   await tap(page.getByRole('button',{name:words[next][0],exact:true}))
   await page.getByRole('status').getByText(words[next][2],{exact:false}).waitFor()
   assert.equal(assets.length,14)
   assert.ok(assets.includes('/vendor/ocr/lang/'+words[next][3]+'.traineddata.gz'))
   assert.deepEqual(unexpected,[])
   await evidence?.finish(page)
   console.log('PASS offline OCR timeout, cache reuse, retry and locale binding',locale,mobile?'mobile':'desktop')
  }finally{await page.close()}
 }))
 evidence?.write()
}finally{await browser.close()}
