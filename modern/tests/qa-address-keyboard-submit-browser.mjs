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
  export function fetchAddressSuggestions(query,locale,signal){
   return new Promise(resolve=>window.fixture.requests.push({query,locale,resolve,abort:()=>signal.aborted}))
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
async function profile(lang,mobile){
  const page=await browser.newPage({viewport:mobile?{width:390,height:844}:{width:1280,height:800},isMobile:mobile,hasTouch:mobile})
  try{
  await evidence?.start(page)
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.route('http://127.0.0.1:39589/**',route=>route.fulfill(route.request().url().endsWith('/bundle.js')
   ?{contentType:'text/javascript; charset=utf-8',body:Buffer.from(bundle.contents)}
   :{contentType:'text/html; charset=utf-8',body:'<!doctype html><html lang="'+lang+'"><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script src="/bundle.js"></script></html>'}))
  await page.goto('http://127.0.0.1:39589/events')
  await page.getByRole('checkbox').check()
  const address=page.locator('[data-qa-control="event-place-address"]')
  const venue=page.locator('[data-qa-control="event-place-venue"]')
  const saves=()=>page.evaluate(()=>window.fixture.submits.length)
  // Tab reaches recovery for the specific failed field, without submitting.
  for(const [field,query] of [[venue,'Retry this venue'],[address,'Retry this address']]){
   const attempts=await page.evaluate(()=>window.fixture.requests.length)
   await field.fill(query)
   await page.waitForFunction(count=>window.fixture.requests.length===count,attempts+1)
   await page.evaluate(()=>window.fixture.requests.at(-1).resolve({kind:'unavailable'}))
   const retry=page.locator('[data-address-lookup-failed] button')
   await retry.waitFor()
   await page.keyboard.press('Tab')
   assert.ok(await page.evaluate(()=>document.activeElement?.matches('[data-address-lookup-failed] button')),'Tab must reach Retry from the failed field')
   await page.keyboard.press('Enter')
   await page.waitForFunction(count=>window.fixture.requests.length===count,attempts+2)
   assert.equal(await page.evaluate(()=>window.fixture.requests.at(-1).query),query)
   assert.ok(await field.evaluate(input=>input===document.activeElement))
   assert.equal(await field.inputValue(),query)
   assert.equal(await saves(),0)
   await page.evaluate(()=>window.fixture.requests.at(-1).resolve({kind:'found',suggestions:[]}))
  }
  await page.goto('http://127.0.0.1:39589/events')
  await page.getByRole('checkbox').check()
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
  // Leaving long enough for the popup to close must not require retyping a
  // query on return. A superseded response must not replace the fresh result.
  for(const shared of [false,true]){
   await page.goto('http://127.0.0.1:39589/events'+(shared?'?simple=1':''))
   await page.getByRole('checkbox').check()
   const box=shared?page.getByRole('combobox'):page.locator('[data-qa-control="event-place-address"]')
   const other=shared?page.getByRole('button',{name:'Save fixture'}):page.locator('[data-qa-control="event-place-venue"]')
   await box.fill('Return to this street')
   await page.waitForFunction(()=>window.fixture.requests.length===1)
   await other.focus()
   await page.waitForFunction(()=>window.fixture.requests[0].abort())
   await page.waitForTimeout(160) // beyond the intentional touch blur grace
   await box.focus()
   await page.waitForFunction(()=>window.fixture.requests.length===2,undefined,{timeout:1600})
   assert.equal(await page.evaluate(()=>window.fixture.requests[1].query),'Return to this street')
   await page.evaluate(()=>{
    const make=formatted=>({kind:'found',suggestions:[{id:formatted,name:formatted,formatted,latitude:50.1,longitude:4.2,resultType:'ngi-address'}]})
    window.fixture.requests[0].resolve(make('Stale street 1'))
    window.fixture.requests[1].resolve(make('Current street 20'))
   })
   await page.getByRole('option').getByText('Current street 20',{exact:true}).first().waitFor()
   assert.equal(await page.getByText('Stale street 1',{exact:true}).count(),0)
   await box.press('ArrowDown');await box.press('Enter')
   assert.equal(await box.inputValue(),'Current street 20')
   assert.equal(await saves(),0)
   await other.focus();await page.waitForTimeout(160);await box.focus()
   await page.waitForTimeout(350)
   assert.equal(await page.evaluate(()=>window.fixture.requests.length),2,'a selected address must not be sent again')
  }
  // Listbox options must not capture Tab, and arrow selection must stay visible.
  for(const shared of [false,true]){
   await page.goto('http://127.0.0.1:39589/events'+(shared?'?simple=1':''))
   await page.addStyleTag({content:'[role=listbox]{max-height:90px;overflow:auto}[role=option]{display:block;min-height:44px}'})
   await page.getByRole('checkbox').check()
   const box=shared?page.getByRole('combobox'):page.locator('[data-qa-control="event-place-venue"]')
   await box.fill('Many streets')
   await page.waitForFunction(()=>window.fixture.requests.length===1)
   await page.evaluate(()=>window.fixture.requests[0].resolve({kind:'found',suggestions:Array.from({length:8},(_,index)=>({
    id:String(index),name:'Fixture '+index,formatted:'Street '+index,latitude:50.1,longitude:4.2,resultType:'ngi-address',
   }))}))
   const list=page.getByRole('listbox')
   await list.getByRole('option').last().waitFor()
   for(let index=0;index<8;index++) await box.press('ArrowDown')
   await page.waitForFunction(()=>document.querySelector('[role=listbox]')?.scrollTop>0,undefined,{timeout:1500})
   assert.equal(await list.getByRole('option').last().getAttribute('aria-selected'),'true')
   assert.ok(await box.evaluate(input=>input===document.activeElement))
   await page.keyboard.press('Tab')
   const next=shared?page.getByRole('checkbox'):page.locator('[data-qa-control="event-place-address"]')
   assert.ok(await next.evaluate(control=>document.activeElement===control),'Tab must move to the next form control, not an option or its scroll container')
   await list.waitFor({state:'hidden'})
   assert.ok(await next.evaluate(control=>document.activeElement===control),'Closing the listbox must not lose keyboard focus')
   assert.equal(await saves(),0)
  }
  // Each field owns its unresolved query independently.
  await page.goto('http://127.0.0.1:39589/events')
  await page.getByRole('checkbox').check()
  await venue.fill('Original venue draft')
  await page.waitForFunction(()=>window.fixture.requests.length===1)
  await address.fill('Different address draft')
  await page.waitForFunction(()=>window.fixture.requests.length===2)
  await venue.focus()
  await page.waitForFunction(()=>window.fixture.requests.length===3,undefined,{timeout:1600})
  assert.deepEqual(await page.evaluate(()=>window.fixture.requests.map(r=>[r.query,r.abort()])),[
   ['Original venue draft',true],['Different address draft',true],['Original venue draft',false],
  ])
  await address.focus()
  await page.waitForFunction(()=>window.fixture.requests.length===4,undefined,{timeout:1600})
  await page.evaluate(()=>window.fixture.requests[3].resolve({kind:'ok',suggestions:[{
   id:'verified',name:'Fixture hall',formatted:'Different address 25',latitude:50.1,longitude:4.2,resultType:'ngi-address',
  }]}))
  await page.getByRole('option').waitFor()
  await address.press('ArrowDown');await address.press('Enter')
  assert.equal(await venue.inputValue(),'Original venue draft')
  assert.equal(await address.inputValue(),'Different address 25')
  await venue.focus()
  await page.waitForFunction(()=>window.fixture.requests.length===5,undefined,{timeout:1600})
  await address.focus()
  await page.waitForTimeout(380)
  assert.equal(await page.evaluate(()=>window.fixture.requests.length),5,'verified address must not be queried again')
  assert.equal(await saves(),0)
  assert.deepEqual(errors,[])
  await evidence?.finish(page)
  console.log(JSON.stringify({lang,mobile,eventAndSharedRefocus:true,staleResponseIgnored:true,selectedAddressNotResent:true,independentEventDrafts:true,keyboardRetryBothFields:true,scrollAndTabThroughSuggestions:true}))
  }finally{await page.close()}
}
try{
 for(const lang of ['nl','fr','en','de']){
  const profiles=await Promise.allSettled([profile(lang,false),profile(lang,true)])
  for(const result of profiles)if(result.status==='rejected')throw result.reason
 }
 evidence?.write()
 console.log('PASS: online lookup does not submit the form; keyboard/pointer selection, repeat lookup, retry, and manual Save work in NL/FR/EN/DE')
}finally{await browser.close()}
