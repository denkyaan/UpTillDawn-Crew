import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {build} from 'esbuild'
import {resolve} from 'node:path'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')
const evidencePlan=browserEvidencePlan({root,fixture:'address-keyboard',tracked:['components/events/geoapify-place-fields.tsx', 'components/crew/address-autocomplete.tsx'],bundleUrl:'http://127.0.0.1:39589/bundle.js'})
const stubs={
 '@/lib/locale-preferences':'export const activeUiLocale=()=>document.documentElement.lang; export const LANGUAGE_APPLIED_EVENT="fixture-language"',
 '@/lib/address-suggestions':`
  export const addressLookupProviderNotice={nl:"",fr:"",en:"",de:""}
  export function fetchAddressSuggestions(query,locale){
   return new Promise(resolve=>window.fixture.requests.push({query,locale,resolve}))
  }`,
}
const {outputFiles}=await build({...evidencePlan.buildOptions,bundle:true,absWorkingDir:root,write:false,jsx:'automatic',
 stdin:{resolveDir:root,loader:'tsx',contents:`
  import {createRoot} from 'react-dom/client'
  import {GeoapifyPlaceFields} from './components/events/geoapify-place-fields'
  import {AddressAutocomplete} from './components/crew/address-autocomplete'
  const simple=new URL(location.href).searchParams.has("simple")
  window.fixture={requests:[],submits:[]}
  createRoot(document.querySelector('main')).render(<form onSubmit={event=>{
   event.preventDefault()
   window.fixture.submits.push(Object.fromEntries(new FormData(event.currentTarget)))
  }}>{simple?<AddressAutocomplete name="address"/>:<GeoapifyPlaceFields/>}<button type="submit">Save fixture</button></form>)
 `},
 define:{'process.env.NODE_ENV':'"production"'},
 plugins:[{name:'fixture-local-address',setup(plugin){
  plugin.onResolve({filter:/.*/},({path})=>Object.hasOwn(stubs,path)?{path,namespace:'fixture'}:undefined)
  plugin.onLoad({filter:/.*/,namespace:'fixture'},({path})=>({contents:stubs[path]}))
 }}],
})
const bundle=outputFiles.find(file=>!file.path.endsWith('.map'))
const evidence=evidencePlan.track(outputFiles)
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,headless:true,args:['--no-sandbox']})
try{
 for(const lang of ['nl','fr','en','de']){
  const page=await browser.newPage({viewport:lang==='nl'||lang==='de'?{width:390,height:844}:{width:1280,height:800}})
  await evidence?.start(page)
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.route('http://127.0.0.1:39589/**',route=>route.fulfill(route.request().url().endsWith('/bundle.js')
   ?{contentType:'text/javascript; charset=utf-8',body:Buffer.from(bundle.contents)}
   :{contentType:'text/html; charset=utf-8',body:'<!doctype html><html lang="'+lang+'"><main></main><script src="/bundle.js"></script></html>'}))
  await page.goto('http://127.0.0.1:39589/events')
  await page.getByRole('checkbox').check()
  const address=page.locator('[data-qa-control="event-place-address"]')
  const venue=page.locator('[data-qa-control="event-place-venue"]')
  const saves=()=>page.evaluate(()=>window.fixture.submits.length)
  await address.fill('Fixture street')
  await page.waitForFunction(()=>window.fixture.requests.length===1)
  await address.press('Enter')
  assert.equal(await saves(),0,'Enter while address lookup is pending must not save the form')
  assert.equal(await page.evaluate(()=>window.fixture.requests[0].locale),lang)
  await page.evaluate(()=>window.fixture.requests[0].resolve({kind:'ok',suggestions:[{
   id:'test-1',name:'Fixture hall',formatted:'Fixture street 12',latitude:50.1,longitude:4.2,resultType:'ngi-address',
  }]}))
  await page.getByRole('option').waitFor()
  await address.press('Enter')
  assert.equal(await saves(),0,'Enter without a highlighted option must not save the form')
  await address.press('ArrowDown')
  await address.press('Enter')
  assert.equal(await saves(),0,'Confirming a suggestion must not save the form')
  assert.equal(await address.inputValue(),'Fixture street 12')
  await venue.fill('Alternative fixture')
  await page.waitForFunction(()=>window.fixture.requests.length===2)
  await page.evaluate(()=>window.fixture.requests[1].resolve({kind:'ok',suggestions:[]}))
  await page.getByRole('listbox').getByText(/Geen locaties|Aucun lieu|No places|Keine Orte/).waitFor()
  await venue.press('Enter')
  assert.equal(await saves(),0,'An empty result must not turn Enter into submission')
  await venue.press('Escape')
  await page.getByRole('button',{name:'Save fixture'}).click()
  assert.deepEqual(await page.evaluate(()=>window.fixture.submits),[{
   venue:'Alternative fixture',address:'Fixture street 12',latitude:'50.1',longitude:'4.2',
  }])
  await page.getByRole('checkbox').uncheck()
  await address.fill('Manual fixture')
  await address.press('Enter')
  assert.equal(await saves(),2,'Manual address entry must keep normal form behavior')
  await page.goto('http://127.0.0.1:39589/events?simple=1')
  await page.getByRole('checkbox').check()
  const simple=page.getByRole('combobox')
  await simple.fill('Fixture street')
  await page.waitForFunction(()=>window.fixture.requests.length===1)
  await simple.press('Enter')
  assert.equal(await saves(),0,'The shared address component must not submit during lookup')
  await page.evaluate(()=>window.fixture.requests[0].resolve({kind:'ok',suggestions:[{
   id:'test-2',name:'Fixture hall',formatted:'Fixture street 12',latitude:50.1,longitude:4.2,resultType:'ngi-address',
  }]}))
  await page.getByRole('option').waitFor()
  await simple.press('Enter')
  assert.equal(await saves(),0,'The shared component must not submit without an active option')
  await simple.press('ArrowDown')
  await simple.press('Enter')
  assert.equal(await simple.inputValue(),'Fixture street 12')
  assert.equal(await saves(),0)
  assert.ok(await simple.evaluate(input=>input===document.activeElement))
  await simple.fill('Second address')
  await page.waitForFunction(()=>window.fixture.requests.length===2,undefined,{timeout:3500})
  assert.equal(await page.evaluate(()=>window.fixture.requests[1].query),'Second address')
  await page.evaluate(()=>window.fixture.requests[1].resolve({kind:'ok',suggestions:[{
   id:'test-3',name:'Second hall',formatted:'Second address 20',latitude:50.1,longitude:4.2,resultType:'ngi-address',
  }]}))
  await page.getByRole('option').click()
  assert.equal(await simple.inputValue(),'Second address 20')
  assert.ok(await simple.evaluate(input=>input===document.activeElement))
  await simple.fill('Third address')
  await page.waitForFunction(()=>window.fixture.requests.length===3,undefined,{timeout:3500})
  await page.evaluate(()=>window.fixture.requests[2].resolve({kind:'unavailable'}))
  await page.locator('[data-address-lookup-failed] button').click()
  await page.waitForFunction(()=>window.fixture.requests.length===4,undefined,{timeout:3500})
  assert.equal(await page.evaluate(()=>window.fixture.requests[3].query),'Third address')
  await page.evaluate(()=>window.fixture.requests[3].resolve({kind:'ok',suggestions:[{
   id:'test-4',name:'Third hall',formatted:'Third address 30',latitude:50.1,longitude:4.2,resultType:'ngi-address',
  }]}))
  await page.getByRole('option').waitFor()
  await simple.press('ArrowDown')
  await simple.press('Enter')
  assert.equal(await simple.inputValue(),'Third address 30')
  assert.equal(await saves(),0,'Selecting after a retry must not submit')
  await page.getByRole('button',{name:'Save fixture'}).click()
  assert.deepEqual(await page.evaluate(()=>window.fixture.submits),[{address:'Third address 30'}])
  assert.deepEqual(errors,[])
  await evidence?.finish(page)
  await page.close()
 }
 evidence?.write()
 console.log('PASS: online lookup does not submit the form; keyboard/pointer selection, repeat lookup, retry, and manual Save work in NL/FR/EN/DE')
}finally{await browser.close()}
