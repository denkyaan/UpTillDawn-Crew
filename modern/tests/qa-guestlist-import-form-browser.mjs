/** Real guestlist upload form and Worker parser. Synthetic signed RPC boundary only. */
import assert from "node:assert/strict"
import {createServer} from "node:http"
import {resolve} from "node:path"
import {build} from "esbuild"
import {chromium} from "playwright"
import {browserEvidencePlan} from "../tooling/chromium-source-evidence.mjs"
import {nativeGuestlistImport} from "../src/api/native-original-guestlist.ts"
const root=resolve(import.meta.dirname,"../.."),event="370dbffb-de3c-47b6-a400-f1ee2102be38"
const origin="http://127.0.0.1:39751"
const plan=browserEvidencePlan({root,fixture:"guestlist-import-form",tracked:["components/crew/guestlist-import-form.tsx"],bundleUrl:origin+"/fixture.js"})
const built=await build({...plan.buildOptions,stdin:{contents:`import React from "react";import {createRoot} from "react-dom/client";import {GuestlistImportForm} from "./components/crew/guestlist-import-form";createRoot(document.querySelector("#root")).render(React.createElement(GuestlistImportForm,{eventId:${JSON.stringify(event)}}))`,resolveDir:root,loader:"tsx"},alias:{"@":root},nodePaths:[resolve(root,"modern/node_modules")],jsx:"automatic",bundle:true,write:false,platform:"browser",logLevel:"silent"})
const submits=[],writes=[]
const evidence=plan.track(built.outputFiles),bundle=built.outputFiles.find(file=>!file.path.endsWith(".map"))
const server=createServer(async(req,res)=>{
 try{
  if(req.url==="/fixture.js"){
   res.setHeader("Content-Type","text/javascript; charset=utf-8");return res.end(bundle.contents)
  }
  if(req.url==="/api/guestlist/import"&&req.method==="POST"){
   const chunks=[];for await(const chunk of req)chunks.push(chunk)
   const headers=new Headers()
   for(const [name,value] of Object.entries(req.headers))if(typeof value==="string")headers.set(name,value)
   const request=new Request(origin+req.url,{method:"POST",headers,body:Buffer.concat(chunks)})
   submits.push(req.url)
   const response=await nativeGuestlistImport({rpc:async(name,args)=>{
    if(name==="upt_is_approved"||name==="upt_is_admin")return {data:true,error:null}
    assert.equal(name,"upt_guestlist_import");writes.push(args)
    return {data:{inserted:1},error:null}
   }},event,request)
   res.statusCode=response.status;res.setHeader("Content-Type","application/json; charset=utf-8");return res.end(await response.text())
  }
  const lang=new URL(req.url,origin).searchParams.get("lang")??"nl"
  assert.ok(["nl","fr","en","de"].includes(lang))
  res.setHeader("Content-Type","text/html; charset=utf-8")
  res.end(`<!doctype html><html lang="${lang}"><meta name="viewport" content="width=device-width, initial-scale=1"><div id="root"></div><script src="/fixture.js"></script>`)
 }catch(err){res.statusCode=500;res.end("fixture error");console.error(err)}
})
await new Promise(ok=>server.listen(39751,"127.0.0.1",ok))
const labels={nl:"Ongeldig CSV- of tekstbestand. Controleer de aanhalingstekens.",fr:"Fichier CSV ou texte invalide. Vérifiez les guillemets.",en:"Invalid CSV or text file. Check the quotation marks.",de:"Ungültige CSV- oder Textdatei. Prüfen Sie die Anführungszeichen."}
const offline={
 nl:"Je bent momenteel offline. Controleer je internetverbinding en probeer opnieuw.",
 fr:"Tu es hors ligne. Vérifie ta connexion Internet et réessaie.",
 en:"You are offline. Check your internet connection and try again.",
 de:"Du bist offline. Prüfe deine Internetverbindung und versuche es erneut.",
}
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH||undefined,args:["--no-sandbox"]})
 for(const [locale,feedback] of Object.entries(labels))for(const mobile of [false,true]){
  const context=await browser.newContext({locale,viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
  try{
   let offlineOnce=true
   await context.route("**/*",route=>{
    const url=new URL(route.request().url())
    if(url.origin!==origin)return route.abort("blockedbyclient")
    if(offlineOnce&&url.pathname==="/api/guestlist/import"){
     offlineOnce=false
     return route.abort("internetdisconnected")
    }
    return route.continue()
   })
   const page=await context.newPage()
   page.setDefaultTimeout(7000)
   const errors=[];page.on("pageerror",error=>errors.push(error.message))
   const view=origin+"/?lang="+locale
   await evidence?.start(page)
   await page.goto(view)
   const file=page.locator('input[type="file"]'),button=page.getByRole("button",{name:"DOCUMENT IMPORTEREN",exact:true}),startWrites=writes.length,startSubmits=submits.length
   await file.setInputFiles({name:"guestlist.csv",mimeType:"text/csv",buffer:Buffer.from('name,spots\nGood,2\n"unclosed,1')})
   await button.click()
   await page.getByText(offline[locale],{exact:true}).waitFor()
   assert.equal(writes.length,startWrites)
   assert.equal(submits.length,startSubmits)
   await file.setInputFiles({name:"guestlist.csv",mimeType:"text/csv",buffer:Buffer.from('name,spots\nGood,2\n"unclosed,1')})
   await button.click()
   await page.getByText(feedback,{exact:true}).waitFor()
   assert.equal(writes.length,startWrites)
   assert.equal(submits.length,startSubmits+1)
   await evidence?.finish(page)
   await file.setInputFiles({name:"guestlist.csv",mimeType:"text/csv",buffer:Buffer.from('name;spots;notes\r\n"DJ; Duo";2;"Quiet\r\nRoom"')})
   const reload=page.waitForNavigation()
   await button.click()
   await reload
   assert.equal(page.url(),view)
   assert.equal(submits.length,startSubmits+2)
   assert.deepEqual(writes.slice(startWrites),[{p_event:event,p_source_document:"guestlist.csv",p_entries:[{
    name:"DJ; Duo",type:"guest",spots:"2",notes:"Quiet\r\nRoom",drinks:"",hospitality_notes:"",
   }]}])
   assert.deepEqual(errors,[])
   console.log("PASS Main guestlist import form",locale,mobile?"mobile":"desktop")
  }finally{await context.close()}
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(ok=>server.close(ok))}
