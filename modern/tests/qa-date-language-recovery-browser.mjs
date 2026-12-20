import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {resolve} from 'node:path'
import {chromium} from 'playwright'
import {build} from 'esbuild'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'
import {localDateInputMessages} from '../../lib/date-input.ts'
import {LANGUAGE_APPLIED_EVENT} from '../../lib/locale-preferences.ts'

const root=resolve(import.meta.dirname,'../..')
let body
const server=createServer((req,res)=>{
 if(req.url==='/fixture.js'){res.writeHead(200,{'content-type':'application/javascript'});res.end(body);return}
 if(req.url!=='/date'){res.writeHead(404);res.end();return}
 res.writeHead(200,{'content-type':'text/html'}).end('<!doctype html><html lang="nl"><meta name="viewport" content="width=device-width,initial-scale=1"><main></main><script src="/fixture.js"></script>')
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const origin='http://127.0.0.1:'+server.address().port
let browser
try{
 const evidence=browserEvidencePlan({root,fixture:'date-language-recovery',tracked:['components/crew/date-input.tsx','lib/date-input.ts'],bundleUrl:origin+'/fixture.js'})
 const bundle=await build({...evidence.buildOptions,absWorkingDir:root,alias:{'@':root},nodePaths:[resolve(root,'modern/node_modules')],bundle:true,write:false,jsx:'automatic',
  stdin:{resolveDir:root,loader:'tsx',contents:`
   import {createRoot} from 'react-dom/client'
   import {useState} from 'react'
   import {DateInput} from './components/crew/date-input'
   window.fixtureSubmissions=[]
   function Fixture(){
    const [saved,setSaved]=useState({})
    window.updateFixtureDate=setSaved
    return <form onSubmit={event=>{
    event.preventDefault()
    window.fixtureSubmissions.push(new FormData(event.currentTarget).get('start'))
   }}><DateInput name={saved.name??"start"} initial={saved.initial}/><button>Save fixture</button></form>
   }
   createRoot(document.querySelector('main')).render(<Fixture/>)
  `},define:{'process.env.NODE_ENV':'"production"'}})
 body=bundle.outputFiles.find(file=>!file.path.endsWith('.map')).contents
 const mapping=evidence.track(bundle.outputFiles)
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const mobile of [false,true]){
  const page=await browser.newPage({locale:'nl-BE',timezoneId:'Europe/Brussels',isMobile:mobile,hasTouch:mobile,viewport:{width:mobile?390:1280,height:840}})
  try{
   page.setDefaultTimeout(5000)
   await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort())
   const errors=[]
   page.on('pageerror',error=>errors.push(error.message))
   await mapping?.start(page)
   await page.goto(origin+'/date')
   const input=page.locator('input[type="datetime-local"]')
   const hidden=page.locator('input[name="start"]')
   const save=page.getByRole('button',{name:'Save fixture'})
   const status=page.getByRole('alert')
   const choice=page.getByRole('combobox')
   const locale=(language)=>page.evaluate(({language,event})=>{
    document.documentElement.lang=language
    window.dispatchEvent(new Event(event))
   },{language,event:LANGUAGE_APPLIED_EVENT})
   await input.fill('2026-03-29T02:30')
   for(const language of ['nl','fr','en','de']){
    await locale(language)
    const [message]=localDateInputMessages(language)
    await status.filter({hasText:message}).waitFor()
    await page.waitForFunction(message=>document.querySelector('input[type=datetime-local]')?.validationMessage===message,message)
    assert.equal(await input.inputValue(),'2026-03-29T02:30')
    assert.equal(await hidden.inputValue(),'')
   }
   await save.click()
   assert.deepEqual(await page.evaluate(()=>window.fixtureSubmissions),[])
   await input.fill('2026-10-25T02:15')
   await choice.waitFor()
   assert.equal(await hidden.inputValue(),'')
   assert.equal(await choice.evaluate(el=>el.validity.valueMissing),true)
   const earlier='2026-10-25T00:15:00.000Z',later='2026-10-25T01:15:00.000Z'
   await choice.selectOption(later)
   for(const language of ['de','fr','en','nl']){
    await locale(language)
    const [,label,first,second]=localDateInputMessages(language)
    await page.getByRole('combobox',{name:label}).waitFor()
    assert.equal(await choice.locator('option[value="'+earlier+'"]').textContent(),first)
    assert.equal(await choice.locator('option[value="'+later+'"]').textContent(),second)
    assert.equal(await hidden.inputValue(),later)
    assert.equal(await input.inputValue(),'2026-10-25T02:15')
   }
   await save.click()
   assert.deepEqual(await page.evaluate(()=>window.fixtureSubmissions),[later])
   await input.fill('2026-12-01T22:30')
   assert.equal(await choice.count(),0)
   assert.equal(await status.count(),0)
   assert.equal(await hidden.inputValue(),'2026-12-01T21:30:00.000Z')
   // A parent refresh may replace the stored date without unmounting the field.
   await input.fill('2026-10-25T02:15')
   await choice.waitFor()
   await page.evaluate(()=>window.updateFixtureDate({initial:'2026-12-03T19:00:00.000Z'}))
   await page.waitForFunction(()=>document.querySelector('[name=start]')?.value==='2026-12-03T19:00:00.000Z',undefined,{timeout:1600})
   assert.equal(await choice.count(),0)
   assert.equal(await input.inputValue(),'2026-12-03T20:00')
   await save.click()
   assert.deepEqual(await page.evaluate(()=>window.fixtureSubmissions),[later,'2026-12-03T19:00:00.000Z'])
   await input.fill('2026-12-12T10:00')
   await page.evaluate(()=>window.updateFixtureDate({initial:'2026-12-03T19:00:00.000Z'}))
   assert.equal(await input.inputValue(),'2026-12-12T10:00','An unrelated render keeps local edits')
   await page.evaluate(()=>window.updateFixtureDate({name:'end',initial:'2026-12-03T19:00:00.000Z'}))
   await page.waitForFunction(()=>document.querySelector('[name=end]')?.value==='2026-12-03T19:00:00.000Z')
   assert.equal(await input.inputValue(),'2026-12-03T20:00','A different field must not inherit the previous draft')
   assert.deepEqual(errors,[])
   await mapping?.finish(page)
   console.log('PASS date validation keeps locale and DST meaning; refreshed saved dates replace stale drafts',mobile?'mobile':'desktop','NL/FR/EN/DE')
  }finally{await page.close()}
 }
 mapping?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
