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
  const client={rpc:async(name, args)=>{
   window.calls.push({name,args})
   if(name==="upt_confirm_shift"){window.confirmed=true;return {data:true,error:null}}
   if(name!=="upt_qr_request")throw Error("unexpected rpc")
   if(location.search==="?outside")return {data:{action:"outside_window"},error:null}
   if(!window.confirmed)return {data:{action:"confirm_required",kind:"shift",items:[{id:"fixture-shift",title:"Inkom",link:"/shifts"}]},error:null}
   if(args?.p_remote===true)return {data:{action:"requested",kind:"start",reviewer:"admin"},error:null}
   if(args?.p_contact_confirmed===false)return {data:{action:"remote_required",no_responsible:true},error:null}
   return {data:{action:"contact",kind:"start"},error:null}
  }}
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
 for(const {name,...options} of [{name:"desktop",viewport:{width:1280,height:900}},{name:"mobile",viewport:{width:390,height:844},isMobile:true,hasTouch:true}]){
  const ctx=await browser.newContext(options)
  await ctx.route("**/*",route=>new URL(route.request().url()).origin===origin?route.continue():route.abort("blockedbyclient"))
  const page=await ctx.newPage(),errors=[]
  page.setDefaultTimeout(5000);page.on("pageerror",error=>errors.push(error.message))
  await page.goto(origin+"/qr?outside")
  await page.getByRole("heading",{name:"Geen aanvraag mogelijk"}).waitFor()
  assert.deepEqual(await page.evaluate(()=>window.calls),[{name:"upt_qr_request",args:undefined}])
  await page.goto(origin+"/qr")
  await page.getByRole("button",{name:"BEVESTIGEN"}).click()
  await page.getByRole("button",{name:"NEE"}).click()
  await page.getByRole("button",{name:"REMOTE AANVRAAG"}).click()
  await page.getByRole("heading",{name:"Aanvraag verzonden"}).waitFor()
  const calls=await page.evaluate(()=>window.calls)
  assert.deepEqual(calls.map(x=>x.name),["upt_qr_request","upt_confirm_shift","upt_qr_request","upt_qr_request","upt_qr_request"])
  assert.deepEqual(calls[1].args,{p_shift:"fixture-shift"})
  assert.equal(calls.at(-1).args.p_remote,true)
  assert.equal(calls.at(-1).args.p_contact_confirmed,false)
  for(const [suffix,redirect,expectedCalls] of [
   ["","/inventory",[{name:"upt_resolve_qr_resource",args:{p_code:"crew-fixture-inventory"}}]],
   ["?missing","/qr",[{name:"upt_resolve_qr_resource",args:{p_code:"crew-fixture-inventory"}}]],
   ["?anon","/login?next=/q/crew-fixture-inventory",[]]
  ]){
   await page.goto(origin+"/q/crew-fixture-inventory"+suffix)
   await page.getByText(redirect,{exact:true}).waitFor()
   assert.deepEqual(await page.evaluate(()=>window.calls),expectedCalls)
  }
  assert.deepEqual(errors,[])
  await ctx.close()
  console.log("PASS local QR attendance and resource links:",name)
 }
}finally{try{await browser?.close()}finally{server.close()}}
