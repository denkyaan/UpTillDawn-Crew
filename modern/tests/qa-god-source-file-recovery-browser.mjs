import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')
const origin='http://127.0.0.1:39599',bundleUrl=origin+'/bundle.js'
const file='components/fixture.tsx',base='a'.repeat(40)
const plan=browserEvidencePlan({root,fixture:'god-source-file-recovery',tracked:['components/god-mode/god-studio.tsx','lib/request-deadline.ts'],bundleUrl})
const {outputFiles}=await build({...plan.buildOptions,absWorkingDir:root,write:false,bundle:true,jsx:'automatic',
 stdin:{resolveDir:root,loader:'tsx',contents:`
 import {createRoot} from 'react-dom/client'
 import {GodStudio} from './components/god-mode/god-studio'
 createRoot(document.querySelector('main')).render(<GodStudio/>)
 `},define:{'process.env.NODE_ENV':'"production"','process.env.NEXT_PUBLIC_SUPABASE_URL':'"https://npbjrtiolqperdgljnhi.supabase.co"'}})
const bundle=outputFiles.find(entry=>!entry.path.endsWith('.map')),evidence=plan.track(outputFiles)
const words={
 nl:['Programmering','Bestand ophalen…','Het bestand kon niet worden geladen.','Bestand opnieuw ophalen'],
 en:['Programming','Loading file…','The file could not be loaded.','Retry loading file'],
 fr:['Programmation','Chargement du fichier…','Le fichier n’a pas pu être chargé.','Recharger le fichier'],
 de:['Programmierung','Datei wird geladen…','Die Datei konnte nicht geladen werden.','Datei erneut laden'],
}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox','--disable-background-networking']})
try{
 for(const [locale,[programming,loading,failed,retry]] of Object.entries(words))for(const mobile of [false,true]){
  const page=await browser.newPage({locale,viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
  try{
   page.setDefaultTimeout(7500)
   let requested=0,writes=0,unexpected=0
   await page.addInitScript(()=>{
    const timer=window.setTimeout.bind(window)
    window.setTimeout=(fn,ms,...args)=>timer(fn,ms===12000?1800:ms,...args)
   })
   await page.route('**/*',r=>{
    const url=new URL(r.request().url()),action=url.searchParams.get('action')
    if(url.origin!==origin){unexpected++;return r.abort()}
    if(r.request().method()!=='GET'){writes++;return r.abort()}
    if(url.href===bundleUrl)return r.fulfill({contentType:'text/javascript',body:Buffer.from(bundle.contents)})
    if(url.pathname==='/god-mode')return r.fulfill({contentType:'text/html',body:`<!doctype html><html lang="${locale}"><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script>window.process={env:{NODE_ENV:"production"}}</script><script src="/bundle.js"></script></html>`})
    if(url.pathname==='/api/god/sql')return r.fulfill({json:{environment:'main',connected:true}})
    if(url.pathname==='/api/god/error-reports')return r.fulfill({json:{reports:[]}})
    if(url.pathname!=='/api/god/source'){
     if(url.pathname.startsWith('/api/god/'))return r.fulfill({json:{}})
     unexpected++;return r.abort()
    }
    if(action==='connection-status')return r.fulfill({json:{credentialStored:true,managedReadStatus:'configured'}})
    if(action==='file'){
     assert.equal(url.searchParams.get('path'),file)
     assert.equal(url.searchParams.get('ref'),base)
     requested++
     if(requested===1)return
     if(requested===2)return r.fulfill({json:{content:null}})
     return r.fulfill({json:{content:'export const fixtureValue = 7;'}})
    }
    return r.fulfill({json:{head:base,files:[{path:file}],connected:true,managedReadConnected:true}})
   })
   await evidence?.start(page)
   await page.goto(origin+'/god-mode',{waitUntil:'domcontentloaded'})
   await page.getByRole('button',{name:'App Studio',exact:true}).click()
   if(mobile)await page.getByRole('combobox',{name:'App Studio',exact:true}).selectOption('source')
   else await page.getByRole('button',{name:programming,exact:true}).click()
   await page.getByRole('button',{name:file,exact:true}).click()
   await page.getByText(loading,{exact:true}).waitFor()
   const remove=page.getByRole('button',{name:'Bestand verwijderen',exact:true})
   const again=page.getByRole('button',{name:retry,exact:true})
   await page.getByLabel('Codeopdracht aan AI').fill('Review the fixture file.')
   const propose=page.getByRole('button',{name:'Codevoorstel maken',exact:true})
   assert.equal(await propose.isDisabled(),true)
   assert.equal(await remove.isDisabled(),true)
   assert.equal(await again.isDisabled(),true)
   await page.getByText(failed,{exact:true}).waitFor()
   assert.equal(await remove.isDisabled(),true)
   await again.click()
   await page.getByText(failed,{exact:true}).waitFor()
   assert.equal(await remove.isDisabled(),true)
   await again.click()
   await again.waitFor({state:'hidden'})
   await page.locator(".cm-content").getByText("fixtureValue",{exact:true}).waitFor()
   assert.equal(await remove.isEnabled(),true)
   assert.equal(await propose.isEnabled(),true)
   assert.equal(requested,3)
   assert.equal(writes,0)
   assert.equal(unexpected,0)
   await evidence?.finish(page)
   console.log('PASS source file stalled read, invalid response and manual recovery',locale,mobile?'mobile':'desktop')
  }finally{await page.close()}
 }
 evidence?.write()
}finally{await browser.close()}
