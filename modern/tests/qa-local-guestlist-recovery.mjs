/** Real entrance component, disposable fake RPC/Realtime boundary only. */
import assert from "node:assert/strict"
import {createServer} from "node:http"
import {resolve} from "node:path"
import {build} from "esbuild"
import {chromium} from "playwright"
import {browserEvidencePlan} from "../tooling/chromium-source-evidence.mjs"

const root=resolve(import.meta.dirname,"../..")
const eventId="370dbffb-de3c-47b6-a400-f1ee2102be38"
const otherEvent="370dbffb-de3c-47b6-a400-f1ee2102be39"
const first="1f210f60-5f8a-40b5-a86b-ccda3593be3f"
const second="2f210f60-5f8a-40b5-a86b-ccda3593be3f"
const rows=[first,second].map((id,i)=>({
 id,event_id:eventId,name:i?"Other Fixture":"Guest Fixture",entry_type:"guest",spots_total:3,spots_checked_in:0,
 notes:null,source:"manual",source_document_name:null,last_checked_in_at:null,arrival_notified_at:null,is_active:true,
}))
const mocks={
 "@/lib/actions/guestlist":'export async function removeGuestlistEntry(){throw Error("unexpected")}export async function updateGuestlistEntry(){throw Error("unexpected")}',
 "@/lib/supabase/crew-client":`
  const attr=(k)=>document.documentElement.dataset[k]
  const client={
   rpc:(_name,args)=>({abortSignal:()=>Promise.resolve().then(()=>write(args)),then(ok,fail){return write(args).then(ok,fail)}}),
   from:(table)=>{
    if(table!=="event_guestlist_entries")throw Error("unexpected")
    const filters={},q={select:()=>q,eq:(key,value)=>{filters[key]=value;return q},abortSignal:()=>q,
     maybeSingle:async()=>{
      window.calls.push({kind:"read",filters})
      if(attr("read")==="down")return {data:null,error:{message:"HTTP 503"}}
      let data=window.rows.find(row=>row.id===filters.id)
      if(attr("read")==="wrong")data={...data,event_id:${JSON.stringify(otherEvent)}}
      return {data,error:null}
     }}
    return q
   },
   channel:()=>({on(_type,_filters,cb){window.deliver=cb;return this},subscribe(){return this}}),
   removeChannel:async()=>{},
  }
  async function write(args){
   window.calls.push({kind:"write",args})
   const row=window.rows.find(x=>x.id===args.p_entry)
   if(attr("scenario")==="rejected")return {data:null,error:{message:"HTTP 503"}}
   row.spots_checked_in+=args.p_delta
   row.last_checked_in_at="2026-12-07T06:00:00Z"
   if(attr("scenario")==="lost"||args.p_delta===-1)return {data:null,error:{message:"HTTP 503"}}
   if(attr("scenario")==="malformed")return {data:{},error:null}
   if(attr("scenario")==="realtime"){
    const checked=row.spots_checked_in
    row.spots_checked_in++
    window.deliver({eventType:"UPDATE",new:{...row}})
    await new Promise(r=>setTimeout(r,40))
    return {data:{checkedIn:checked,spotsTotal:row.spots_total},error:null}
   }
   return {data:{checkedIn:row.spots_checked_in,spotsTotal:row.spots_total},error:null}
  }
  export function createClient(){return client}
 `,
}
const compile=options=>build({...options,stdin:{contents:`
 import React from "react"
 import {createRoot} from "react-dom/client"
 import {GuestlistEntranceClient} from "./components/crew/guestlist-entrance-client"
 window.calls=[]
 const initialEntries=${JSON.stringify(rows)}
 window.rows=structuredClone(initialEntries)
 createRoot(document.querySelector("#root")).render(React.createElement(GuestlistEntranceClient,{eventId:${JSON.stringify(eventId)},initialEntries,canCheckIn:true,canManage:new URL(location.href).searchParams.has("manage")}))
`,resolveDir:root,loader:"tsx"},plugins:[{name:"fixture-rpcs",setup(plugin){
 plugin.onResolve({filter:/^@\/lib\/(actions\/guestlist|supabase\/crew-client)$/},args=>({path:args.path,namespace:"fixture"}))
 plugin.onLoad({filter:/.*/,namespace:"fixture"},args=>({contents:mocks[args.path],resolveDir:root,loader:"js"}))
}}],alias:{"@":root},nodePaths:[resolve(root,"modern/node_modules")],jsx:"automatic",bundle:true,write:false,platform:"browser",logLevel:"silent"})
let bundle
const server=createServer((req,res)=>{
 if(req.url==="/fixture.js"){res.setHeader("Content-Type","text/javascript; charset=utf-8");res.end(bundle.contents)}
 else{
  const scenario=new URL(req.url,"http://127.0.0.1").searchParams.get("scenario")
  assert.ok(["lost","malformed","realtime","rejected","normal"].includes(scenario))
  res.setHeader("Content-Type","text/html")
  res.end(`<!doctype html><html data-scenario="${scenario}"><meta name="viewport" content="width=device-width, initial-scale=1"><div id="root"></div><script src="/fixture.js"></script>`)
 }
})
await new Promise(ok=>server.listen(0,"127.0.0.1",ok))
const origin=`http://127.0.0.1:${server.address().port}`
let browser
try{
 const evidencePlan=browserEvidencePlan({root,fixture:"guestlist-uncertain-count-recovery",
  tracked:["components/crew/guestlist-entrance-client.tsx"],bundleUrl:origin+"/fixture.js"})
 const {outputFiles}=await compile(evidencePlan.buildOptions)
 bundle=outputFiles.find(file=>!file.path.endsWith(".map"))
 const evidence=evidencePlan.track(outputFiles)
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH||undefined,args:["--no-sandbox"]})
 const labels={
  nl:["Status opnieuw ophalen","Aantal gecontroleerd, knoppen vrijgeven"],
  en:["Refresh guest status","Count checked, enable controls"],
  fr:["Actualiser le statut","Compteur vérifié, réactiver les commandes"],
  de:["Gästestatus aktualisieren","Zähler geprüft, Bedienelemente freigeben"],
 }
 for(const [locale,[refresh,release]] of Object.entries(labels))for(const mobile of [false,true]){
  const ctx=await browser.newContext({locale,viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
  try{
   await ctx.route("**/*",route=>new URL(route.request().url()).origin===origin?route.continue():route.abort("blockedbyclient"))
   const page=await ctx.newPage(),errors=[]
   page.setDefaultTimeout(5000);page.on("pageerror",error=>errors.push(error.message))
   let recording=false
   const visit=async path=>{
    if(recording)await evidence.finish(page)
    if(evidence){await evidence.start(page);recording=true}
    await page.goto(origin+path)
   }
   const view=scenario=>visit("/?scenario="+scenario)
   const card=(id=first)=>page.locator("#artist-"+id)
   const plus=(id=first)=>card(id).locator('[data-action="guestlist-check-in"]')
   const retry=()=>card().getByRole("button",{name:refresh,exact:true})
   const acknowledge=()=>card().getByRole("button",{name:release,exact:true})
   const count=number=>card().getByText(number+"/3",{exact:true})
   const calls=()=>page.evaluate(()=>window.calls)
   const readMode=mode=>page.evaluate(value=>{document.documentElement.dataset.read=value},mode)
   await view("normal")
   await count(0).waitFor()
   await page.waitForFunction(()=>typeof window.deliver==='function')
   await page.evaluate(id=>new Promise(resolve=>{
    const row=window.rows.find(item=>item.id===id)
    const {name,...partial}=row
    window.deliver({eventType:"UPDATE",new:{...partial,spots_checked_in:1}})
    requestAnimationFrame(()=>requestAnimationFrame(resolve))
   }),first)
   assert.equal(await card().getByText("Guest Fixture",{exact:true}).count(),1)
   await count(0).waitFor()
   assert.equal(errors.length,0)
   await page.evaluate(id=>{
    const row=window.rows.find(item=>item.id===id)
    window.deliver({eventType:"UPDATE",new:{...row,spots_checked_in:1}})
   },first)
   await count(1).waitFor()
   assert.deepEqual(await calls(),[])
   for(const scenario of ["lost","malformed","rejected"]){
    await view(scenario)
    await plus().click()
    if(process.env.QA_GUESTLIST_BEFORE==="1"){
     assert.equal(await plus().isDisabled(),true,"an uncertain write left the same Plus button enabled")
     throw Error("baseline unexpectedly passed")
    }
    await retry().waitFor()
    assert.equal(await plus().isDisabled(),true)
    assert.equal(await acknowledge().count(),0)
    assert.equal(await plus(second).isEnabled(),true)
    await count(0).waitFor()
    await readMode("wrong")
    await retry().click()
    await retry().and(card().locator("button:not([disabled])")).waitFor()
    assert.equal(await plus().isDisabled(),true)
    await count(0).waitFor()
    await readMode("ready")
    await retry().click()
    if(scenario==="rejected"){
     await retry().and(card().locator("button:not([disabled])")).waitFor()
     assert.equal(await plus().isDisabled(),true)
     await count(0).waitFor()
     await acknowledge().waitFor({timeout:1500})
     await page.evaluate(id=>{
      const row=window.rows.find(item=>item.id===id)
      row.spots_checked_in=2
      window.deliver({eventType:"UPDATE",new:{...row}})
     },first)
     await count(2).waitFor()
     assert.equal(await acknowledge().count(),0,'An older review must not outlive a new observation')
     assert.equal(await plus().isDisabled(),true)
     await retry().click()
     await acknowledge().click()
     assert.equal(await plus().isEnabled(),true)
     await count(2).waitFor()
    }else{
     await count(1).waitFor()
     assert.equal(await plus().isEnabled(),true)
    }
    assert.deepEqual(await calls(),[
     {kind:"write",args:{p_entry:first,p_delta:1}},
     ...Array.from({length:scenario==="rejected"?3:2},()=>({kind:"read",filters:{id:first,event_id:eventId,is_active:true}})),
    ])
   }
   await view("realtime")
   await plus().click()
   await count(2).waitFor()
   await plus().and(card().locator("button:not([disabled])")).waitFor()
   await count(2).waitFor()
   assert.equal((await calls()).length,1)
   await view("normal")
   await plus().waitFor()
   await plus().evaluate(el=>{el.click();el.click()})
   await count(1).waitFor()
   assert.equal((await calls()).length,1)
   const minus=card().locator('[data-action="guestlist-check-out"]')
   await minus.click()
   await retry().waitFor()
   assert.equal(await minus.isDisabled(),true)
   await count(1).waitFor()
   await retry().click()
   await count(0).waitFor()
   assert.deepEqual((await calls()).map(x=>[x.kind,x.args?.p_delta]),[["write",1],["write",-1],["read",undefined]])
   const formLabels={
    nl:["Gastnaam","Type gast","Aantal plaatsen","Notitie (optioneel)","Zoek in de gastenlijst"],
    fr:["Nom de l’invité","Type d’invité","Nombre de places","Note (facultative)","Rechercher dans la liste des invités"],
    en:["Guest name","Guest type","Number of places","Note (optional)","Search the guest list"],
    de:["Gastname","Gasttyp","Anzahl der Plätze","Notiz (optional)","Gästeliste durchsuchen"],
   }[locale]
   await visit("/?scenario=normal&manage=1")
   await card().locator("summary").click()
   await page.getByRole("textbox",{name:formLabels[4],exact:true}).waitFor({timeout:1500})
   for(const name of formLabels.slice(0,4))await card().getByLabel(name,{exact:true}).waitFor({timeout:1500})
   assert.deepEqual(await calls(),[])
   assert.deepEqual(errors,[])
   await evidence?.finish(page)
   console.log("PASS guestlist response loss, malformed success, unconfirmed, concurrent realtime, double click:",locale,mobile?"mobile":"desktop")
  }finally{await ctx.close()}
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
