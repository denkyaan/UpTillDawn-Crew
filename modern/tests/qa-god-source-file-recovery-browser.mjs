import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {readFile} from 'node:fs/promises'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')
const origin='http://127.0.0.1:39599',bundleUrl=origin+'/bundle.js'
const file='components/fixture.tsx',importFile='components/import-fixture.tsx',base='a'.repeat(40)
const indexedFile='lib/god-data-mutation-receipt.ts',indexedName='confirmedGodDataMutation'
const indexedSource=await readFile(resolve(root,indexedFile),'utf8')
const expectedLine=indexedSource.split('\n').findIndex(line=>line.startsWith('export async function '+indexedName+'('))+1
assert.ok(expectedLine>1)
const plan=browserEvidencePlan({root,fixture:'god-source-file-recovery',tracked:['components/god-mode/god-studio.tsx','components/god-mode/code-editor.tsx','lib/request-deadline.ts'],bundleUrl})
const {outputFiles}=await build({...plan.buildOptions,absWorkingDir:root,write:false,bundle:true,jsx:'automatic',
 stdin:{resolveDir:root,loader:'tsx',contents:`
 import {createRoot} from 'react-dom/client'
 import {GodStudio} from './components/god-mode/god-studio'
 createRoot(document.querySelector('main')).render(<GodStudio/>)
 `},define:{'process.env.NODE_ENV':'"production"','process.env.NEXT_PUBLIC_SUPABASE_URL':'"https://npbjrtiolqperdgljnhi.supabase.co"'}})
const bundle=outputFiles.find(entry=>!entry.path.endsWith('.map')),evidence=plan.track(outputFiles)
const words={
 nl:['Programmering','Bestand ophalen…','Het bestand kon niet worden geladen.','Bestand opnieuw ophalen','Concept niet geïmporteerd: de bronbestanden konden niet worden geladen.','Concept opnieuw importeren'],
 en:['Programming','Loading file…','The file could not be loaded.','Retry loading file','Draft not imported: the source files could not be loaded.','Retry draft import'],
 fr:['Programmation','Chargement du fichier…','Le fichier n’a pas pu être chargé.','Recharger le fichier','Brouillon non importé : impossible de charger les fichiers source.','Réimporter le brouillon'],
 de:['Programmierung','Datei wird geladen…','Die Datei konnte nicht geladen werden.','Datei erneut laden','Entwurf nicht importiert: Die Quelldateien konnten nicht geladen werden.','Entwurf erneut importieren'],
}
const localDeadlineCopy={
 nl:'Conceptbestand kon niet worden gelezen. Selecteer het opnieuw.',
 en:'The draft file could not be read. Select it again.',
 fr:'Le fichier de brouillon n’a pas pu être lu. Sélectionnez-le à nouveau.',
 de:'Die Entwurfsdatei konnte nicht gelesen werden. Wähle sie erneut aus.',
}
const invalidDraftCopy={
 nl:'Geen geldig conceptbestand. Selecteer een JSON-bestand dat je uit App Studio hebt gedownload.',
 en:'Invalid draft file. Select a JSON file exported from App Studio.',
 fr:'Fichier de brouillon non valide. Sélectionnez un fichier JSON exporté depuis App Studio.',
 de:'Ungültige Entwurfsdatei. Wähle eine aus App Studio exportierte JSON-Datei.',
}
const elementTabs={nl:'Knoppen en onderdelen',en:'Buttons and components',fr:'Boutons et composants',de:'Schaltflächen und Komponenten'}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox','--disable-background-networking']})
try{
 for(const [locale,[programming,loading,failed,retry,importFailed,importRetry]] of Object.entries(words))for(const mobile of [false,true]){
  const page=await browser.newPage({locale,viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
  try{
   page.setDefaultTimeout(7500)
   let requested=0,importRequested=0,indexRequested=0,writes=0,unexpected=0,codeRequests=0
   await page.addInitScript(()=>{
    const timer=window.setTimeout.bind(window)
    window.setTimeout=(fn,ms,...args)=>timer(fn,ms===12000?1800:ms===26000?1100:ms===6000?400:ms,...args)
   })
   await page.route('**/*',r=>{
    const url=new URL(r.request().url()),action=url.searchParams.get('action')
    if(url.origin!==origin){unexpected++;return r.abort()}
    if(url.pathname==='/api/god/code-assistant'&&r.request().method()==='POST'){
     codeRequests++
     assert.deepEqual(r.request().postDataJSON(),{message:'Review the fixture file.',files:[{path:file,content:'export const fixtureValue = 7;'}]})
     if(codeRequests===1)return // provoke client timeout with no server receipt
     if(codeRequests===2)return r.fulfill({json:{answer:'Invalid fixture',changes:[{path:file}]}})
     return r.fulfill({json:{answer:'Confirmed fixture suggestion',changes:[{path:file,content:'export const fixtureValue = 12;'}]}})
    }
    if(r.request().method()!=='GET'){writes++;return r.abort()}
    if(url.href===bundleUrl)return r.fulfill({contentType:'text/javascript; charset=utf-8',body:Buffer.from(bundle.contents)})
    if(url.pathname==='/god-mode')return r.fulfill({contentType:'text/html',body:`<!doctype html><html lang="${locale}"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script>window.process={env:{NODE_ENV:"production"}}</script><script src="/bundle.js"></script></html>`})
    if(url.pathname==='/api/god/sql')return r.fulfill({json:{environment:'main',connected:true}})
    if(url.pathname==='/api/god/error-reports')return r.fulfill({json:{reports:[]}})
    if(url.pathname!=='/api/god/source'){
     if(url.pathname.startsWith('/api/god/'))return r.fulfill({json:{}})
     unexpected++;return r.abort()
    }
    if(action==='connection-status')return r.fulfill({json:{credentialStored:true,managedReadStatus:'configured'}})
    if(action==='file'){
     assert.equal(url.searchParams.get('ref'),base)
     if(url.searchParams.get('path')===indexedFile){
      indexRequested++
      return r.fulfill({json:{content:indexedSource}})
     }
     if(url.searchParams.get('path')===importFile){
      importRequested++
      if(importRequested===1)return
      if(importRequested===2)return r.fulfill({json:{}})
      return r.fulfill({json:{content:'export const oldValue = 5;'}})
     }
     assert.equal(url.searchParams.get('path'),file)
     requested++
     if(requested===1)return
     if(requested===2)return r.fulfill({json:{content:null}})
     return r.fulfill({json:{content:'export const fixtureValue = 7;'}})
    }
    return r.fulfill({json:{head:base,files:[{path:file},{path:importFile},{path:indexedFile}],connected:true,managedReadConnected:true}})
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
   const unconfirmed=page.getByText({nl:'Geen bevestigd codevoorstel ontvangen.',en:'No confirmed code proposal received.',fr:'Aucune proposition de code confirmée.',de:'Kein bestätigter Codevorschlag empfangen.'}[locale],{exact:false})
   const applyCode=page.getByRole('button',{name:'Voorstel in concept overnemen',exact:true})
   for(const expected of [1,2]){
    await propose.click()
    await unconfirmed.waitFor()
    assert.equal(codeRequests,expected)
    assert.equal(await applyCode.count(),0)
    await page.locator('.cm-content').getByText('7',{exact:true}).waitFor()
    assert.equal(await page.getByLabel('Codeopdracht aan AI').inputValue(),'Review the fixture file.')
   }
   await propose.click()
   await page.getByText('Confirmed fixture suggestion',{exact:true}).waitFor()
   assert.equal(await applyCode.isEnabled(),true)
   await page.locator('.cm-content').getByText('7',{exact:true}).waitFor()
   assert.equal(codeRequests,3)

   await page.evaluate(()=>{
    const fileText=File.prototype.text
    File.prototype.text=function(){
     if(this.name!=='held-draft.json')return fileText.call(this)
     return new Promise(resolve=>{window.finishHeldGodDraft=()=>fileText.call(this).then(resolve)})
    }
   })
   const draftInput=page.locator('input[type=file]')
   const selectDraft=page.getByRole('button',{name:'Concept importeren',exact:true})
   await draftInput.setInputFiles({name:'held-draft.json',mimeType:'application/json',
    buffer:Buffer.from(JSON.stringify({base,title:'Late draft',changes:[{path:importFile,content:'export const staleValue = 15;'}]}))})
   await page.getByText(localDeadlineCopy[locale],{exact:true}).waitFor()
   assert.equal(await selectDraft.isEnabled(),true)
   assert.equal(importRequested,0)
   await draftInput.setInputFiles({name:'malformed-draft.json',mimeType:'application/json',buffer:Buffer.from('{')})
   await page.getByText(invalidDraftCopy[locale],{exact:true}).waitFor()
   await page.evaluate(async()=>{await window.finishHeldGodDraft();delete window.finishHeldGodDraft})
   assert.equal(importRequested,0)
   await page.locator('.cm-content').getByText('7',{exact:true}).waitFor()
   await page.locator('input[type=file]').setInputFiles({
    name:'fixture-draft.json',mimeType:'application/json',
    buffer:Buffer.from(JSON.stringify({base,title:'Fixture import',changes:[
     {path:file,content:'export const fixtureValue = 10;'},
     {path:importFile,content:'export const importedValue = 25;'},
    ]})),
   })
   await page.getByText(importFailed,{exact:true}).waitFor()
   const retryImport=page.getByRole('button',{name:importRetry,exact:true})
   const importNew=page.getByRole('button',{name:'Concept importeren',exact:true})
   assert.equal(await importNew.isEnabled(),true)
   await page.locator('.cm-content').getByText('7',{exact:true}).waitFor()
   await retryImport.click()
   await page.getByText(importFailed,{exact:true}).waitFor()
   await page.locator('.cm-content').getByText('7',{exact:true}).waitFor()
   await retryImport.click()
   await retryImport.waitFor({state:'hidden'})
   await page.locator('.cm-content').getByText('10',{exact:true}).waitFor()
   await page.getByRole('button',{name:'● '+importFile,exact:true}).click()
   await page.locator('.cm-content').getByText('importedValue',{exact:true}).waitFor()
   assert.equal(importRequested,3)
   if(mobile)await page.getByRole('combobox',{name:'App Studio',exact:true}).selectOption('elements')
   else await page.getByRole('button',{name:elementTabs[locale],exact:true}).click()
   await page.getByLabel('Onderdeel zoeken').fill(indexedName)
   const hit=page.getByRole('button').filter({hasText:indexedFile+':'+expectedLine+' '})
   await hit.click()
   await page.locator('.cm-content').getByText(indexedName,{exact:true}).waitFor()
   assert.equal(indexRequested,1)
   assert.equal(writes,0)
   assert.equal(unexpected,0)
   await evidence?.finish(page)
   console.log('PASS source file and draft import: stalled read, invalid response, manual recovery and exact source index navigation',locale,mobile?'mobile':'desktop')
  }finally{await page.close()}
 }
 evidence?.write()
}finally{await browser.close()}
