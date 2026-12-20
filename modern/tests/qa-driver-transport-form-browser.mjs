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
 '@/lib/actions/uptilldawn':'export async function createDriverTransportTask(fields){window.fixtureSubmissions.push(Object.fromEntries(fields));if(window.routeOffline)return {code:"driver_route_unavailable"};if(window.stallDriverSave)await new Promise(r=>window.finishDriverSave=r);if(window.fixtureReject){await new Promise(r=>window.finishFixture=r);throw Error("Fixture confirmation lost")}}',
}
const {outputFiles}=await build({...evidencePlan.buildOptions,absWorkingDir:root,write:false,bundle:true,jsx:'automatic',
 stdin:{resolveDir:root,loader:'tsx',contents:`
 import {createRoot} from 'react-dom/client'
 import {DriverTransportForm} from './components/crew/driver-transport-form'
 window.fixtureSubmissions=[]
 createRoot(document.querySelector('main')).render(<DriverTransportForm shiftId=${JSON.stringify(shiftId)}
  artists={[{id:${JSON.stringify(artistId)},name:'Fixture Artist'}]} artistsUnavailable={location.search==='?unavailable=1'}/>)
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
const savingLabels={nl:"Opslaan…",en:"Saving…",fr:"Enregistrement…",de:"Wird gespeichert…"}
const notices={
 nl:['Kies een geldig, eenduidig tijdstip in Brussel.','Opslag niet bevestigd. Controleer Taken vóór je opnieuw probeert.','Rit opgeslagen.'],
 fr:['Choisissez une heure valide et sans ambiguïté à Bruxelles.','Enregistrement non confirmé. Vérifiez les tâches avant de réessayer.','Trajet enregistré.'],
 en:['Choose a valid, unambiguous Brussels time.','Save unconfirmed. Check Tasks before retrying.','Trip saved.'],
 de:['Wähle eine gültige, eindeutige Brüsseler Uhrzeit.','Speichern nicht bestätigt. Prüfe die Aufgaben vor einem neuen Versuch.','Fahrt gespeichert.'],
}
const routeNotice={
 nl:'Online route niet beschikbaar. Er is geen rit opgeslagen. Vul reistijd en afstand handmatig in.',
 fr:'Itinéraire en ligne indisponible. Aucun trajet n’a été enregistré. Saisissez la durée et la distance manuellement.',
 en:'Online route unavailable. No trip was saved. Enter the travel time and distance manually.',
 de:'Online-Route nicht verfügbar. Es wurde keine Fahrt gespeichert. Gib Fahrzeit und Entfernung manuell ein.',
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
    if(url===bundleUrl)return route.fulfill({contentType:'text/javascript; charset=utf-8',body:Buffer.from(bundle.contents)})
    if(url===origin+'/driver'||url===origin+'/driver?unavailable=1')return route.fulfill({contentType:'text/html; charset=utf-8',body:'<!doctype html><html lang="'+locale+'"><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script src="/bundle.js"></script></html>'})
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
   assert.equal(await name.getAttribute('readonly'),'','A linked artist name must not accept edits the server discards')
   const linkedHelp={nl:'De naam komt uit de gastenlijst.',fr:'Le nom vient de la liste des invités.',en:'The name comes from the guest list.',de:'Der Name stammt aus der Gästeliste.'}
   assert.equal(await name.getAttribute('aria-describedby'),await form.getByText(linkedHelp[locale],{exact:true}).getAttribute('id'))
   await artist.selectOption('')
   assert.equal(await name.inputValue(),'Fixture passenger','A detached artist must not leak into a different passenger draft')
   assert.equal(await name.isEditable(),true)
   assert.equal(await form.getByText(linkedHelp[locale],{exact:true}).count(),0)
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
   const scheduled=form.locator('input[name="scheduled_at"]')
   await direction.selectOption('dropoff')
   const submit=form.getByRole('button',{name:copy[6],exact:true})
   const tap=()=>mobile?submit.tap():submit.click()
   for(const time of ['2026-03-29T02:30','2026-10-25T02:30']){
    await scheduled.fill(time)
    await tap()
    await form.getByRole('alert').filter({hasText:notices[locale][0]}).waitFor()
    assert.equal(await page.evaluate(()=>window.fixtureSubmissions.length),0)
    assert.equal(await name.inputValue(),'Fixture passenger')
   }
   await scheduled.fill('2026-12-19T20:30')
   await online.check()
   await page.evaluate(()=>window.routeOffline=true)
   await tap()
   await form.getByRole('alert').filter({hasText:routeNotice[locale]}).waitFor()
   assert.equal(await online.isChecked(),false)
   assert.equal(await name.inputValue(),'Fixture passenger')
   assert.equal(await scheduled.inputValue(),'2026-12-19T20:30')
   assert.equal(await minutes.inputValue(),'24')
   assert.equal(await km.inputValue(),'18.5')
   const attemptedRoute=await page.evaluate(()=>window.fixtureSubmissions)
   assert.equal(attemptedRoute.length,1,'manual recovery must not submit automatically')
   assert.equal(attemptedRoute[0].use_online_route,'on')
   // Let the real request deadline execute, without making each browser profile wait 25 seconds.
   await page.evaluate(()=>{
    window.routeOffline=false;window.fixtureSubmissions=[];window.stallDriverSave=true
    const original=window.setTimeout.bind(window)
    window.setTimeout=(handler,ms,...args)=>original(handler,ms===25000?300:ms,...args)
   })
   await tap()
   await page.waitForFunction(()=>typeof window.finishDriverSave==='function')
   await form.getByRole('alert').filter({hasText:notices[locale][1]}).waitFor()
   assert.equal(await form.getAttribute('aria-busy'),'false')
   assert.equal(await name.inputValue(),'Fixture passenger')
   assert.equal(await scheduled.inputValue(),'2026-12-19T20:30')
   await page.evaluate(()=>{window.stallDriverSave=false;window.finishDriverSave()})
   await page.waitForFunction(async()=>{await new Promise(r=>setTimeout(r,40));return true})
   assert.equal(await form.getByRole('status').filter({hasText:notices[locale][2]}).count(),0)
   assert.equal(await name.inputValue(),'Fixture passenger')
   assert.equal(await page.evaluate(()=>window.fixtureSubmissions.length),1,'No automatic repeat after uncertainty')
   await page.evaluate(()=>{window.routeOffline=false;window.fixtureSubmissions=[];window.fixtureReject=true})
   await tap()
   await page.waitForFunction(()=>typeof window.finishFixture==='function')
   assert.equal(await form.getByRole("button",{name:savingLabels[locale],exact:true}).isDisabled(),true)
   assert.equal(await form.getAttribute("aria-busy"),"true")
   for(const control of [direction,artist,name,phone,form.getByRole('combobox',{name:copy[5],exact:true}),online,minutes,km,scheduled]){
    assert.equal(await control.isDisabled(),true,'The in-flight snapshot must not accept edits that would silently disappear')
   }

   await form.evaluate(el=>el.requestSubmit())
   assert.equal(await page.evaluate(()=>window.fixtureSubmissions.length),1)
   await page.evaluate(()=>{window.fixtureReject=false;window.finishFixture()})
   await form.getByRole('alert').filter({hasText:notices[locale][1]}).waitFor()
   assert.equal(await submit.isEnabled(),true)
   assert.equal(await name.isEnabled(),true)
   assert.equal(await online.isEnabled(),true)
   assert.equal(await name.inputValue(),'Fixture passenger')
   assert.equal(await scheduled.inputValue(),'2026-12-19T20:30')
   assert.equal(await phone.inputValue(),'000000000')
   await tap()
   await form.getByRole('status').filter({hasText:notices[locale][2]}).waitFor()
   const [lost,sent]=await page.evaluate(()=>window.fixtureSubmissions)
   assert.deepEqual(lost,sent)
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
   assert.equal((await fields()).guestlist_entry_id,artistId)
   assert.equal((await fields()).passenger_name,'Fixture Artist')
   await artist.selectOption('')
   assert.equal(await name.inputValue(),'','A new unlinked draft cannot inherit the selected artist name')
   await evidence?.finish(page)
   await evidence?.start(page)
   await page.goto(origin+'/driver?unavailable=1')
   await (mobile?summary.tap():summary.click())
   const unavailable=form.locator('[data-driver-artist-list-unavailable]')
   await unavailable.getByRole('status').waitFor()
   assert.equal(await artist.isDisabled(),true)
   assert.equal(await unavailable.getByRole('link').count(),1)
   await name.fill('Manual fallback passenger')
   assert.equal((await fields()).passenger_name,'Manual fallback passenger')
   assert.equal((await fields()).guestlist_entry_id,undefined)
   assert.equal(await page.evaluate(()=>window.fixtureSubmissions.length),0)
   assert.deepEqual(errors,[])
   await evidence?.finish(page)
   console.log(JSON.stringify({locale,mobile,labels:true,artistDetached:true,manualEstimateRestored:true,dstValidation:true,unconfirmedDraftRetained:true,inFlightEditsPrevented:true,localSubmit:true}))
  }finally{await page.close()}
 }
 evidence?.write()
}finally{await browser.close()}
