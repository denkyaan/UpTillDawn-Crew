/** Disposable UI test for the original QR attendance panel and QR resource page. */
import assert from "node:assert/strict"
import {createServer} from "node:http"
import {resolve} from "node:path"
import {build} from "esbuild"
import {chromium} from "playwright"
import {qrAttendanceCopy} from "../../lib/qr-attendance-copy.ts"
import {browserEvidencePlan} from "../tooling/chromium-source-evidence.mjs"
const root=resolve(import.meta.dirname,"../..")
const mocks={
 "next/link":'import React from "react";export default function Link(props){return React.createElement("a",props)}',
 "next/navigation":'export function redirect(to){throw Object.assign(Error("fixture_redirect"),{to})}',
 "@/lib/supabase/crew-client":`
  const shift="c7710611-3244-4a2d-900f-05e51a651785"
  const id="c7710611-3244-4a2d-900f-05e51a651786"
  const scenario=()=>new URLSearchParams(location.search).get("case")??"normal"
  const rpc=async(name,args)=>{
   window.calls.push({name,args})
   if(name==="upt_confirm_shift"||name==="upt_acknowledge_briefing"){window.confirmed=true;return {status:204,data:null,error:null}}
   if(name!=="upt_qr_request")throw Error("unexpected rpc")
   if(scenario()==="missing-next"&&window.calls.length===1)return {data:{action:"outside_window"},error:null}
   if(scenario()==="malformed"&&window.calls.length===1)return {data:{action:"confirm_required",kind:"shift",items:[]},error:null}
   if(scenario()==="unavailable"&&window.calls.length===1)throw Error("network error")
   if(scenario()==="outside-winter")return {data:{action:"outside_window",next_start:"2026-12-19T23:30:00Z"},error:null}
   if(scenario()==="outside-summer")return {data:{action:"outside_window",next_start:"2026-07-14T22:30:00Z"},error:null}
   if(["outside","malformed","unavailable","missing-next"].includes(scenario()))return {data:{action:"outside_window",next_start:null},error:null}
   if(scenario()==="remote-stop"){
    if(window.requested)return {data:{action:"pending",kind:"stop",request_id:id},error:null}
    if(args?.p_remote===true){
     window.requested=true
     return {data:{action:"requested",kind:"stop",request_id:id,reviewer:"admin"},error:null}
    }
    return {data:{action:"remote_required",kind:"stop",shift_id:null,reviewer:"admin",no_responsible:true},error:null}
   }
   if(scenario()==="early"){
    if(!args?.p_early_reason)return {data:{action:"early_reason_required",shift_id:shift},error:null}
    return {data:{action:"contact",kind:"start",shift_id:shift},error:null}
   }
   if(scenario()==="briefing"){
    if(!window.confirmed)return {data:{action:"confirm_required",kind:"briefings",event_id:shift,count:1,items:[{id,title:"Soundcheck",link:"/briefings"}]},error:null}
    return {data:{action:"contact",kind:"start",shift_id:shift},error:null}
   }
   if(scenario()==="lost"||scenario()==="unproved"){
    if(args?.p_contact_confirmed===true){
     window.requested=true
     return {data:null,error:{message:"HTTP 503"}}
    }
    if(window.requested&&scenario()==="lost")return {data:{action:"pending",kind:"stop",request_id:id},error:null}
    return {data:{action:"contact",kind:"stop",shift_id:shift},error:null}
   }
   if(!window.confirmed)return {data:{action:"confirm_required",kind:"shift",shift_id:shift,items:[{id:shift,title:"Toegewezen shift",link:"/shifts"}]},error:null}
   if(args?.p_remote===true)return {data:{action:"requested",kind:"start",request_id:id,reviewer:"admin",early:false},error:null}
   if(args?.p_contact_confirmed===false)return {data:{action:"remote_required",kind:"start",shift_id:shift,reviewer:"responsible"},error:null}
   return {data:{action:"contact",kind:"start",shift_id:shift},error:null}
  }
  const client={rpc:(name,args)=>{const request={retry:()=>request,abortSignal:()=>rpc(name,args)};return request}}
  export function createClient(){return client}
 `,
 "@/lib/server-locale":'export async function requestUiLocale(){return new URLSearchParams(location.search).get("locale")??"nl"}',
 "@/lib/supabase/crew-server":`
  export async function createClient(){
   const mode=new URLSearchParams(location.search).get("mode")
   return {
    auth:{getUser:async()=>{
     if(mode==="session-outage")return {data:{user:null},error:{status:503}}
     return {data:{user:location.search==="?anon"||mode==="anonymous"?null:{id:"fixture-user"}}}
    }},
    rpc(name,args){
     window.calls.push({name,args})
     if(name==="upt_current_profile")return {abortSignal:async()=>mode==="profile-outage"?{data:null,error:{code:"offline"}}:
      {data:[{id:"fixture-user",approved:mode!=="unapproved",account_blocked:false}],error:null}}
     return {abortSignal:async()=>{
      if(mode==="resource-outage")return {data:null,error:{code:"offline"}}
      if(location.search==="?missing")return {data:null,error:null}
      return {data:{route:"/inventory"},error:null}
     }}
    }
   }
  }
 `
}
let javascript
const server=createServer((req,res)=>{
 if(req.url==="/fixture.js"){res.setHeader("Content-Type","text/javascript; charset=utf-8");res.end(javascript)}
 else{res.setHeader("Content-Type","text/html; charset=utf-8");res.end('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><div id="root"></div><script src="/fixture.js"></script>')}
})
await new Promise((ok,fail)=>{server.once("error",fail);server.listen(0,"127.0.0.1",ok)})
const origin=`http://127.0.0.1:${server.address().port}`
let browser
try{
 const plan=browserEvidencePlan({root,fixture:"qr-attendance-status",tracked:["components/crew/qr-shift-request.tsx","lib/qr-attendance-copy.ts","lib/qr-attendance-status.ts"],bundleUrl:origin+"/fixture.js"})
 const fixture=await build({...plan.buildOptions,absWorkingDir:root,stdin:{contents:`
 import React from "react"
 import {createRoot} from "react-dom/client"
 import Attendance from "./components/crew/qr-shift-request"
 import ResourcePage from "./app/q/[code]/page"
 import QrEntryPage from "./app/qr/page"
 window.calls=[]
 if(location.pathname==="/qr")createRoot(document.querySelector("#root")).render(React.createElement(Attendance))
 else if(location.pathname==="/entry")QrEntryPage().then(element=>createRoot(document.querySelector("#root")).render(element)).catch(error=>{
  document.querySelector("#root").textContent=error.to??"unexpected_error"
 })
 else ResourcePage({params:Promise.resolve({code:"crew-fixture-inventory"})}).then(element=>createRoot(document.querySelector("#root")).render(element)).catch(error=>{
  document.querySelector("#root").textContent=error.to??"unexpected_error"
 })
`,resolveDir:root,loader:"tsx"},plugins:[{name:"fixture-rpcs",setup(plugin){
 plugin.onResolve({filter:/^(next\/(link|navigation)|@\/lib\/supabase\/crew-(client|server)|@\/lib\/server-locale)$/},args=>({path:args.path,namespace:"fixture"}))
 plugin.onLoad({filter:/.*/,namespace:"fixture"},args=>({contents:mocks[args.path],resolveDir:root,loader:"js"}))
}}],alias:{"@":root},nodePaths:[resolve(root,"modern/node_modules")],jsx:"automatic",bundle:true,write:false,platform:"browser",logLevel:"silent"})
 javascript=fixture.outputFiles.find(file=>!file.path.endsWith(".map")).contents
 const evidence=plan.track(fixture.outputFiles)
 browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH||process.env.CHROMIUM_PATH||undefined,args:["--no-sandbox"]})
 const words={
  nl:{main:"Mijn werkuren",outside:"Geen aanvraag mogelijk",retry:"Status opnieuw ophalen",pending:"Aanvraag in behandeling",sent:"Aanvraag verzonden",link:"Mijn werkuren openen"},
  en:{main:"My work hours",outside:"No request available",retry:"Check status again",pending:"Request awaiting review",sent:"Request sent",link:"Open my work hours"},
  fr:{main:"Mes heures de travail",outside:"Aucune demande possible",retry:"Vérifier à nouveau le statut",pending:"Demande en cours d’examen",sent:"Demande envoyée",link:"Ouvrir mes heures de travail"},
  de:{main:"Meine Arbeitszeiten",outside:"Keine Anfrage möglich",retry:"Status erneut prüfen",pending:"Anfrage wird geprüft",sent:"Anfrage gesendet",link:"Meine Arbeitszeiten öffnen"},
 }
 const shift="c7710611-3244-4a2d-900f-05e51a651785"
 const regional={nl:"nl-BE",fr:"fr-BE",en:"en-GB",de:"de-DE"}
 for(const [language,t] of Object.entries(words))for(const {name,...options} of [{name:"desktop",viewport:{width:1280,height:900}},{name:"mobile",viewport:{width:390,height:844},isMobile:true,hasTouch:true}]){
  const ctx=await browser.newContext({...options,locale:language+"-BE",timezoneId:name==="mobile"?"America/New_York":"UTC"})
  await ctx.route("**/*",route=>new URL(route.request().url()).origin===origin?route.continue():route.abort("blockedbyclient"))
  await ctx.addInitScript(()=>{
   window.locationAttempts=0
   Object.defineProperty(navigator,'geolocation',{configurable:true,value:{
    getCurrentPosition(_success,denied){window.locationAttempts++;denied?.({code:1,message:'Permission denied in local fixture'})},
    watchPosition(_success,denied){window.locationAttempts++;denied?.({code:1,message:'Permission denied in local fixture'});return 1},
    clearWatch(){},
   }})
  })
  const page=await ctx.newPage(),errors=[]
  page.setDefaultTimeout(5000);page.on("pageerror",error=>errors.push(error.message))
  const calls=()=>page.evaluate(()=>window.calls)
  const button=(action)=>page.locator(`[data-action="${action}"]`)
  const retry=()=>page.getByRole("button",{name:t.retry,exact:true})
  const heading=(name)=>page.getByRole("heading",{name,exact:true})
  const tap=target=>name==="mobile"?target.tap():target.click()
  // Browser precise coverage may lose a prior script when navigating.
  let tracking=false
  const capture=async()=>{if(tracking)await evidence?.finish(page)}
  const view=async name=>{await capture();await evidence?.start(page);tracking=true;await page.goto(origin+"/qr?case="+name)}
  const assertLocationUnused=async()=>assert.equal(await page.evaluate(()=>window.locationAttempts),0)

  const assertRead=(call)=>{
   assert.equal(call.name,"upt_qr_request")
   assert.equal(call.args?.p_contact_confirmed,undefined)
   assert.notEqual(call.args?.p_remote,true)
  }
  if(process.env.UPT_QR_RESOURCE_ONLY==="1"){
   for(const [mode,lookups] of [["session-outage",0],["resource-outage",1]]){
    const target=origin+"/q/crew-fixture-inventory?mode="+mode+"&locale="+language
    await page.goto(target)
    await page.getByRole("alert").getByText(qrAttendanceCopy[language].unavailable,{exact:true}).waitFor()
    const retry=page.getByRole("link",{name:t.retry,exact:true})
    assert.equal(await retry.getAttribute("href"),"/q/crew-fixture-inventory")
    assert.equal(page.url(),target)
    assert.equal((await calls()).length,lookups)
    await tap(retry)
    await page.getByText('/inventory',{exact:true}).waitFor()
    assert.deepEqual(await calls(),[{name:"upt_resolve_qr_resource",args:{p_code:"crew-fixture-inventory"}}])
   }
   assert.deepEqual(errors,[])
   await ctx.close()
   console.log("PASS scanned QR resource can be retried after temporary access or lookup failure",language,name)
   continue
  }
  const validateEntry=process.env.UPT_QR_ENTRY_ONLY==="1"
  if(validateEntry){
   for(const [mode,profileLookups] of [["session-outage",0],["profile-outage",1]]){
    const target=origin+"/entry?mode="+mode+"&locale="+language
    await page.goto(target)
    await page.getByRole("alert").getByText(qrAttendanceCopy[language].unavailable,{exact:true}).waitFor()
    assert.equal(await page.getByRole("link",{name:t.retry,exact:true}).getAttribute("href"),"/qr")
    assert.equal(page.url(),target)
    assert.equal((await calls()).length,profileLookups)
    assert.ok((await calls()).every(call=>call.name==="upt_current_profile"))
   }
   for(const [mode,destination] of [["anonymous","/login?next=/qr"],["unapproved","/unauthorized"]]){
    await page.goto(origin+"/entry?mode="+mode+"&locale="+language)
    await page.getByText(destination,{exact:true}).waitFor()
    assert.ok((await calls()).every(call=>call.name==="upt_current_profile"))
   }
   await page.goto(origin+"/entry?mode=approved&case=outside&locale="+language)
   await heading(t.outside).waitFor()
   assert.deepEqual((await calls()).map(call=>call.name),["upt_current_profile","upt_qr_request"])
   assert.deepEqual(errors,[])
   await ctx.close()
   console.log("PASS QR entry handles temporary access reads, normal denial and approved controls",language,name)
   continue
  }
  await view("outside")
  await heading(t.main).waitFor()
  await heading(t.outside).waitFor()
  assert.deepEqual(await calls(),[{name:"upt_qr_request",args:undefined}])
  for(const [scenario,instant] of [["outside-winter","2026-12-19T23:30:00Z"],["outside-summer","2026-07-14T22:30:00Z"]]){
   await view(scenario)
   await heading(t.outside).waitFor()
   const expected=await page.evaluate(([value,regional])=>new Intl.DateTimeFormat(regional,{
    dateStyle:"short",timeStyle:"medium",timeZone:"Europe/Brussels",
   }).format(new Date(value)),[instant,regional[language]])
   assert.match(expected,/00:30:00/,"both dates cross to the Belgian next day")
   const time=page.locator("time")
   await time.waitFor()
   assert.equal(await time.textContent(),expected)
   assert.equal(await time.getAttribute("datetime"),instant)
   assert.deepEqual(await calls(),[{name:"upt_qr_request",args:undefined}])
   await assertLocationUnused()
  }
  for(const name of ["malformed","unavailable","missing-next"]){
   await view(name)
   await retry().waitFor()
   assert.equal(await button("qr-confirm-shift").count(),0)
   await retry().click()
   await heading(t.outside).waitFor()
   const seen=await calls()
   assert.equal(seen.length,2)
   seen.forEach(assertRead)
  }
  await view("normal")
  await button("qr-confirm-shift").click()
  await button("qr-contact-no").click()
  await tap(button("qr-remote-request"))
  await heading(t.sent).waitFor()
  const normal=await calls()
  assert.deepEqual(normal.map(x=>x.name),["upt_qr_request","upt_confirm_shift","upt_qr_request","upt_qr_request","upt_qr_request"])
  assert.deepEqual(normal[1].args,{p_shift:shift})
  assert.equal(normal.at(-1).args.p_remote,true)
  assert.equal(normal.at(-1).args.p_contact_confirmed,false)
  assert.deepEqual(normal.at(-1).args,{p_remote:true,p_contact_confirmed:false,p_early_reason:undefined})
  await assertLocationUnused()
  await view("remote-stop")
  const local=qrAttendanceCopy[language]
  await page.getByText(local.remoteAdmin,{exact:true}).waitFor()
  await tap(button("qr-remote-request"))
  await heading(t.sent).waitFor()
  await page.getByText(local.byAdmin,{exact:true}).waitFor()
  await page.getByText(local.timer,{exact:true}).waitFor()
  assert.deepEqual((await calls())[1].args,{p_remote:true,p_contact_confirmed:false,p_early_reason:undefined})
  assert.equal((await calls()).length,2)
  await assertLocationUnused()
  await view("early")
  const reason=page.locator("#qr-early-reason")
  await reason.waitFor()
  assert.equal(await reason.getAttribute("aria-describedby"),"qr-early-hint")
  const continueButton=page.locator('section').getByRole("button")
  assert.equal(await continueButton.isDisabled(),true)
  await reason.fill("  Soundcheck  ")
  await continueButton.click()
  await button("qr-contact-yes").waitFor()
  const early=await calls()
  assert.equal(early.length,2)
  assert.equal(early[1].args.p_early_reason,"Soundcheck")
  early.forEach(assertRead)
  await view("briefing")
  await button("qr-confirm-briefings").waitFor()
  assert.equal(await page.locator('a[href="/briefings"]').count(),1)
  await button("qr-confirm-briefings").click()
  await button("qr-contact-yes").waitFor()
  const briefing=await calls()
  assert.equal(briefing.length,3)
  assertRead(briefing[0]);assertRead(briefing[2])
  assert.deepEqual(briefing[1],{name:"upt_acknowledge_briefing",args:{p_briefing:"c7710611-3244-4a2d-900f-05e51a651786"}})
  for(const name of ["lost","unproved"]){
   await view(name)
   // Dispatch two immediate trusted-path clicks to check the synchronous submit guard.
   await button("qr-contact-yes").waitFor()
   await button("qr-contact-yes").evaluate(el=>{el.click();el.click()})
   await retry().waitFor()
   assert.equal(await button("qr-contact-yes").count(),0)
   await retry().click()
   if(name==="lost")await heading(t.pending).waitFor()
   else{
    await retry().waitFor()
    assert.equal(await page.getByRole("link",{name:t.link,exact:true}).getAttribute("href"),"/operations")
    assert.equal(await button("qr-contact-yes").count(),0)
    assert.equal(await heading(t.sent).count(),0)
   }
   const seen=await calls()
   assert.equal(seen.length,3)
   assertRead(seen[0]);assertRead(seen[2])
   assert.equal(seen[1].args.p_contact_confirmed,true)
  }
  await capture()
  for(const [suffix,redirect,expectedCalls] of [
   ["","/inventory",[{name:"upt_resolve_qr_resource",args:{p_code:"crew-fixture-inventory"}}]],
   ["?missing","/qr",[{name:"upt_resolve_qr_resource",args:{p_code:"crew-fixture-inventory"}}]],
   ["?anon","/login?next=/q/crew-fixture-inventory",[]]
  ]){
   await page.goto(origin+"/q/crew-fixture-inventory"+suffix)
   await page.getByText(redirect,{exact:true}).waitFor()
   assert.deepEqual(await calls(),expectedCalls)
  }
  assert.deepEqual(errors,[])
  await ctx.close()
  console.log("PASS local QR attendance and resource links:",language,name)
 }
 evidence?.write()
}finally{try{await browser?.close()}finally{server.closeAllConnections();server.close()}}
