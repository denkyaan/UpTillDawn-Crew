import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
import {createServer} from "node:http"
import {resolve} from "node:path"
import {build} from "esbuild"
import {chromium} from "playwright"
const root=resolve(import.meta.dirname,"../..")
const eventId="11111111-1111-4111-8111-111111111111",workplaceId="22222222-2222-4222-8222-222222222222"
const first="WEEZTIX_123456",second="WEEZTIX_654321"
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
const fixture=await build({stdin:{contents:`
 import React from "react"
 import {createRoot} from "react-dom/client"
 import {WeeztixScannerPanel} from "./components/crew/weeztix-scanner-panel"
 createRoot(document.querySelector("#root")).render(React.createElement(WeeztixScannerPanel,${JSON.stringify({eventName:"Synthetic entrance",eventId,workplaceId})}))
`,resolveDir:root,loader:"tsx"},alias:{"@":root},nodePaths:[resolve(root,"modern/node_modules")],
 jsx:"automatic",bundle:true,write:false,platform:"browser",logLevel:"silent"})
const decoder=readFileSync(resolve(root,"public/vendor/jsqr-1.4.0.js"))
const server=createServer((req,res)=>{
 if(req.url==="/fixture.js"){res.setHeader("Content-Type","text/javascript");res.end(fixture.outputFiles[0].contents)}
 else if(req.url==="/vendor/jsqr-1.4.0.js"){res.setHeader("Content-Type","text/javascript");res.end(decoder)}
 else if(req.url==="/"||req.url.startsWith("/?locale=")){const locale=new URL(req.url,"http://127.0.0.1").searchParams.get("locale")||"en";res.setHeader("Content-Type","text/html");res.end('<!doctype html><html lang="'+locale+'"><meta name="viewport" content="width=device-width, initial-scale=1"><style>.hidden{display:none}video{width:100%;max-width:640px}</style><div id="root"></div><script src="/fixture.js"></script>')}
 else{res.statusCode=404;res.end()}
})
await new Promise((ok,fail)=>{server.once("error",fail);server.listen(0,"127.0.0.1",ok)})
const origin=`http://127.0.0.1:${server.address().port}`
const localized={
 nl:['Camera starten','Camera stoppen','TICKET GOEDGEKEURD · TOEGANG','TICKET GEWEIGERD · Niet opnieuw toelaten zonder controle.','Barcode handmatig invoeren','Controleer ticket','Voer een geldige Weeztix-ticketcode in.','Ticket online verifiëren…','Geen verbinding of antwoord van Weeztix. Geen toegang verlenen.','Ticket verwerkt, maar niet meer in beeld. Controleer de huidige ticketstatus.'],
 en:['Start camera','Stop camera','TICKET ACCEPTED · ADMIT','TICKET REJECTED · Do not admit without review.','Enter ticket barcode','Verify ticket','Enter a valid Weeztix barcode.','Verifying with Weeztix…','Weeztix could not verify this ticket. Do not admit.','Ticket processed but no longer in view. Check its current status.'],
 fr:['Démarrer la caméra','Arrêter la caméra','BILLET ACCEPTÉ · ENTRÉE','BILLET REFUSÉ · Vérification nécessaire.','Saisir le code manuellement','Vérifier le billet','Code billet Weeztix invalide.','Vérification en ligne…','Weeztix inaccessible. Ne pas autoriser l’entrée.','Billet traité, mais plus visible. Vérifiez son statut actuel.'],
 de:['Kamera starten','Kamera stoppen','TICKET GÜLTIG · EINLASS','TICKET ABGELEHNT · Nicht ohne Prüfung einlassen.','Ticketcode eingeben','Ticket prüfen','Ungültiger Weeztix-Ticketcode.','Onlineprüfung läuft…','Weeztix nicht erreichbar. Kein Einlass.','Ticket verarbeitet, aber nicht mehr im Bild. Prüfe den aktuellen Ticketstatus.'],
}
const before=process.env.UPT_WEEZTIX_CAMERA_BEFORE==='1'
let browser
try{
 browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH||undefined,args:["--no-sandbox"]})
 for(const [locale,labels] of Object.entries(localized))for(const {name,...options} of [{name:"desktop",viewport:{width:1280,height:900}},{name:"mobile",viewport:{width:390,height:844},isMobile:true,hasTouch:true}]){
  if(before&&(locale!=="en"||name!=="desktop"))continue
  const [start,stop,accepted,rejected,manual,verify,invalid,waiting,offline,notInView]=labels
  const context=await browser.newContext({...options,locale})
  let hold=false
  let release
  let pendingAccepted
  const deferred=new Promise(resolve=>{release=resolve})
  const page=await context.newPage()
  const posted=[],pageErrors=[]
  page.setDefaultTimeout(5000)
  page.on("pageerror",error=>pageErrors.push(error.message))
  await context.route("**/*",async route=>{
   const url=new URL(route.request().url())
   if(url.origin!==origin)return route.abort("blockedbyclient")
   if(url.pathname!=="/api/weeztix/scan")return route.continue()
   const row=route.request().postDataJSON();posted.push(row)
   if(row.barcode==="WEEZTIX_TIMEOUT")return
   if(hold&&row.barcode===first){pendingAccepted=true;await deferred}
   return route.fulfill(row.barcode===first?{status:200,json:{ok:true,code:"admitted"}}:{status:409,json:{ok:false,code:"provider_rejected"}})
  })
  await page.addInitScript(({matrices,first})=>{
   window.qaCode=first
   Object.defineProperty(navigator.mediaDevices,"getUserMedia",{value:async()=>{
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
  },{matrices,first})
  await page.goto(origin+"/?locale="+locale)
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
  assert.deepEqual(pageErrors,[])
  await context.close()
  console.log("PASS local QR camera and scoped approval:",locale,name)
 }
}finally{try{await browser?.close()}finally{server.close()}}
