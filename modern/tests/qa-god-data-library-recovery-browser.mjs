import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')
const origin='http://127.0.0.1:39599',bundleUrl=origin+'/bundle.js'
const plan=browserEvidencePlan({root,fixture:'god-data-read-recovery',tracked:['components/god-mode/god-data-editor.tsx'],bundleUrl})
const {outputFiles}=await build({...plan.buildOptions,absWorkingDir:root,write:false,bundle:true,minify:true,jsx:'automatic',
 stdin:{resolveDir:root,loader:'tsx',contents:`
 import {createRoot} from 'react-dom/client'
 import {GodDataEditor} from './components/god-mode/god-data-editor'
 createRoot(document.querySelector('main')).render(<GodDataEditor locale={document.documentElement.lang}/>)
 `},define:{'process.env.NODE_ENV':'"production"'}})
const bundle=outputFiles.find(file=>!file.path.endsWith('.map')),evidence=plan.track(outputFiles)
const words={
 nl:['Kan de lijst met tabellen niet laden.','Kan de gekozen tabel niet laden.','Opnieuw proberen'],
 fr:['Impossible de charger la liste des tables.','Impossible de charger la table sélectionnée.','Réessayer'],
 en:['Could not load the table list.','Could not load the selected table.','Try again'],
 de:['Die Tabellenliste konnte nicht geladen werden.','Die gewählte Tabelle konnte nicht geladen werden.','Erneut versuchen'],
}
const tables=[{name:'fixture_items',primaryKey:['id'],columns:[{name:'id',type:'text',required:true,generated:false}]},{name:'fixture_empty',primaryKey:[],columns:null}]
const fixtureUrl=origin+'/god-mode'
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 for(const [locale,[catalogError,rowError,retry]] of Object.entries(words))await Promise.all([false,true].map(async mobile=>{
  const page=await browser.newPage({locale,viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
  try{
   page.setDefaultTimeout(7500)
   await page.clock.install()
   let catalogStalled=true,rowsStalled=false
   const scopes=[],unexpected=[]
   await page.route('**/*',async r=>{
    const url=new URL(r.request().url()),method=r.request().method()
    if(url.href===bundleUrl)return r.fulfill({contentType:'text/javascript; charset=utf-8',body:Buffer.from(bundle.contents)})
    if(url.href===fixtureUrl)return r.fulfill({contentType:'text/html; charset=utf-8',body:'<!doctype html><html lang="'+locale+'"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script src="/bundle.js"></script></html>'})
    if(url.origin===origin&&url.pathname==='/api/god/data'&&method==='GET'){
     const scope=url.search||'catalog'
     scopes.push(scope)
     if(scope==='catalog'&&catalogStalled||scope!=='catalog'&&rowsStalled)return
     if(scope!=='catalog')assert.equal(scope,'?table=fixture_items&offset=0')
     return r.fulfill({status:200,json:{data:scope==='catalog'?tables:[{id:'fixture-row'}]}})
    }
    unexpected.push([method,url.href]);return r.abort()
   })
   const tap=target=>mobile?target.tap():target.click()
   await evidence?.start(page)
   await page.goto(fixtureUrl,{waitUntil:'domcontentloaded'})
   const list=page.getByRole('combobox')
   const catalogAlert=page.getByRole('alert').filter({hasText:catalogError})
   await list.waitFor()
   for(let i=0;!scopes.length&&i<50;i++)await page.waitForTimeout(20)
   assert.deepEqual(scopes,['catalog'])
   await page.clock.fastForward(8000)
   await catalogAlert.waitFor()
   assert.equal(await list.isDisabled(),true)
   catalogStalled=false
   await tap(catalogAlert.getByRole('button',{name:retry,exact:true}))
   await list.locator('option[value="fixture_items"]').waitFor({state:'attached'})
   assert.equal(await list.locator('option[value="fixture_empty"]').count(),1)
   await list.selectOption('fixture_items')
   await page.getByRole('cell',{name:'fixture-row',exact:true}).waitFor()
   await tap(page.getByRole('button',{name:'Bewerken',exact:true}))
   const draft=page.getByRole('textbox',{name:'Record JSON',exact:true})
   await draft.fill('{"id":"unsaved-local-draft"}')
   rowsStalled=true
   await tap(page.getByRole('button',{name:'Vernieuwen',exact:true}))
   await page.waitForFunction(()=>document.querySelector('[data-god-data-reading]')!==null)
   await page.clock.fastForward(8000)
   const rowAlert=page.getByRole('alert').filter({hasText:rowError})
   await rowAlert.waitFor()
   assert.equal(await draft.inputValue(),'{"id":"unsaved-local-draft"}')
   assert.equal(await page.getByRole('button',{name:'Direct opslaan',exact:true}).isDisabled(),true)
   await page.getByRole('cell',{name:'fixture-row',exact:true}).waitFor()
   rowsStalled=false
   await tap(rowAlert.getByRole('button',{name:retry,exact:true}))
   await rowAlert.waitFor({state:'hidden'})
   assert.equal(await draft.inputValue(),'{"id":"unsaved-local-draft"}')
   assert.equal(page.url(),fixtureUrl)
   assert.deepEqual(scopes,['catalog','catalog',...Array(3).fill('?table=fixture_items&offset=0')])
   assert.deepEqual(unexpected,[])
   await evidence?.finish(page)
   console.log('PASS Maker catalogue and row recovery keep the selected scope and unsaved draft',locale,mobile?'mobile':'desktop')
  }finally{await page.close()}
 }))
 evidence?.write()
}finally{await browser.close()}
