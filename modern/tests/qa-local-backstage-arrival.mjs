/** Real backstage component, isolated arrival and connection fixtures. */
import assert from "node:assert/strict"
import {createServer} from "node:http"
import {resolve} from "node:path"
import {build} from "esbuild"
import {chromium} from "playwright"

const root=resolve(import.meta.dirname,"../..")
const eventId="370dbffb-de3c-47b6-a400-f1ee2102be38"
const otherEvent="370dbffb-de3c-47b6-a400-f1ee2102be39"
const first="1f210f60-5f8a-40b5-a86b-ccda3593be3f"
const second="2f210f60-5f8a-40b5-a86b-ccda3593be3f"
const artist=(id,name)=>({id,event_id:eventId,name,entry_type:"artist",spots_checked_in:0,is_active:true})
const checklist=id=>({guestlist_entry_id:id,event_id:eventId,drinks:null,hospitality_notes:null,drinks_ready:false,artist_received:false,drinks_ready_at:null,artist_received_at:null})
const initial=artist(first,"Fixture Artist"), another=artist(second,"Second Artist"), rows=[checklist(first)]
const mocks={
 "@/lib/actions/guestlist":'export async function setArtistHospitality(){throw Error("unexpected write")}',
 "@/lib/supabase/crew-client":`
  const client={
   rpc:()=>{throw Error("unexpected write")},
   from:table=>{
    const filters={},q={
     select:()=>q,eq:(key,value)=>{filters[key]=value;return q},abortSignal:()=>q,
     then(ok,fail){
      window.reads.push({table,filters})
      const scenario=window.readMode
      const data=table==="event_guestlist_entries"?window.snapshotArtists:window.snapshotRows
      let value={data,error:null,count:data.length}
      if(scenario==="down")value={data:null,error:{message:"HTTP 503"},count:null}
      if(scenario==="partial")value={data,error:null,count:data.length+1}
      if(scenario==="hold"){(window.releases??=[]).push(()=>ok(value));return}
      Promise.resolve(value).then(ok,fail)
     }
    }
    return q
   },
   channel:()=>({on(_type,filters,cb){window.handlers[filters.table]=cb;return this},subscribe(cb){
    window.connection=cb
    queueMicrotask(()=>cb?.("SUBSCRIBED"))
    return this
   }}),
   removeChannel:async()=>{},
  }
  export function createClient(){return client}
 `,
}
const fixture=await build({stdin:{contents:`
 import React from "react"
 import {createRoot} from "react-dom/client"
 import {BackstageArtistChecklist} from "./components/crew/backstage-artist-checklist"
 window.handlers={}
 window.reads=[]
 window.snapshotArtists=${JSON.stringify([initial])}
 window.snapshotRows=${JSON.stringify(rows)}
 createRoot(document.querySelector("#root")).render(React.createElement(BackstageArtistChecklist,{
  eventId:${JSON.stringify(eventId)},artists:window.snapshotArtists,initialRows:window.snapshotRows,canManageHospitality:false}))
`,resolveDir:root,loader:"tsx"},plugins:[{name:"fixture-rpcs",setup(plugin){
 plugin.onResolve({filter:/^@\/lib\/(actions\/guestlist|supabase\/crew-client)$/},args=>({path:args.path,namespace:"fixture"}))
 plugin.onLoad({filter:/.*/,namespace:"fixture"},args=>({contents:mocks[args.path],resolveDir:root,loader:"js"}))
}}],alias:{"@":root},nodePaths:[resolve(root,"modern/node_modules")],jsx:"automatic",bundle:true,write:false,platform:"browser",logLevel:"silent"})
const server=createServer((req,res)=>{
 if(req.url==="/fixture.js"){res.setHeader("Content-Type","text/javascript");res.end(fixture.outputFiles[0].contents)}
 else{res.setHeader("Content-Type","text/html");res.end('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><div id="root"></div><script src="/fixture.js"></script>')}
})
await new Promise(ok=>server.listen(0,"127.0.0.1",ok))
const origin=`http://127.0.0.1:${server.address().port}`
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH||undefined,args:["--no-sandbox"]})
 const labels={nl:"Artiestenstatus opnieuw ophalen",en:"Refresh artist status",fr:"Actualiser le statut des artistes",de:"Künstlerstatus aktualisieren"}
 for(const [locale,refresh] of Object.entries(labels))for(const mobile of [false,true]){
  const ctx=await browser.newContext({locale,viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
  try{
   await ctx.route("**/*",route=>new URL(route.request().url()).origin===origin?route.continue():route.abort("blockedbyclient"))
   const page=await ctx.newPage(),errors=[]
   page.setDefaultTimeout(5000);page.on("pageerror",error=>errors.push(error.message))
   await page.goto(origin)
   const card=(id=first)=>page.locator("article").filter({has:page.getByRole("heading",{name:id===first?"Fixture Artist":"Second Artist",exact:true})})
   const retry=()=>page.getByRole("button",{name:refresh,exact:true})
   const arrival=()=>card().locator("[data-artist-arrival]")
   const guest=(row,eventType="UPDATE")=>page.evaluate(({row,eventType})=>window.handlers.event_guestlist_entries?.({eventType,new:row,old:row}),{row,eventType})
   await card().waitFor()
   if(process.env.QA_BACKSTAGE_BEFORE==="1"){
    await guest({...initial,spots_checked_in:1})
    await card().getByText("Aangekomen bij inkom",{exact:true}).waitFor({timeout:1500})
    throw Error("baseline unexpectedly passed")
   }
   await retry().and(page.locator("button:not([disabled])")).waitFor()
   assert.equal(await arrival().getAttribute("data-artist-arrival"),"expected")
   const beforeRace=await page.evaluate(()=>window.reads.length)
   await page.evaluate(()=>{window.readMode="hold"})
   await retry().click()
   await page.waitForFunction(()=>window.releases?.length===2)
   const nowArrived={...initial,spots_checked_in:1}
   await guest(nowArrived)
   await page.evaluate(row=>{
    window.readMode="ok";window.snapshotArtists=[row]
    for(const release of window.releases.splice(0))release()
   },nowArrived)
   await retry().and(page.locator("button:not([disabled])")).waitFor()
   assert.equal(await arrival().getAttribute("data-artist-arrival"),"arrived",
     "a single live arrival during a successful snapshot must not leave the checklist unverified")
   assert.equal(await page.evaluate(()=>window.reads.length),beforeRace+4,'one reread, not a second click or a write')
   await guest(initial)
   await guest({...initial,event_id:otherEvent,spots_checked_in:1})
   assert.equal(await arrival().getAttribute("data-artist-arrival"),"expected")
   await guest({...initial,spots_checked_in:1})
   await card().locator('[data-artist-arrival="arrived"]').waitFor()
   await guest(another,"INSERT")
   await card(second).waitFor()
   assert.equal(await card(second).locator("input").count(),0)
   await page.evaluate(row=>window.handlers.artist_backstage_checklists({eventType:"INSERT",new:row}),checklist(second))
   await card(second).locator("input").first().waitFor()
   await guest({...another,is_active:false})
   await card(second).waitFor({state:"detached"})
   await page.evaluate(()=>{window.readMode="down";window.connection("CHANNEL_ERROR")})
   await card().locator('[data-artist-arrival="unknown"]').waitFor()
   await retry().click()
   await retry().and(page.locator("button:not([disabled])")).waitFor()
   assert.equal(await arrival().getAttribute("data-artist-arrival"),"unknown")
   await page.evaluate(()=>{window.readMode="partial"})
   await retry().click()
   await retry().and(page.locator("button:not([disabled])")).waitFor()
   assert.equal(await arrival().getAttribute("data-artist-arrival"),"unknown")
   await page.evaluate(row=>{window.readMode="ok";window.snapshotArtists=[row];window.connection("SUBSCRIBED")},initial)
   await card().locator('[data-artist-arrival="expected"]').waitFor()
   const beforeRepeated=await page.evaluate(()=>window.reads.length)
   await page.evaluate(()=>{window.readMode="hold";window.releases=[]})
   await retry().click()
   for(const count of [1,2]){
    await page.waitForFunction(()=>window.releases?.length===2)
    const update={...initial,spots_checked_in:count}
    await guest(update)
    await page.evaluate(row=>{
     window.snapshotArtists=[row]
     for(const release of window.releases.splice(0))release()
    },update)
   }
   await retry().and(page.locator("button:not([disabled])")).waitFor()
   assert.equal(await arrival().getAttribute("data-artist-arrival"),"unknown",'contended retry never asserts stale arrival')
   assert.equal(await page.evaluate(()=>window.reads.length),beforeRepeated+4,'continuous arrivals never create a retry loop')
   await page.evaluate(()=>{window.readMode="ok"})
   await retry().click()
   await card().locator('[data-artist-arrival="arrived"]').waitFor()
   const reads=await page.evaluate(()=>window.reads)
   assert.ok(reads.length>=8)
   assert.ok(reads.every(r=>r.filters.event_id===eventId))
   assert.ok(reads.filter(r=>r.table==="event_guestlist_entries").every(r=>r.filters.is_active===true&&r.filters.entry_type==="artist"))
   assert.deepEqual(errors,[])
   console.log("PASS backstage arrival, missed feed, partial read, same-event recovery:",locale,mobile?"mobile":"desktop")
  }finally{await ctx.close()}
 }
}finally{await browser?.close();await new Promise(r=>server.close(r))}
