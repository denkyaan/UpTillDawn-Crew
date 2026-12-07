/** Disposable UI test for the original QR attendance panel and QR resource page. */
import assert from "node:assert/strict"
import {createServer} from "node:http"
import {resolve} from "node:path"
import {build} from "esbuild"
import {chromium} from "playwright"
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
   if(name==="upt_confirm_shift"||name==="upt_acknowledge_briefing"){window.confirmed=true;return {data:true,error:null}}
   if(name!=="upt_qr_request")throw Error("unexpected rpc")
   if(scenario()==="malformed"&&window.calls.length===1)return {data:{action:"confirm_required",kind:"shift",items:[]},error:null}
   if(scenario()==="unavailable"&&window.calls.length===1)throw Error("network error")
   if(["outside","malformed","unavailable"].includes(scenario()))return {data:{action:"outside_window",next_start:null},error:null}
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
  const client={rpc:(name,args)=>({abortSignal:()=>rpc(name,args)})}
  export function createClient(){return client}
 `,
 "@/lib/supabase/crew-server":`
  export async function createClient(){return {
   auth:{getUser:async()=>({data:{user:location.search==="?anon"?null:{id:"fixture-user"}}})},
   rpc:async(name,args)=>{
    window.calls.push({name,args})
    if(location.search==="?missing")return {data:null,error:null}
    return {data:{route:"/inventory"},error:null}
   }
  }}
 `
}
const fixture=await build({stdin:{contents:`
 import React from "react"
 import {createRoot} from "react-dom/client"
 import Attendance from "./components/crew/qr-shift-request"
 import ResourcePage from "./app/q/[code]/page"
 window.calls=[]
 if(location.pathname==="/qr")createRoot(document.querySelector("#root")).render(React.createElement(Attendance))
 else ResourcePage({params:Promise.resolve({code:"crew-fixture-inventory"})}).catch(error=>{
  document.querySelector("#root").textContent=error.to??"unexpected_error"
 })
`,resolveDir:root,loader:"tsx"},plugins:[{name:"fixture-rpcs",setup(plugin){
 plugin.onResolve({filter:/^(next\/(link|navigation)|@\/lib\/supabase\/crew-(client|server))$/},args=>({path:args.path,namespace:"fixture"}))
 plugin.onLoad({filter:/.*/,namespace:"fixture"},args=>({contents:mocks[args.path],resolveDir:root,loader:"js"}))
}}],alias:{"@":root},nodePaths:[resolve(root,"modern/node_modules")],jsx:"automatic",bundle:true,write:false,platform:"browser",logLevel:"silent"})
const server=createServer((req,res)=>{
 if(req.url==="/fixture.js"){res.setHeader("Content-Type","text/javascript");res.end(fixture.outputFiles[0].contents)}
 else{res.setHeader("Content-Type","text/html");res.end('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><div id="root"></div><script src="/fixture.js"></script>')}
})
await new Promise((ok,fail)=>{server.once("error",fail);server.listen(0,"127.0.0.1",ok)})
const origin=`http://127.0.0.1:${server.address().port}`
let browser
try{
 browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH||undefined,args:["--no-sandbox"]})
 const words={
  nl:{main:"Mijn werkuren",outside:"Geen aanvraag mogelijk",retry:"Status opnieuw ophalen",pending:"Aanvraag in behandeling",sent:"Aanvraag verzonden",link:"Mijn werkuren openen"},
  en:{main:"My work hours",outside:"No request available",retry:"Check status again",pending:"Request awaiting review",sent:"Request sent",link:"Open my work hours"},
  fr:{main:"Mes heures de travail",outside:"Aucune demande possible",retry:"Vérifier à nouveau le statut",pending:"Demande en cours d’examen",sent:"Demande envoyée",link:"Ouvrir mes heures de travail"},
  de:{main:"Meine Arbeitszeiten",outside:"Keine Anfrage möglich",retry:"Status erneut prüfen",pending:"Anfrage wird geprüft",sent:"Anfrage gesendet",link:"Meine Arbeitszeiten öffnen"},
 }
 const shift="c7710611-3244-4a2d-900f-05e51a651785"
 for(const [language,t] of Object.entries(words))for(const {name,...options} of [{name:"desktop",viewport:{width:1280,height:900}},{name:"mobile",viewport:{width:390,height:844},isMobile:true,hasTouch:true}]){
  const ctx=await browser.newContext({...options,locale:language+"-BE"})
  await ctx.route("**/*",route=>new URL(route.request().url()).origin===origin?route.continue():route.abort("blockedbyclient"))
  const page=await ctx.newPage(),errors=[]
  page.setDefaultTimeout(5000);page.on("pageerror",error=>errors.push(error.message))
  const calls=()=>page.evaluate(()=>window.calls)
  const button=(action)=>page.locator(`[data-action="${action}"]`)
  const retry=()=>page.getByRole("button",{name:t.retry,exact:true})
  const heading=(name)=>page.getByRole("heading",{name,exact:true})
  const view=(name)=>page.goto(origin+"/qr?case="+name)
  const assertRead=(call)=>{
   assert.equal(call.name,"upt_qr_request")
   assert.equal(call.args?.p_contact_confirmed,undefined)
   assert.notEqual(call.args?.p_remote,true)
  }
  await view("outside")
  await heading(t.main).waitFor()
  await heading(t.outside).waitFor()
  assert.deepEqual(await calls(),[{name:"upt_qr_request",args:undefined}])
  for(const name of ["malformed","unavailable"]){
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
  await button("qr-remote-request").click()
  await heading(t.sent).waitFor()
  const normal=await calls()
  assert.deepEqual(normal.map(x=>x.name),["upt_qr_request","upt_confirm_shift","upt_qr_request","upt_qr_request","upt_qr_request"])
  assert.deepEqual(normal[1].args,{p_shift:shift})
  assert.equal(normal.at(-1).args.p_remote,true)
  assert.equal(normal.at(-1).args.p_contact_confirmed,false)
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
}finally{try{await browser?.close()}finally{server.close()}}
