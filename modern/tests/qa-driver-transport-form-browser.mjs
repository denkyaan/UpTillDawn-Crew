import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {chromium} from 'playwright'
import {build} from 'esbuild'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')
const origin='http://127.0.0.1:39591',bundleUrl=origin+'/bundle.js'
const shiftId='dab1093b-ac17-4fe9-9ca7-ff33ea8fa02e'
const artistId='aa7697f1-518c-451b-bdef-418eea2df7bd'
const evidencePlan=browserEvidencePlan({root,fixture:'driver-transport-form',
 tracked:['components/crew/driver-transport-form.tsx'],bundleUrl})
const stubs={
 '@/lib/locale-preferences':'export const activeUiLocale=()=>document.documentElement.lang; export const LANGUAGE_APPLIED_EVENT="fixture-language"',
 '@/lib/actions/uptilldawn':'export async function createDriverTransportTask(fields){window.fixtureSubmissions.push(Object.fromEntries(fields))}',
}
const {outputFiles}=await build({...evidencePlan.buildOptions,absWorkingDir:root,write:false,bundle:true,jsx:'automatic',
 stdin:{resolveDir:root,loader:'tsx',contents:`
 import {createRoot} from 'react-dom/client'
 import {DriverTransportForm} from './components/crew/driver-transport-form'
 window.fixtureSubmissions=[]
 createRoot(document.querySelector('main')).render(<DriverTransportForm shiftId=${JSON.stringify(shiftId)}
  artists={[{id:${JSON.stringify(artistId)},name:'Fixture Artist'}]}/>)
 `},
 define:{'process.env.NODE_ENV':'"production"'},
 plugins:[{name:'driver-form-fixtures',setup(plugin){
  plugin.onResolve({filter:/.*/},({path})=>Object.hasOwn(stubs,path)?{path,namespace:'fixture'}:undefined)
  plugin.onLoad({filter:/.*/,namespace:'fixture'},({path})=>({contents:stubs[path]}))
 }}],
})
const bundle=outputFiles.find(file=>!file.path.endsWith('.map'))
const evidence=evidencePlan.track(outputFiles)
const labels={
 nl:['Driver-rit toevoegen','Ritrichting','Artiest koppelen (optioneel)','Naam persoon','Telefoonnummer','Ophaal-/afzetadres','RIT TOEVOEGEN'],
 fr:['Ajouter un trajet chauffeur','Sens du trajet','Associer un artiste (facultatif)','Nom de la personne','Numéro de téléphone','Adresse de prise en charge/dépôt','AJOUTER LE TRAJET'],
 en:['Add driver trip','Trip direction','Link artist (optional)','Person name','Phone number','Pickup/drop-off address','ADD TRIP'],
 de:['Fahrerfahrt hinzufügen','Fahrtrichtung','Künstler verknüpfen (optional)','Name der Person','Telefonnummer','Abhol-/Absetzadresse','FAHRT HINZUFÜGEN'],
}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 for(const [locale,copy] of Object.entries(labels))for(const mobile of [false,true]){
  const page=await browser.newPage({locale,viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
  try{
   page.setDefaultTimeout(5500)
   const errors=[]
   page.on('pageerror',error=>errors.push(error.message))
   await page.route('**/*',route=>{
    const url=route.request().url()
    if(url===bundleUrl)return route.fulfill({contentType:'text/javascript',body:Buffer.from(bundle.contents)})
    if(url===origin+'/driver')return route.fulfill({contentType:'text/html',body:'<!doctype html><html lang="'+locale+'"><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script src="/bundle.js"></script></html>'})
    return route.abort()
   })
   await evidence?.start(page)
   await page.goto(origin+'/driver')
   const summary=page.locator('summary').filter({hasText:copy[0]})
   await (mobile?summary.tap():summary.click())
   const form=page.locator('form')
   const artist=form.locator('select[name="guestlist_entry_id"]')
   const name=form.locator('input[name="passenger_name"]')
   const phone=form.locator('input[name="passenger_phone"]')
   const direction=form.locator('select[name="direction"]')
   const online=form.locator('input[name="use_online_route"]')
   const minutes=form.locator('input[name="manual_travel_minutes"]')
   const km=form.locator('input[name="manual_route_km"]')
   await name.fill('Fixture passenger')
   await artist.selectOption(artistId)
   assert.equal(await name.inputValue(),'Fixture Artist')
   await artist.selectOption('')
   assert.equal(await name.inputValue(),'Fixture passenger','A detached artist must not leak into a different passenger draft')
   await minutes.fill('24')
   await km.fill('18.5')
   await online.check()
   const fields=()=>form.evaluate(el=>Object.fromEntries(new FormData(el)))
   const withOnline=await fields()
   assert.equal(withOnline.use_online_route,'on')
   assert.equal(withOnline.manual_travel_minutes,undefined)
   assert.equal(withOnline.manual_route_km,undefined)
   await online.uncheck()
   assert.equal(await minutes.inputValue(),'24','Switching route mode back must preserve the draft estimate')
   assert.equal(await km.inputValue(),'18.5')
   assert.equal(await form.getByLabel(copy[1],{exact:true}).count(),1)
   assert.equal(await form.getByLabel(copy[2],{exact:true}).count(),1)
   assert.equal(await form.getByLabel(copy[3],{exact:true}).count(),1)
   assert.equal(await form.getByLabel(copy[4],{exact:true}).count(),1)
   await phone.fill('000000000')
   await form.getByRole('combobox',{name:copy[5],exact:true}).fill('Fixture street 5')
   await form.locator('input[name="scheduled_at"]').fill('2026-12-19T20:30')
   await direction.selectOption('dropoff')
   const submit=form.getByRole('button',{name:copy[6],exact:true})
   await (mobile?submit.tap():submit.click())
   await page.waitForFunction(()=>window.fixtureSubmissions.length===1)
   const [sent]=await page.evaluate(()=>window.fixtureSubmissions)
   for(const [key,value] of Object.entries({shift_id:shiftId,direction:'dropoff',guestlist_entry_id:'',
    passenger_name:'Fixture passenger',passenger_phone:'000000000',address:'Fixture street 5',
    scheduled_at:'2026-12-19T20:30',manual_travel_minutes:'24',manual_route_km:'18.5'}))
    assert.equal(sent[key],value,key)
   assert.equal(sent.use_online_route,undefined)
   // A successful submission starts a fresh draft instead of retaining the old passenger.
   await page.waitForFunction(()=>document.querySelector('[name="passenger_name"]')?.value==='')
   assert.equal(await form.locator('input[name="address"]').inputValue(),'')
   assert.equal(await form.locator('input[name="passenger_phone"]').inputValue(),'')
   assert.equal(await minutes.inputValue(),'')
   assert.equal(await artist.inputValue(),'')
   assert.equal(await direction.inputValue(),'pickup')
   await artist.selectOption(artistId)
   await name.fill('Fixture performer')
   assert.equal((await fields()).guestlist_entry_id,artistId)
   assert.equal((await fields()).passenger_name,'Fixture performer')
   await artist.selectOption('')
   assert.equal(await name.inputValue(),'','A new unlinked draft cannot inherit the selected artist name')
   assert.deepEqual(errors,[])
   await evidence?.finish(page)
   console.log(JSON.stringify({locale,mobile,labels:true,artistDetached:true,manualEstimateRestored:true,localSubmit:true}))
  }finally{await page.close()}
 }
 evidence?.write()
}finally{await browser.close()}
