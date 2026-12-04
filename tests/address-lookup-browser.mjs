import assert from "node:assert/strict"
import {createServer} from "node:http"
import {build} from "esbuild"
import {chromium} from "playwright"

const writes=[]
const {outputFiles}=await build({
 stdin:{resolveDir:process.cwd(),loader:"tsx",contents:`
 import {createRoot} from "react-dom/client"
 import {GeoapifyPlaceFields} from "./components/events/geoapify-place-fields"
 import {AddressAutocomplete} from "./components/crew/address-autocomplete"
 createRoot(document.querySelector("main")).render(<>
 <form id="event"><GeoapifyPlaceFields defaultVenue="Named Hall" defaultAddress="Existing private address" defaultLatitude={50} defaultLongitude={4}/></form>
 <form id="template"><GeoapifyPlaceFields withCoordinates={false}/></form>
 <form id="profile"><AddressAutocomplete name="address" defaultValue="Existing home"/></form>
 </>)
 `},
 jsx:"automatic",bundle:true,write:false,
 plugins:[{name:"fixture-locale",setup(b){b.onResolve({filter:/^@\/lib\/locale-preferences$/},()=>({path:"locale",namespace:"fixture"}));b.onLoad({filter:/.*/,namespace:"fixture"},()=>({contents:'export const activeUiLocale=()=>document.documentElement.lang;export const LANGUAGE_APPLIED_EVENT="fixture-language"'}))}}],
})
const server=createServer((req,res)=>{
 if(req.url==="/fixture.js"){res.setHeader("content-type","text/javascript");return res.end(outputFiles[0].contents)}
 const url=new URL(req.url,"http://127.0.0.1")
 if(url.pathname==="/api/geocode/autocomplete"){
  const q=url.searchParams.get("q")
  writes.push([q,url.searchParams.get("lang")])
  res.setHeader("content-type","application/json")
  if(q==="Unavailable"){res.statusCode=503;return res.end(JSON.stringify({code:"lookup_unconfigured"}))}
  return res.end(JSON.stringify({results:[{id:"fixture",name:"Provider Venue",addressLine1:"Fixture street",formatted:"Fixture street 3, 1000",latitude:50.8,longitude:4.3}]}))
 }
 res.setHeader("content-type","text/html");res.end('<!doctype html><html lang="de"><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script src="/fixture.js"></script>')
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
 await evt.getByRole("checkbox").check()
 await address.tap()
 await page.waitForTimeout(360)
 assert.deepEqual(writes,[])
 await address.fill("Neue Strasse")
 const option=evt.getByRole("option")
 await option.waitFor()
 assert.deepEqual(writes,[["Neue Strasse","de"]])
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
 await home.fill("Neue Wohnung")
 await profile.getByRole("option").tap()
 assert.equal(await value(profile,"address"),"Fixture street 3, 1000")
 console.log("German touch and keyboard location lookup, no saved address leak, venue retained, manual fallback and event template persistence: OK")
}finally{
 await browser?.close()
 await new Promise(resolve=>server.close(resolve))
}
