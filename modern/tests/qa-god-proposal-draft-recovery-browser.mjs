import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')
const origin='http://127.0.0.1:39599',bundleUrl=origin+'/bundle.js'
const file='components/fixture.tsx',importFile='components/import-fixture.tsx',base='a'.repeat(40)
const plan=browserEvidencePlan({root,fixture:'god-proposal-draft-recovery',tracked:['components/god-mode/god-studio.tsx','lib/request-deadline.ts'],bundleUrl})
const {outputFiles}=await build({...plan.buildOptions,absWorkingDir:root,write:false,bundle:true,jsx:'automatic',
 stdin:{resolveDir:root,loader:'tsx',contents:`
 import {createRoot} from 'react-dom/client'
 import {GodStudio} from './components/god-mode/god-studio'
 createRoot(document.querySelector('main')).render(<GodStudio/>)
 `},define:{'process.env.NODE_ENV':'"production"','process.env.NEXT_PUBLIC_SUPABASE_URL':'"https://npbjrtiolqperdgljnhi.supabase.co"'}})
const bundle=outputFiles.find(entry=>!entry.path.endsWith('.map')),evidence=plan.track(outputFiles)
const words={
 nl:['Programmering','Opslaan is niet bevestigd. Je concept is behouden.','Controleer open voorstellen','Ik heb de voorstellen nagekeken'],
 fr:['Programmation','Enregistrement non confirmé. Votre brouillon a été conservé.','Vérifier les propositions ouvertes','J’ai vérifié les propositions'],
 en:['Programming','Save was not confirmed. Your draft was kept.','Check open proposals','I checked the proposals'],
 de:['Programmierung','Speichern nicht bestätigt. Dein Entwurf wurde behalten.','Offene Vorschläge prüfen','Ich habe die Vorschläge geprüft'],
}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox','--disable-background-networking']})
try{
 for(const [locale,[programming,unconfirmed,review,resume]] of Object.entries(words))for(const mobile of [false,true]){
  const page=await browser.newPage({locale,viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
  try{
   page.setDefaultTimeout(7500)
   let historyReads=0,writes=0,unexpected=0
   await page.addInitScript(()=>{
    const timer=window.setTimeout.bind(window)
    window.setTimeout=(fn,ms,...args)=>timer(fn,ms===12000?1800:ms,...args)
   })
   await page.route('**/*',r=>{
    const url=new URL(r.request().url()),action=url.searchParams.get('action')
    if(url.origin!==origin){unexpected++;return r.abort()}
    if(r.request().method()!=='GET'){
     assert.equal(url.pathname,'/api/god/source')
     const payload=r.request().postDataJSON()
     assert.equal(payload.action,'save')
     assert.equal(payload.base,base)
     assert.equal(payload.title,'Fixture draft')
     assert.deepEqual(payload.changes,[{path:'components/local-draft.tsx',content:''}])
     writes++
     if(writes===1)return r.fulfill({json:{ok:true}})
     return r.fulfill({json:{ok:true,proposal:{number:55,url:'https://github.com/denkyaan/UpTillDawn-Crew/pull/55',sha:'b'.repeat(40),branch:'god-mode/1780000000000-1234abcd'}}})
    }
    if(url.href===bundleUrl)return r.fulfill({contentType:'text/javascript; charset=utf-8',body:Buffer.from(bundle.contents)})
    if(url.pathname==='/god-mode')return r.fulfill({contentType:'text/html',body:`<!doctype html><html lang="${locale}"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script>window.process={env:{NODE_ENV:"production"}}</script><script src="/bundle.js"></script></html>`})
    if(url.pathname==='/api/god/sql')return r.fulfill({json:{environment:'main',connected:true}})
    if(url.pathname==='/api/god/error-reports')return r.fulfill({json:{reports:[]}})
    if(url.pathname!=='/api/god/source'){
     if(url.pathname.startsWith('/api/god/'))return r.fulfill({json:{}})
     unexpected++;return r.abort()
    }
    if(action==='connection-status')return r.fulfill({json:{credentialStored:true,managedReadStatus:'configured'}})
    if(action==='file')return r.fulfill({json:{content:'export const fixtureValue = 7;'}})
    if(action==='history'){
     historyReads++
     return r.fulfill({json:historyReads===1?{pulls:null}:{commits:[],pulls:[]}})
    }
    return r.fulfill({json:{head:base,files:[{path:file},{path:importFile}],connected:true,managedReadConnected:true}})
   })
   await evidence?.start(page)
   await page.goto(origin+'/god-mode',{waitUntil:'domcontentloaded'})
   await page.getByRole('button',{name:'App Studio',exact:true}).click()
   if(mobile)await page.getByRole('combobox',{name:'App Studio',exact:true}).selectOption('source')
   else await page.getByRole('button',{name:programming,exact:true}).click()
   await page.getByLabel('Nieuw bestandspad').fill('components/local-draft.tsx')
   await page.getByRole('button',{name:'Bestand toevoegen',exact:true}).click()
   const title=page.getByLabel('Beschrijving codewijziging')
   await title.fill('Fixture draft')
   const save=page.getByRole('button',{name:'Concept opslaan & tests starten',exact:true})
   await save.click()
   await page.getByRole('alert').getByText(unconfirmed,{exact:true}).waitFor()
   assert.equal(await save.isDisabled(),true)
   assert.equal(await title.inputValue(),'Fixture draft')
   await page.getByText('Toevoegen · components/local-draft.tsx',{exact:true}).waitFor()
   assert.equal(writes,1)
   const check=page.getByRole('button',{name:review,exact:true})
   const seen=page.getByRole('button',{name:resume,exact:true})
   await check.click()
   await check.waitFor(); await page.waitForFunction(label=>Array.from(document.querySelectorAll('button')).some(b=>!b.disabled&&b.textContent===label),review)
   assert.equal(await seen.count(),0)
   assert.equal(await save.isDisabled(),true)
   assert.equal(writes,1)
   await check.click()
   await seen.waitFor()
   assert.equal(historyReads,2)
   assert.equal(writes,1,'history checks may not replay proposal creation')
   await seen.click()
   assert.equal(await title.inputValue(),'Fixture draft')
   assert.equal(await save.isEnabled(),true)
   await save.click()
   await page.getByText('Codevoorstel opgeslagen. GitHub voert de tests uit. De live app is nog niet gewijzigd.',{exact:true}).waitFor()
   await page.locator('a[href="https://github.com/denkyaan/UpTillDawn-Crew/pull/55"]').waitFor()
   assert.equal(writes,2)
   assert.equal(unexpected,0)
   await evidence?.finish(page)
   console.log('PASS: draft retained until exact save receipt; history verification is read-only',locale,mobile?'mobile':'desktop')
  }finally{await page.close()}
 }
 evidence?.write()
}finally{await browser.close()}
