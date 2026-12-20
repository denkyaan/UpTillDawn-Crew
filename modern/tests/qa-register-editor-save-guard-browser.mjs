import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')
const origin='http://127.0.0.1:39597',bundleUrl=origin+'/fixture.js'
const plan=browserEvidencePlan({root,fixture:'register-editor-save-guard',tracked:['components/administration/register-catalog-editor.tsx'],bundleUrl})
const {outputFiles}=await build({outfile:'fixture.js',...plan.buildOptions,absWorkingDir:root,bundle:true,write:false,jsx:'automatic',
 stdin:{resolveDir:root,loader:'tsx',contents:`
 import {useState} from 'react'
 import {createRoot} from 'react-dom/client'
 import {RegisterCatalogEditor} from './components/administration/register-catalog-editor'
 const locale=new URL(location.href).searchParams.get('locale')
 window.saves=[]
 window.drafts=[]
 window.settle=[]
 function App(){
  const [event,setEvent]=useState('first')
  return <>
   <button type="button" onClick={()=>setEvent('next')}>Fixture: next event</button>
   <div data-current-event={event}>
    <RegisterCatalogEditor key={event} locale={locale} station="bar" tiles={[]} inventory={[]} stockIndependent
     saveTile={(_id,input)=>{window.saves.push({event,name:input.name})
      return new Promise(resolve=>window.settle.push(resolve))}}
     archiveTile={async()=>false} onDraftChange={open=>window.drafts.push({event,open})}/>
   </div>
  </>
 }
 createRoot(document.querySelector('main')).render(<App/>)
 `},define:{'process.env.NODE_ENV':'"production"'}})
const output=extension=>outputFiles.find(f=>f.path.endsWith(extension)).contents
const evidence=plan.track(outputFiles)
const language={
 nl:['Tegel toevoegen','Naam','Prijs (bonnetjes)','Tegel klaarzetten','Dit kon niet worden opgeslagen. Controleer de invoer.'],
 en:['Add tile','Name','Price (vouchers)','Keep tile in draft','Could not save. Check the information entered.'],
 fr:['Ajouter une tuile','Nom','Prix (tickets)','Garder la tuile en brouillon','Enregistrement impossible. Vérifiez la saisie.'],
 de:['Kachel hinzufügen','Name','Preis (Bons)','Kachel im Entwurf behalten','Speichern fehlgeschlagen. Eingaben prüfen.'],
}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 for(const [locale,[add,name,price,save,fail]] of Object.entries(language))for(const mobile of [false,true]){
  const context=await browser.newContext({locale,viewport:{width:mobile?390:1100,height:850},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'})
  try{
   const page=await context.newPage()
   const unexpected=[]
   const path=origin+'/?locale='+locale
   await page.route('**/*',r=>{
    const url=r.request().url()
    if(url===path)return r.fulfill({contentType:'text/html',body:'<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/fixture.css"><main></main><script src="/fixture.js"></script>'})
    if(url===bundleUrl)return r.fulfill({contentType:'text/javascript',body:Buffer.from(output('.js'))})
    if(url===origin+'/fixture.css')return r.fulfill({contentType:'text/css',body:Buffer.from(output('.css'))})
    unexpected.push(url);return r.abort()
   })
   await evidence?.start(page)
   await page.goto(path)
   const tap=control=>mobile?control.tap():control.click()
   const open=async value=>{
    await tap(page.getByRole('button',{name:add,exact:true}))
    await page.getByLabel(name,{exact:true}).fill(value)
    await page.getByLabel(price,{exact:true}).fill('2')
   }
   await open('Fixture cola')
   const submit=page.getByRole('button',{name:save,exact:true})
   await submit.evaluate(button=>{button.form.requestSubmit(button);button.form.requestSubmit(button)})
   const saved=()=>page.evaluate(()=>window.saves)
   assert.deepEqual(await saved(),[{event:'first',name:'Fixture cola'}],'repeated submit events share one pending save')
   await page.evaluate(()=>window.settle[0](false))
   await page.getByRole('alert').filter({hasText:fail}).waitFor()
   assert.equal(await page.getByLabel(name,{exact:true}).inputValue(),'Fixture cola')
   await tap(submit)
   assert.deepEqual(await saved(),[{event:'first',name:'Fixture cola'},{event:'first',name:'Fixture cola'}])
   await tap(page.getByRole('button',{name:'Fixture: next event',exact:true}))
   await page.locator('[data-current-event="next"]').waitFor()
   await open('Fixture water')
   await page.evaluate(()=>window.settle[1](true))
   assert.equal(await page.getByLabel(name,{exact:true}).inputValue(),'Fixture water')
   assert.deepEqual(await page.evaluate(()=>window.drafts),[{event:'first',open:true},{event:'next',open:true}],
    'a receipt from a closed editor cannot clear the new editor selection')
   await tap(submit)
   await page.evaluate(()=>window.settle[2](true))
   await page.getByLabel(name,{exact:true}).waitFor({state:'detached'})
   assert.deepEqual(await saved(),[{event:'first',name:'Fixture cola'},{event:'first',name:'Fixture cola'},{event:'next',name:'Fixture water'}])
   assert.deepEqual(unexpected,[])
   await evidence?.finish(page)
   console.log('PASS register catalogue deduplicates save and keeps the new event draft',locale,mobile?'mobile':'desktop')
  }finally{await context.close()}
 }
 evidence?.write()
}finally{await browser.close()}
