import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
import {createServer} from "node:http"
import {resolve} from "node:path"
import {build} from "esbuild"
import {chromium} from "playwright"
import {browserEvidencePlan} from "../tooling/chromium-source-evidence.mjs"
const root=resolve(import.meta.dirname,"../..")
const eventId="11111111-1111-4111-8111-111111111111",workplaceId="22222222-2222-4222-8222-222222222222"
const first="WEEZTIX_123456",second="WEEZTIX_654321"
const manualFirst="MANUAL_FIRST",manualNext="MANUAL_SECOND",manualThird="MANUAL_THIRD"
const matrices={
 "WEEZTIX_123456": [
  "00000000000000000000000000000",
  "00000000000000000000000000000",
  "00000000000000000000000000000",
  "00000000000000000000000000000",
  "00001111111011100011111110000",
  "00001000001010110010000010000",
  "00001011101001011010111010000",
  "00001011101011010010111010000",
  "00001011101001110010111010000",
  "00001000001000100010000010000",
  "00001111111010101011111110000",
  "00000000000011111000000000000",
  "00001011011101110010010110000",
  "00001101100010010110011000000",
  "00000101101101110101000110000",
  "00000011110100110100110010000",
  "00001111001010111111101100000",
  "00000000000011001011000110000",
  "00001111111010100001110000000",
  "00001000001010101000011010000",
  "00001011101001100100100100000",
  "00001011101010111100101100000",
  "00001011101011101010000000000",
  "00001000001001101010000010000",
  "00001111111010000011110000000",
  "00000000000000000000000000000",
  "00000000000000000000000000000",
  "00000000000000000000000000000",
  "00000000000000000000000000000"
 ],
 "WEEZTIX_654321": [
  "00000000000000000000000000000",
  "00000000000000000000000000000",
  "00000000000000000000000000000",
  "00000000000000000000000000000",
  "00001111111010100011111110000",
  "00001000001000101010000010000",
  "00001011101011010010111010000",
  "00001011101001010010111010000",
  "00001011101000011010111010000",
  "00001000001010000010000010000",
  "00001111111010101011111110000",
  "00000000000001010000000000000",
  "00001010001101011001001010000",
  "00000000100101111111010000000",
  "00001011101001011000101010000",
  "00001001110101101000010110000",
  "00000101111110111001011010000",
  "00000000000010011101010100000",
  "00001111111011011100101010000",
  "00001000001000111001010010000",
  "00001011101001111001001000000",
  "00001011101000111100001000000",
  "00001011101010111010110110000",
  "00001000001001000000010000000",
  "00001111111011101000101010000",
  "00000000000000000000000000000",
  "00000000000000000000000000000",
  "00000000000000000000000000000",
  "00000000000000000000000000000"
 ]
}
// Encoded static fixture: DEMO? is a QR code but not an entrance ticket.
const invalidMatrix=["00000000000000000000000000000", "00000000000000000000000000000", "00000000000000000000000000000", "00000000000000000000000000000", "00001111111001011011111110000", "00001000001001110010000010000", "00001011101011011010111010000", "00001011101001010010111010000", "00001011101000101010111010000", "00001000001000001010000010000", "00001111111010101011111110000", "00000000000011011000000000000", "00001110111111110110001000000", "00000011000001100010000100000", "00000101011101001000111110000", "00000011100001000010000100000", "00000011001001101010101110000", "00000000000011110101001100000", "00001111111011010111011110000", "00001000001011011101100000000", "00001011101010110111001110000", "00001011101000100011001100000", "00001011101011101000110010000", "00001000001010000010110100000", "00001111111010001011010110000", "00000000000000000000000000000", "00000000000000000000000000000", "00000000000000000000000000000", "00000000000000000000000000000"]
const nativeManual=process.env.UPT_WEEZTIX_MANUAL_ONLY==='native'
const scanPath=nativeManual?"/api/v1/tickets/weeztix/scan":"/api/weeztix/scan"
let bundle
const decoder=readFileSync(resolve(root,"public/vendor/jsqr-1.4.0.js"))
const server=createServer((req,res)=>{
 if(req.url==="/fixture.js"){res.setHeader("Content-Type","text/javascript");res.end(bundle.contents)}
 else if(req.url==="/vendor/jsqr-1.4.0.js"){res.setHeader("Content-Type","text/javascript");res.end(decoder)}
 else if(req.method==="POST"&&req.url===scanPath){
  req.resume()
  req.on("end",()=>{
   res.writeHead(200,{"Content-Type":"application/json"})
   res.write('{"ok":true,"code":"admitted"}')
   // Deliberately leave the transport open; a complete stream is required.
  })
 }
 else if(req.url==="/"||req.url.startsWith("/?locale=")){const locale=new URL(req.url,"http://127.0.0.1").searchParams.get("locale")||"en";res.setHeader("Content-Type","text/html");res.end('<!doctype html><html lang="'+locale+'"><meta name="viewport" content="width=device-width, initial-scale=1"><style>.hidden{display:none}video{width:100%;max-width:640px}</style><div id="root"></div><script src="/fixture.js"></script>')}
 else{res.statusCode=404;res.end()}
})
await new Promise((ok,fail)=>{server.once("error",fail);server.listen(0,"127.0.0.1",ok)})
const origin=`http://127.0.0.1:${server.address().port}`
const manualChanged={
 nl:'De controle hoort bij de vorige ticketcode. Controleer die ticketstatus vóór je opnieuw probeert.',
 en:'The check belongs to the previous ticket code. Check that ticket’s status before trying again.',
 fr:'La vérification concerne le code précédent. Vérifiez le statut de ce billet avant de réessayer.',
 de:'Die Prüfung gehört zum vorherigen Ticketcode. Prüfe dessen Status vor einem erneuten Versuch.',
}
const localized={
 nl:['Camera starten','Camera stoppen','TICKET GOEDGEKEURD · TOEGANG','TICKET GEWEIGERD · Niet opnieuw toelaten zonder controle.','Barcode handmatig invoeren','Controleer ticket','Voer een geldige Weeztix-ticketcode in.','Ticket online verifiëren…','Geen verbinding of antwoord van Weeztix. Geen toegang verlenen.','Ticket verwerkt, maar niet meer in beeld. Controleer de huidige ticketstatus.'],
 en:['Start camera','Stop camera','TICKET ACCEPTED · ADMIT','TICKET REJECTED · Do not admit without review.','Enter ticket barcode','Verify ticket','Enter a valid Weeztix barcode.','Verifying with Weeztix…','Weeztix could not verify this ticket. Do not admit.','Ticket processed but no longer in view. Check its current status.'],
 fr:['Démarrer la caméra','Arrêter la caméra','BILLET ACCEPTÉ · ENTRÉE','BILLET REFUSÉ · Vérification nécessaire.','Saisir le code manuellement','Vérifier le billet','Code billet Weeztix invalide.','Vérification en ligne…','Weeztix inaccessible. Ne pas autoriser l’entrée.','Billet traité, mais plus visible. Vérifiez son statut actuel.'],
 de:['Kamera starten','Kamera stoppen','TICKET GÜLTIG · EINLASS','TICKET ABGELEHNT · Nicht ohne Prüfung einlassen.','Ticketcode eingeben','Ticket prüfen','Ungültiger Weeztix-Ticketcode.','Onlineprüfung läuft…','Weeztix nicht erreichbar. Kein Einlass.','Ticket verarbeitet, aber nicht mehr im Bild. Prüfe den aktuellen Ticketstatus.'],
}
const cameraUnavailable={
 nl:'Camera niet beschikbaar. Voer de ticketcode handmatig in.',
 en:'Camera unavailable. Enter the code manually.',
 fr:'Caméra indisponible. Saisissez le code manuellement.',
 de:'Kamera nicht verfügbar. Code manuell eingeben.',
}
const before=process.env.UPT_WEEZTIX_CAMERA_BEFORE==='1'
const manualOnly=nativeManual||process.env.UPT_WEEZTIX_MANUAL_ONLY==='1'
const nativeLabels={
 nl:['GOEDGEKEURD — TOEGANG','Ticketcode handmatig','Ticket controleren','Controleren bij Weeztix…'],
 en:['APPROVED — ADMIT','Manual ticket barcode','Verify ticket','Checking with Weeztix…'],
 fr:['ACCEPTÉ — ENTRÉE','Code billet manuel','Vérifier le billet','Vérification chez Weeztix…'],
 de:['FREIGEGEBEN — EINLASS','Ticketcode manuell','Ticket prüfen','Prüfung bei Weeztix…'],
}
let browser
try{
 const plan=browserEvidencePlan({root,fixture:"weeztix-camera",tracked:["components/crew/weeztix-scanner-panel.tsx"],bundleUrl:origin+"/fixture.js",...(nativeManual?{outputDirectory:null}:{})})
 const fixture=await build({...plan.buildOptions,stdin:{contents:`
  import React from "react"
  import {createRoot} from "react-dom/client"
  ${nativeManual?'import Scanner from "./modern/src/components/weeztix-scanner"':'import {WeeztixScannerPanel as Scanner} from "./components/crew/weeztix-scanner-panel"'}
  const ui=createRoot(document.querySelector("#root"))
  window.qaUnmount=()=>ui.unmount()
  ui.render(React.createElement(Scanner,${JSON.stringify({eventName:"Synthetic entrance",eventId,workplaceId})}))
 `,resolveDir:root,loader:"tsx"},alias:{"@":root,...(nativeManual?{react:resolve(root,"node_modules/react"),"react-dom":resolve(root,"node_modules/react-dom")}: {})},nodePaths:[resolve(root,"modern/node_modules")],
  define:nativeManual?Object.fromEntries(Object.entries({VITE_MIGRATION_ALLOW_WRITES:"true",VITE_MIGRATION_SCANNING_ENABLED:"true",
   VITE_SUPABASE_URL:"http://127.0.0.1:54321",VITE_SUPABASE_ANON_KEY:"sb_publishable_loopback_only"}).map(([k,v])=>["import.meta.env."+k,JSON.stringify(v)])):undefined,
  jsx:"automatic",bundle:true,write:false,platform:"browser",logLevel:"silent"})
 bundle=fixture.outputFiles.find(file=>!file.path.endsWith(".map"))
 const coverage=plan.track(fixture.outputFiles)
 browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH||process.env.CHROMIUM_PATH||undefined,args:["--no-sandbox"]})
 for(const [locale,labels] of Object.entries(localized))for(const {name,...options} of [{name:"desktop",viewport:{width:1280,height:900}},{name:"mobile",viewport:{width:390,height:844},isMobile:true,hasTouch:true}]){
  if(before&&(locale!=="en"||name!=="desktop"))continue
  const [start,stop,sourceAccepted,rejected,sourceManual,sourceVerify,invalid,sourceWaiting,offline,notInView]=labels
  const [accepted,manual,verify,waiting]=nativeManual?nativeLabels[locale]:[sourceAccepted,sourceManual,sourceVerify,sourceWaiting]
  const context=await browser.newContext({...options,locale,serviceWorkers:"block"})
  let bearer
  if(nativeManual){
   const b64=value=>Buffer.from(JSON.stringify(value)).toString("base64url")
   const expires_at=Math.floor(Date.now()/1000)+3600
   bearer=b64({alg:"HS256"})+"."+b64({sub:eventId,exp:expires_at,role:"authenticated"})+".local-fixture"
   await context.addCookies([{name:"sb-127-auth-token",url:origin,value:"base64-"+b64({
    access_token:bearer,refresh_token:"fixture-only",expires_at,expires_in:3600,token_type:"bearer",
    user:{id:eventId,email:"scanner@example.invalid",aud:"authenticated",role:"authenticated",app_metadata:{},user_metadata:{},created_at:"2026-01-01T00:00:00Z"},
   })}])
  }
  let hold=false
  let release
  let pendingAccepted
  let releaseManual
  const deferredManual=new Promise(resolve=>{releaseManual=resolve})
  const deferred=new Promise(resolve=>{release=resolve})
  const page=await context.newPage()
  await coverage?.start(page)
  const posted=[],pageErrors=[]
  page.setDefaultTimeout(5000)
  page.on("pageerror",error=>pageErrors.push(error.message))
  await context.route("**/*",async route=>{
   const url=new URL(route.request().url())
   if(url.origin!==origin)return route.abort("blockedbyclient")
   if(url.pathname!==scanPath)return route.continue()
   if(nativeManual&&route.request().headers().authorization!=="Bearer "+bearer)return route.fulfill({status:403,json:{ok:false,code:"forbidden"}})
   const row=route.request().postDataJSON();posted.push(row)
   if(row.barcode==="WEEZTIX_TIMEOUT")return
   if(row.barcode==="WEEZTIX_PARTIAL")return route.continue()
   if(hold&&row.barcode===first){pendingAccepted=true;await deferred}
   if(row.barcode===manualFirst)await deferredManual
   return route.fulfill([first,manualFirst,manualNext].includes(row.barcode)?{status:200,json:{ok:true,code:"admitted"}}:{status:409,json:{ok:false,code:"provider_rejected"}})
  })
  await page.addInitScript(({matrices,first})=>{
   window.qaCode=first
   const read=CanvasRenderingContext2D.prototype.getImageData
   CanvasRenderingContext2D.prototype.getImageData=function(...args){
    if(window.qaDropFrame){
     window.qaDropFrame=false
     window.qaDropped=(window.qaDropped||0)+1
     throw new DOMException("Synthetic unavailable frame","InvalidStateError")
    }
    return read.apply(this,args)
   }
   Object.defineProperty(navigator.mediaDevices,"getUserMedia",{value:async()=>{
    if(window.qaDenyCamera)throw new DOMException("Test permission denied","NotAllowedError")
    const canvas=document.createElement("canvas")
    canvas.width=canvas.height=290
    const ctx=canvas.getContext("2d"),stream=canvas.captureStream(25)
    window.qaTrack=stream.getVideoTracks()[0]
    const paint=()=>{
     if(window.qaTrack.readyState==="ended")return
     const matrix=matrices[window.qaCode]
     ctx.fillStyle="#fff";ctx.fillRect(0,0,290,290)
     if(matrix){ctx.fillStyle="#000";matrix.forEach((row,y)=>row.split("").forEach((value,x)=>{
      if(value==="1")ctx.fillRect(x*10,y*10,10,10)
     }))}
     requestAnimationFrame(paint)
    }
    paint();return stream
   }})
  },{matrices:{...matrices,invalid:invalidMatrix},first})
  await page.goto(origin+"/?locale="+locale)
  if(!manualOnly){
  if(!before){
   const startButton=page.getByRole("button",{name:start,exact:true})
   const stopButton=page.getByRole("button",{name:stop,exact:true})
   const cameraWarning=page.getByRole("alert").filter({hasText:cameraUnavailable[locale]})
   await page.evaluate(()=>{window.qaDenyCamera=true;window.qaCode=""})
   await startButton.click()
   await cameraWarning.waitFor()
   assert.equal(await page.getByRole("textbox",{name:manual}).isEnabled(),true)
   await page.evaluate(()=>{window.qaDenyCamera=false})
   await startButton.click()
   await stopButton.waitFor()
   await cameraWarning.waitFor({state:"hidden"})
   await page.evaluate(()=>{
    // stop() alone does not fire ended; model an externally ended camera.
    window.qaTrack.stop()
    window.qaTrack.dispatchEvent(new Event("ended"))
   })
   await cameraWarning.waitFor()
   assert.equal(await startButton.isEnabled(),true)
   assert.equal(await page.locator("video").evaluate(video=>video.srcObject),null)
   assert.deepEqual(posted,[],"losing camera permission or the stream must not submit a ticket")
   await page.evaluate(code=>{window.qaCode=code},first)
  }
  await page.getByRole("button",{name:start}).click()
  await page.getByText(accepted,{exact:true}).waitFor()
  await new Promise(resolve=>setTimeout(resolve,3900))
  assert.deepEqual(posted,[{eventId,workplaceId,barcode:first}],name+": no duplicate submission")
  await page.evaluate(()=>{window.qaCode=""})
  if(before){
   await page.waitForTimeout(1000)
   assert.equal(await page.getByText(accepted,{exact:true}).isVisible(),true)
   console.log("Reproduced green approval remaining visible after the ticket left the camera")
   await context.close()
   continue
  }
  await page.getByText(accepted,{exact:true}).waitFor({state:"hidden"})
  await page.evaluate(()=>{window.qaCode="invalid";window.qaDropFrame=true})
  await page.getByText(invalid,{exact:true}).waitFor()
  assert.equal(await page.evaluate(()=>window.qaDropped),1)
  assert.equal(posted.length,1,"an unrelated QR or a missing frame must not submit a ticket")
  await page.evaluate(code=>{window.qaCode=code},first)
  await page.waitForTimeout(350)
  assert.equal(await page.getByText(accepted,{exact:true}).count(),0)
  assert.equal(posted.length,1,"removing and showing the same code again did not book a second time")
  await page.evaluate(code=>{window.qaCode=code},second)
  await page.getByText(rejected,{exact:true}).waitFor()
  assert.deepEqual(posted.map(row=>row.barcode),[first,second])
  await page.getByRole("button",{name:stop}).click()
  assert.equal(await page.evaluate(()=>window.qaTrack.readyState),"ended")
  await page.getByRole("textbox",{name:manual}).fill("https://example.invalid/")
  await page.getByRole("button",{name:verify}).click()
  await page.getByText(invalid,{exact:true}).waitFor()
  assert.equal(posted.length,2)
  hold=true
  await page.evaluate(code=>{window.qaCode=code},first)
  await page.getByRole("button",{name:start}).click()
  await page.getByText(waiting,{exact:true}).waitFor()
  assert.equal(pendingAccepted,true)
  await page.getByRole("button",{name:stop}).click()
  assert.equal(await page.evaluate(()=>window.qaTrack.readyState),"ended")
  release()
  await page.getByText(notInView,{exact:true}).waitFor()
  assert.equal(await page.getByText(accepted,{exact:true}).count(),0)
  assert.deepEqual(posted.map(row=>row.barcode),[first,second,first])

  await page.clock.install()
  await page.getByRole("textbox",{name:manual}).fill("WEEZTIX_TIMEOUT")
  await page.getByRole("button",{name:verify}).click()
  await page.getByText(waiting,{exact:true}).waitFor()
  await page.clock.fastForward(12500)
  await page.getByText(offline,{exact:true}).waitFor()
  }
  if(!nativeManual&&!manualOnly){
   const response=page.waitForResponse(resp=>resp.url()===origin+scanPath&&resp.request().postDataJSON().barcode==="WEEZTIX_PARTIAL")
   await page.getByRole("textbox",{name:manual}).fill("WEEZTIX_PARTIAL")
   await page.getByRole("button",{name:verify}).click()
   await response
   assert.equal(await page.getByText(accepted,{exact:true}).count(),0)
   await page.clock.fastForward(12500)
   await page.getByText(offline,{exact:true}).waitFor()
   assert.equal(await page.getByRole("textbox",{name:manual}).inputValue(),"WEEZTIX_PARTIAL")
   assert.equal(posted.filter(row=>row.barcode==="WEEZTIX_PARTIAL").length,1)
  }
  posted.length=0
  const textbox=page.getByRole("textbox",{name:manual})
  const verifyButton=page.getByRole("button",{name:verify})
  await textbox.fill(manualFirst)
  await verifyButton.click()
  await page.getByText(waiting,{exact:true}).waitFor()
  await textbox.fill(manualNext)
  const response=page.waitForResponse(resp=>resp.url()===origin+scanPath&&resp.request().postDataJSON().barcode===manualFirst)
  releaseManual()
  await response
  await page.getByText(waiting,{exact:true}).waitFor({state:"hidden"})
  assert.equal(await textbox.inputValue(),manualNext,"the late answer does not erase the next ticket")
  assert.equal(await page.getByText(accepted,{exact:true}).count(),0,"the previous approval must not apply to the entered ticket")
  await page.getByText(manualChanged[locale],{exact:true}).waitFor()
  assert.deepEqual(posted,[{eventId,workplaceId,barcode:manualFirst}],"new entry is never retried automatically")
  await verifyButton.click()
  await page.getByText(accepted,{exact:true}).waitFor()
  assert.deepEqual(posted.map(row=>row.barcode),[manualFirst,manualNext])
  await textbox.fill(manualThird)
  await page.getByText(accepted,{exact:true}).waitFor({state:"hidden"})
  assert.equal(await textbox.inputValue(),manualThird)
  if(!manualOnly){
   await page.evaluate(()=>{window.qaCode=""})
   await page.getByRole("button",{name:start,exact:true}).click()
   await page.getByRole("button",{name:stop,exact:true}).waitFor()
   assert.equal(await page.evaluate(()=>window.qaTrack.readyState),"live")
   await page.evaluate(()=>window.qaUnmount())
   assert.equal(await page.evaluate(()=>window.qaTrack.readyState),"ended","leaving an active scanner must release the camera")
   assert.deepEqual(posted.map(row=>row.barcode),[manualFirst,manualNext])
  }
  assert.deepEqual(pageErrors,[])
  await coverage?.finish(page)
  await context.close()
  console.log("PASS local "+(nativeManual?"native manual ticket":manualOnly?"compatible manual ticket":"QR camera and manual ticket")+":",locale,name)
 }
 if(!before)coverage?.write()
}finally{try{await browser?.close()}finally{server.close()}}
