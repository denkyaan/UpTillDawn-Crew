import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')
const origin='http://127.0.0.1:39599',bundleUrl=origin+'/bundle.js'
const copy={
 nl:['Dit bestand opnieuw lezen','Tekst te lang'],
 fr:['Relire ce fichier','Texte trop long'],
 en:['Read this file again','Text too long'],
 de:['Diese Datei erneut lesen','Text zu lang'],
}
const plan=browserEvidencePlan({root,fixture:'briefing-import-form',tracked:['components/crew/briefing-analysis-fields.tsx','lib/briefing-local-import.ts'],bundleUrl})
const {outputFiles}=await build({...plan.buildOptions,absWorkingDir:root,bundle:true,write:false,jsx:'automatic',
 stdin:{resolveDir:root,loader:'tsx',contents:`
 import {createRoot} from 'react-dom/client'
 import {BriefingAnalysisFields} from './components/crew/briefing-analysis-fields'
 const locale=new URL(location.href).searchParams.get('locale')
 document.cookie='uptilldawn-language='+locale
 window.submitted=[]
 createRoot(document.querySelector('main')).render(<form onSubmit={event=>{
  event.preventDefault()
  const data=new FormData(event.currentTarget)
  window.submitted.push([data.get('body'),data.get('briefing_document')?.name])
 }}><BriefingAnalysisFields defaultTitle="Existing title" defaultBody="Existing instructions"/><button type="submit">Save fixture</button></form>)
 `},
 plugins:[{name:'fixture-ocr',setup(b){
  b.onResolve({filter:/^\.\/administration\/local-document-ocr\.ts$/},()=>({path:'ocr-fixture',namespace:'stub'}))
  b.onLoad({filter:/.*/,namespace:'stub'},()=>({loader:'js',contents:`
   export function isSupportedLocalOcrLanguage(){return true}
   export async function recognizeLocally(file){
    window.ocr.push(file.name)
    if(window.ocr.length===1)throw new Error('Temporary OCR error')
    return {text:'Imported title\\n'+('Instructions. '.repeat(1550))}
   }
  `}))
 }}],define:{'process.env.NODE_ENV':'"production"'}})
const bundle=outputFiles.find(file=>!file.path.endsWith('.map')),evidence=plan.track(outputFiles)
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 for(const [locale,[retry,warning]] of Object.entries(copy))for(const mobile of [false,true]){
  const page=await browser.newPage({locale,viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'})
  try{
   page.setDefaultTimeout(2800)
   const unexpected=[]
   await page.route('**/*',r=>{
    const url=r.request().url()
    if(url===bundleUrl)return r.fulfill({contentType:'text/javascript; charset=utf-8',body:Buffer.from(bundle.contents)})
    if(url===origin+'/briefing?locale='+locale)return r.fulfill({contentType:'text/html; charset=utf-8',body:'<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script src="/bundle.js"></script>'})
    unexpected.push(url);return r.abort()
   })
   await page.addInitScript(()=>{window.ocr=[]})
   await evidence?.start(page)
   await page.goto(origin+'/briefing?locale='+locale)
   const input=page.locator('input[name=briefing_document]'), body=page.locator('textarea[name=body]')
   await input.setInputFiles({name:'original.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.7')})
   await page.waitForFunction(()=>window.ocr.length===1)
   assert.equal(await body.inputValue(),'Existing instructions')
   const button=page.getByRole('button',{name:retry,exact:true})
   await (mobile?button.tap():button.click())
   await page.waitForFunction(()=>window.ocr.length===2)
   assert.deepEqual(await page.evaluate(()=>window.ocr),['original.pdf','original.pdf'])
   const alert=page.getByRole('alert').filter({hasText:warning})
   await alert.waitFor()
   assert.ok((await body.inputValue()).length>20_000)
   assert.equal(await body.evaluate(input=>input.validity.customError),true)
   const save=page.getByRole('button',{name:'Save fixture'})
   await (mobile?save.tap():save.click())
   assert.deepEqual(await page.evaluate(()=>window.submitted),[])
   await body.fill('b'.repeat(20_000))
   await alert.waitFor({state:'hidden'})
   assert.equal(await body.evaluate(input=>input.checkValidity()),true)
   await (mobile?save.tap():save.click())
   assert.deepEqual(await page.evaluate(()=>window.submitted.map(([s,name])=>[s.length,name])),[[20_000,'original.pdf']])
   assert.deepEqual(unexpected,[])
   await evidence?.finish(page)
   console.log(JSON.stringify({locale,mobile,retriedSameFile:true,oversizeBlocked:true,exactMaximumAccepted:true,externalRequests:0}))
  }finally{await page.close()}
 }
 evidence?.write()
}finally{await browser.close()}
