import assert from "node:assert/strict"
import {createServer} from "node:http"
import {build} from "esbuild"
import {chromium} from "playwright"
import {parseGeoapifySuggestions,unavailableGeoapifySuggestions} from "../lib/geoapify-suggestions.ts"

const writes=[]
const {outputFiles}=await build({
 stdin:{resolveDir:process.cwd(),loader:"tsx",contents:`
 import {createRoot} from "react-dom/client"
 import {flushSync} from "react-dom"
 window.setFixtureLanguage=language=>flushSync(()=>{
  document.documentElement.lang=language
  window.dispatchEvent(new Event("fixture-language"))
 })
 import {GeoapifyPlaceFields} from "./components/events/geoapify-place-fields"
 import {AddressAutocomplete} from "./components/crew/address-autocomplete"
 import {BillingAddressFields} from "./components/administration/billing-address-fields"
 import {DriverTransportForm} from "./components/crew/driver-transport-form"
 document.addEventListener("submit",event=>{
  if(!["event","profile"].includes(event.target.id))return
  event.preventDefault()
  const form=event.target
  form.dataset.saved=(form.dataset.saved||"")+new FormData(form).get("address")+"|"
 })
 createRoot(document.querySelector("main")).render(<>
 <form id="event"><button type="submit" className="fixture-save">Save event</button><GeoapifyPlaceFields defaultVenue="Named Hall" defaultAddress="Existing private address" defaultLatitude={50} defaultLongitude={4}/></form>
 <form id="template"><GeoapifyPlaceFields withCoordinates={false}/></form>
 <form id="profile"><button type="submit" className="fixture-save">Save profile</button><AddressAutocomplete name="address" defaultValue="Existing home"/></form>
 <form id="billing"><BillingAddressFields locale={document.documentElement.lang} defaults={{street_address:"Private billing address",postal_code:"9000",city:"Existing city",country_code:"BE"}}/></form>
 <section id="driver"><DriverTransportForm shiftId="11111111-1111-4111-8111-111111111111"/></section>
 </>)
 `},
 jsx:"automatic",bundle:true,write:false,
 plugins:[{name:"fixture-locale",setup(b){b.onResolve({filter:/^@\/lib\/locale-preferences$/},()=>({path:"locale",namespace:"fixture"}));b.onResolve({filter:/^@\/lib\/actions\/uptilldawn$/},()=>({path:"driver-action",namespace:"fixture"}));b.onLoad({filter:/.*/,namespace:"fixture"},({path})=>({contents:path==="driver-action"?'export const createDriverTransportTask=()=>{throw Error("No booking in address fixture")}':'export const activeUiLocale=()=>document.documentElement.lang;export const LANGUAGE_APPLIED_EVENT="fixture-language"'}))}}],
})
const server=createServer((req,res)=>{
 if(req.url==="/fixture.js"){res.setHeader("content-type","text/javascript");return res.end(outputFiles[0].contents)}
 const url=new URL(req.url,"http://127.0.0.1")
 if(url.pathname==="/api/geocode/autocomplete"){
  const q=url.searchParams.get("q")
  writes.push([q,url.searchParams.get("lang")])
  res.setHeader("content-type","application/json")
  if(q?.startsWith("Provider incomplete ")){
   const first=writes.filter(([text])=>text===q).length===1
   const fixture={place_id:"real-parser-fixture",formatted:"Recovery Street 9, 1000 Fixture City",
    lat:50.8,lon:4.3,street:"Recovery Street",housenumber:"9",postcode:"1000",city:"Fixture City",country_code:"be"}
   const parsed=parseGeoapifySuggestions({results:first?[null]:[null,fixture]},6)
   if(parsed===null){res.statusCode=502;return res.end(JSON.stringify({error:unavailableGeoapifySuggestions}))}
   return res.end(JSON.stringify({results:parsed}))
  }
  if(q?.startsWith("Manual fixture no match"))return res.end(JSON.stringify({results:[]}))
  if(q?.startsWith("Broken search")&&writes.filter(([text])=>text===q).length===1){
   return res.end(JSON.stringify({results:{incorrect:"not an array"}}))
  }
  if(q?.startsWith("In-flight cancelled search"))return
  if(q?.startsWith("Stuck search")&&writes.filter(([text])=>text===q).length===1)return
  if(q==="Unavailable"){res.statusCode=503;return res.end(JSON.stringify({code:"lookup_unconfigured"}))}
  if(q?.startsWith("Geoapify area ")){
   const resultType=q.split(" ")[2]
   return res.end(JSON.stringify({results:[{id:"fixture-"+resultType,name:"Fixture area",
    formatted:"Fixture area, 1000",latitude:50.81,longitude:4.31,resultType}]}))
  }
  if(q?.startsWith("NGI ")){
   const exact=q.startsWith("NGI full")
   return res.end(JSON.stringify({source:"ngi-be",results:[{id:exact?"ngi:addressId:1":"ngi:streetId:2",
    name:exact?"Fixture street 3":"Fixture street",formatted:exact?"Fixture street 3, 1000 Fixture City":"Fixture street, 1000 Fixture City",
    addressLine1:exact?"Fixture street 3":"Fixture street",streetAddress:exact?"Fixture street 3":"",
    postalCode:"1000",city:"Fixture City",countryCode:"BE",latitude:50.8,longitude:4.3,
    resultType:exact?"ngi-address":"ngi-street"}]}))
  }
  return res.end(JSON.stringify({results:[{id:"fixture",name:"Provider Venue",addressLine1:"Fixture street",formatted:"Fixture street 3, 1000",latitude:50.8,longitude:4.3,streetAddress:"Fixture street 3",city:"Fixture City",countryCode:"BE",resultType:"building"}]}))
 }
 res.setHeader("content-type","text/html");res.end('<!doctype html><html lang="'+(["nl","fr","en","de"].includes(url.searchParams.get("lang"))?url.searchParams.get("lang"):"de")+'"><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script src="/fixture.js"></script>')
})
await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve))
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:["--no-sandbox"]})
 const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true})
 await page.goto("http://127.0.0.1:"+server.address().port)
 const evt=page.locator("#event"),tpl=page.locator("#template"),profile=page.locator("#profile")
 const address=evt.getByRole("combobox",{name:"Adresse",exact:true})
 const venue=evt.getByRole("combobox",{name:"Ort",exact:true})
 const value=(form,name)=>form.evaluate((f,n)=>new FormData(f).get(n),name)
 await venue.fill("Named Hall updated")
 assert.equal(await value(evt,"latitude"),"50")
 await page.waitForTimeout(360)
 assert.deepEqual(writes,[],"manual venue drafts must not leave the browser")
 await evt.getByRole("checkbox").check()
 await evt.getByRole("option").waitFor({timeout:2000})
 assert.deepEqual(writes,[["Named Hall updated","de"]],"enabling lookup includes the just-typed venue without retyping")
 await address.tap()
 await page.waitForTimeout(360)
 assert.deepEqual(writes,[["Named Hall updated","de"]],"focus alone must not send a stored address")
 await address.fill("Neue Strasse")
 const option=evt.getByRole("option")
 await option.waitFor()
 assert.deepEqual(writes,[["Named Hall updated","de"],["Neue Strasse","de"]])
 await address.press("ArrowDown");await address.press("Enter")
 assert.equal(await value(evt,"venue"),"Named Hall updated")
 assert.equal(await value(evt,"address"),"Fixture street 3, 1000")
 assert.equal(await value(evt,"latitude"),"50.8")
 await address.fill("Unavailable")
 await evt.getByRole("status").waitFor()
 await address.fill("Manuelle Adresse")
 assert.equal(await value(evt,"address"),"Manuelle Adresse")
 assert.equal(await value(evt,"latitude"),"")
 await tpl.getByRole("combobox",{name:"Adresse",exact:true}).fill("Adresse ohne Koordinaten")
 assert.equal(await value(tpl,"address"),"Adresse ohne Koordinaten")
 assert.equal(await value(tpl,"latitude"),null)
 await profile.getByRole("checkbox").check()
 const home=profile.getByRole("combobox",{name:"Adresse",exact:true})
 await home.tap()
 await page.waitForTimeout(360)
 assert.ok(!writes.some(([q])=>q.includes("Existing")))
 // Changing focus twice in the same gesture must not let an old blur
 // cancel a new search (including switching back with a keyboard).
 await home.evaluate(input=>{input.blur();input.focus()})
 await home.fill("Neue Wohnung")
 await profile.getByRole("option").waitFor({timeout:2000})
 await profile.getByRole("option").tap()
 assert.equal(await value(profile,"address"),"Fixture street 3, 1000")
 await page.close()
 const labelByLocale={
  nl:["Locatie","Adres","Adres opzoeken (optioneel)"],
  fr:["Lieu","Adresse","Rechercher une adresse (facultatif)"],
  en:["Venue","Address","Look up address (optional)"],
  de:["Ort","Adresse","Adresse suchen (optional)"],
 }
 for(const [lang,[venueLabel,addressLabel,billingLabel]] of Object.entries(labelByLocale)){
  for(const mobile of [false,true]){
   const page=await browser.newPage({viewport:mobile?{width:390,height:844}:{width:1280,height:900},isMobile:mobile,hasTouch:mobile})
   await page.goto("http://127.0.0.1:"+server.address().port+"?lang="+lang)
   const profile=page.locator("#profile"), event=page.locator("#event"), billing=page.locator("#billing")
   const place=event.getByRole("combobox",{name:venueLabel,exact:true})
   const address=event.getByRole("combobox",{name:addressLabel,exact:true})
   const profileAddress=profile.getByRole("combobox",{name:addressLabel,exact:true})
   const billingAddress=billing.getByRole("combobox",{name:billingLabel,exact:true})
   await address.focus()
   await address.evaluate(input=>{input.blur();input.focus()})
   const beforeOptIn=writes.length
   await address.fill("Event search "+lang)
   await address.blur()
   assert.equal(writes.length,beforeOptIn)
   await event.getByRole("checkbox").check()
   const eventOption=event.getByRole("option")
   await eventOption.waitFor({timeout:2000})
   await address.press("ArrowDown")
   assert.equal(await address.getAttribute("aria-activedescendant"),await eventOption.getAttribute("id"))
   await address.press("Enter")
   assert.equal(await value(event,"venue"),"Named Hall")
   assert.equal(await value(event,"address"),"Fixture street 3, 1000")
   assert.equal(await value(event,"latitude"),"50.8")
   await place.focus()
   await place.evaluate(input=>{input.blur();input.focus()})
   await place.fill("Venue search "+lang)
   await eventOption.waitFor({timeout:2000})
   if(mobile)await eventOption.tap();else await eventOption.click()
   assert.equal(await value(event,"venue"),"Provider Venue")
   for(const [form,input,query] of [[profile,profileAddress,"Profile search "],[billing,billingAddress,"Billing search "]]){
    await input.focus()
    await input.evaluate(node=>{node.blur();node.focus()})
    await input.fill(query+lang)
    await input.blur()
    await form.getByRole("checkbox").check()
    const result=form.getByRole("option")
    await result.waitFor({timeout:2000})
    if(mobile)await result.tap();else await result.click()
   }
   assert.equal(await value(profile,"address"),"Fixture street 3, 1000")
   assert.equal(await value(billing,"street_address"),"Fixture street 3")
   assert.equal(await value(billing,"postal_code"),"9000")
   assert.equal(await value(billing,"city"),"Fixture City")
   assert.deepEqual(writes.slice(-4),["Event search ","Venue search ","Profile search ","Billing search "].map(q=>[q+lang,lang]))
   await place.fill("NGI partial "+lang)
   await eventOption.waitFor({timeout:2000})
   if(mobile)await eventOption.tap();else await eventOption.click()
   assert.equal(await value(event,"address"),"Fixture street, 1000 Fixture City")
   assert.equal(await value(event,"latitude"),"","a street centroid is not the event pin")
   assert.equal(await value(event,"longitude"),"")
   await address.fill("NGI full "+lang)
   await eventOption.waitFor({timeout:2000})
   if(mobile)await eventOption.tap();else await eventOption.click()
   assert.equal(await value(event,"latitude"),"50.8")
   assert.equal(await value(event,"longitude"),"4.3")
   for(const resultType of ["city","street","postcode","amenity","unknown","building"]){
    await address.fill("Geoapify area "+resultType+" "+lang)
    await eventOption.waitFor({timeout:2000})
    if(mobile)await eventOption.tap();else await eventOption.click()
    assert.equal(await value(event,"address"),"Fixture area, 1000")
    assert.equal(await value(event,"latitude"),resultType==="building"?"50.81":"",resultType+" must not silently set the check-in pin")
    assert.equal(await value(event,"longitude"),resultType==="building"?"4.31":"")
   }
   await billingAddress.fill("NGI full "+lang)
   const exactBilling=billing.getByRole("option")
   await exactBilling.waitFor({timeout:2000})
   if(mobile)await exactBilling.tap();else await exactBilling.click()
   assert.equal(await value(billing,"postal_code"),"1000")
   const retryLabel={nl:"Zoeken opnieuw proberen",fr:"Relancer la recherche",en:"Retry lookup",de:"Suche erneut versuchen"}[lang]
   for(const [form,input,query] of [[event,address,"Event"],[profile,profileAddress,"Profile"],[billing,billingAddress,"Billing"]]){
    const broken="Broken search "+query+" "+lang+" "+mobile
    await input.fill(broken)
    await form.locator("[data-address-lookup-failed]").waitFor({timeout:2000})
    assert.equal(await form.getByRole("option").count(),0)
    assert.equal(await input.inputValue(),broken)
    const retry=form.getByRole("button",{name:retryLabel,exact:true})
    if(mobile)await retry.tap();else{await retry.focus();await retry.press("Enter")}
    await form.getByRole("option").waitFor({timeout:2000})
    assert.equal(writes.filter(([q,l])=>q===broken&&l===lang).length,2)
    assert.equal(await input.inputValue(),broken)
    if(query==="Event")assert.equal(await value(event,"latitude"),"","bad or retried results are not selected")
    if(query==="Billing")assert.equal(await value(billing,"postal_code"),"1000")
   }
   const noMatchLabel={nl:"Geen adressen gevonden.",fr:"Aucune adresse trouvée.",en:"No addresses found.",de:"Keine Adressen gefunden."}
   for(const [form,input,kind] of [[event,address,"event"],[profile,profileAddress,"profile"]]){
    const empty="Manual fixture no match "+kind+" "+lang+" "+mobile
    const broken="Broken search manual "+kind+" "+lang+" "+mobile
    await input.fill(empty)
    await input.press("Enter")
    assert.equal(await form.getAttribute("data-saved"),null,"no save during debounce")
    await form.getByText(kind==="event"?{nl:"Geen locaties gevonden.",fr:"Aucun lieu trouvé.",en:"No places found.",de:"Keine Orte gefunden."}[lang]:noMatchLabel[lang],{exact:true}).waitFor({timeout:2000})
    await input.press("Enter")
    assert.equal(await form.getAttribute("data-saved"),empty+"|",kind+" can save a typed address after no results")
    await input.fill(broken)
    await form.locator("[data-address-lookup-failed]").waitFor({timeout:2000})
    await input.press("Enter")
    assert.equal(await form.getAttribute("data-saved"),empty+"|"+broken+"|",kind+" can save a typed address after an outage")
    await input.fill("A")
    await input.press("Enter")
    assert.equal(await form.getAttribute("data-saved"),empty+"|"+broken+"|A|",kind+" does not wait on a lookup that will not run")
    await input.fill("Selectable fixture "+kind+" "+lang)
    await form.getByRole("option").waitFor({timeout:2000})
    await input.press("Enter")
    assert.equal(await form.getAttribute("data-saved"),empty+"|"+broken+"|A|","a visible result must not submit by itself")
    await input.press("ArrowDown")
    await input.press("Enter")
    assert.equal(await value(form,"address"),"Fixture street 3, 1000")
    assert.equal(await form.getAttribute("data-saved"),empty+"|"+broken+"|A|","selecting a result does not submit")
   }
   const serviceQuery="Provider incomplete "+lang+" "+mobile
   await profileAddress.fill(serviceQuery)
   await profile.locator('[data-address-lookup-failed]').waitFor({timeout:2000})
   assert.equal(await profileAddress.inputValue(),serviceQuery)
   const serviceRetry=profile.getByRole('button',{name:retryLabel,exact:true})
   if(mobile)await serviceRetry.tap();else await serviceRetry.press('Enter')
   const recovered=profile.getByRole('option')
   await recovered.waitFor({timeout:2000})
   if(mobile)await recovered.tap();else await recovered.click()
   assert.equal(await value(profile,"address"),"Recovery Street 9, 1000 Fixture City")
   assert.deepEqual(writes.filter(([q])=>q===serviceQuery),[[serviceQuery,lang],[serviceQuery,lang]])
   const driver=page.locator("#driver")
   const template=page.locator("#template")
   await driver.locator("summary").click()
   await driver.getByRole("checkbox").first().check()
   await template.getByRole("checkbox").check()
   const driverInput=driver.locator('input[name="address"]')
   const templateInput=template.getByRole("combobox",{name:addressLabel,exact:true})
   // Read the menu in the same JavaScript turn as the locale change so the
   // result cannot disappear merely because a new lookup finished.
   const nextLang=lang==="en"?"nl":"en"
   for(const [form,input,area] of [
    [event,event.locator('[data-qa-control="event-place-venue"]'),"event"],
    [profile,profile.locator('input[name="address"]'),"profile"],
    [billing,billing.locator('input[name="address_lookup"]'),"billing"],
    [driver,driverInput,"driver"],
    [template,template.locator('[data-qa-control="event-place-address"]'),"template"],
   ]){
    const query="Language switch "+area+" "+lang+" "+mobile
    await input.fill(query)
    await form.locator('button[role="option"]').waitFor({timeout:10_000})
    await input.press("ArrowDown")
    assert.equal(await input.getAttribute("aria-expanded"),"true")
    const optionsAfterSwitch=await form.evaluate((node,language)=>{
     window.setFixtureLanguage(language)
     return node.querySelectorAll('button[role="option"]').length
    },nextLang)
    assert.equal(optionsAfterSwitch,0,area+": previous-language results must disappear immediately")
    assert.equal(await input.getAttribute("aria-activedescendant"),null)
    assert.equal(await input.inputValue(),query)
    assert.deepEqual(writes.filter(([q])=>q===query),[[query,lang]])
    await form.locator('button[role="option"]').waitFor({timeout:10_000})
    assert.deepEqual(writes.filter(([q])=>q===query),[[query,lang],[query,nextLang]])
    assert.equal(await input.getAttribute("aria-activedescendant"),null,"a new response must not inherit the previous selection")
    await input.press("Escape")
    await page.evaluate(language=>window.setFixtureLanguage(language),lang)
   }
   await page.clock.install({time:new Date("2026-12-01T12:00:00Z")})
   await page.clock.pauseAt(new Date("2026-12-01T12:00:05Z"))
   for(const [form,input,area] of [[event,place,"venue"],[profile,profileAddress,"profile"],[billing,billingAddress,"billing"],[driver,driverInput,"driver"],[template,templateInput,"template"]]){
    const query="Cancelled search "+area+" "+lang+" "+mobile
    await input.fill(query)
    await page.clock.runFor(250)
    await input.press("Escape")
    await page.clock.runFor(300)
    assert.equal(writes.filter(([q])=>q===query).length,0,query+": Escape cancels the queued online lookup")
    assert.equal(await form.locator('button[role="option"]').count(),0)
    assert.equal(await input.inputValue(),query)
    const blurQuery="Blurred search "+area+" "+lang+" "+mobile
    await input.fill(blurQuery)
    await page.clock.runFor(250)
    await input.evaluate(node=>node.blur())
    await page.clock.runFor(300)
    assert.equal(writes.filter(([q])=>q===blurQuery).length,0,blurQuery+": leaving the field cancels the queued lookup immediately")
    assert.equal(await input.inputValue(),blurQuery)
   }
   const inFlight="In-flight cancelled search "+lang+" "+mobile
   await driverInput.fill(inFlight)
   await page.clock.runFor(350)
   await driver.getByText({nl:"Adressen zoeken…",fr:"Recherche d’adresses…",en:"Searching addresses…",de:"Adressen werden gesucht…"}[lang],{exact:true}).waitFor()
   const cancelled=page.waitForEvent("requestfailed",{predicate:r=>new URL(r.url()).searchParams.get("q")===inFlight})
   await driverInput.press("Escape")
   await cancelled
   assert.equal(await driver.locator('button[role="option"]').count(),0)
   assert.equal(await driverInput.inputValue(),inFlight)
   const resumeQuery="Refocus pending "+lang+" "+mobile
   await templateInput.fill(resumeQuery)
   await page.clock.runFor(245)
   await templateInput.evaluate(node=>{node.blur();node.focus()})
   await page.clock.runFor(390)
   await template.getByRole("option").waitFor({timeout:2000})
   assert.equal(writes.filter(([q])=>q===resumeQuery).length,1)
   const stuck="Stuck search "+lang+" "+mobile
   await profileAddress.fill(stuck)
   await page.clock.runFor(400)
   await profile.getByText({nl:"Adressen zoeken…",fr:"Recherche d’adresses…",en:"Searching addresses…",de:"Adressen werden gesucht…"}[lang],{exact:true}).waitFor()
   assert.equal(writes.filter(([q])=>q===stuck).length,1)
   await page.clock.fastForward(10_100)
   await profile.locator("[data-address-lookup-failed]").waitFor({timeout:2000})
   assert.equal(await profileAddress.inputValue(),stuck)
   const timedRetry=profile.getByRole("button",{name:retryLabel,exact:true})
   if(mobile)await timedRetry.tap();else await timedRetry.click()
   await page.clock.runFor(350)
   await profile.getByRole("option").waitFor({timeout:2000})
   assert.equal(writes.filter(([q])=>q===stuck).length,2)
   await page.close()
   console.log("PASS location focus recovery, malformed response retry and bounded lookup",lang,mobile?"mobile":"desktop")
  }
 }
 console.log("Eight localized device scenarios and existing German manual fallback, template persistence and no saved-address lookup passed.")
}finally{
 await browser?.close()
 await new Promise(resolve=>server.close(resolve))
}
