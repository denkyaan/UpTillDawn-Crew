import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(fileURLToPath(new URL('../../',import.meta.url)))
const fixture=`
import {createRoot} from "react-dom/client"
import {StaffRegisterStation} from "./components/crew/staff-register-shift"
const q=new URLSearchParams(location.search),station=q.get("station"),locale=q.get("locale")
const id=n=>"10000000-0000-4000-8000-"+String(n).padStart(12,"0")
const scope={station,eventId:id(1),workplaceId:id(2),workSessionId:id(3)}
function loadCatalogue(){
 const changed=sessionStorage.getItem("reprice")==="yes"
 if(station==="tokens")return Promise.resolve({...scope,tariff:{voucherCents:changed?250:200,vouchersPerStrip:5,minimumCents:1000,amounts:[500,1000],revision:changed?2:1},tiles:[]})
 return Promise.resolve({...scope,tariff:station==="bar"?{allowHalf:false,vouchersPerStrip:5}:null,
  tiles:[{id:id(8),name:"Fixture item",color:null,menu:station==="bar"?"softs":"t-shirts",price:station==="bar"?(changed?1:2):(changed?1500:1000),available:20}]})
}
const transport={
 async checkout(intent){
  sessionStorage.setItem("attempts",String(Number(sessionStorage.getItem("attempts"))+1))
  sessionStorage.setItem("order",JSON.stringify(intent))
  throw Error("synthetic response lost")
 },
 async receipt(ref){
  const intent=JSON.parse(sessionStorage.getItem("order")||"null")
  if(!intent||sessionStorage.getItem("receipt-mode")==="absent")return {status:"absent"}
  if(intent.requestId!==ref.requestId)throw Error("different request was queried")
  const receipt={...ref,receiptId:id(22)}
  if(station==="bar")Object.assign(receipt,{redeemedHalfUnits:2,receivedHalfPieces:0,lines:[{tileId:id(8),label:"Fixture item",quantity:1,unitHalfUnits:2}]})
  if(station==="merch")Object.assign(receipt,{originalCents:1500,cashCents:1500,issuedVouchers:0,redeemedHalfUnits:0,lines:[{tileId:id(8),label:"Fixture item",quantity:1,unitCents:1500}]})
  if(station==="tokens")Object.assign(receipt,{originalCents:1000,cashCents:1000,issuedVouchers:4,vouchersPerStrip:5,strips:0,looseVouchers:4,
   tariffRevision:2,redeemedHalfUnits:0,lines:[{amountCents:1000,quantity:1}]})
  return {status:"found",receipt}
 }
}
createRoot(document.getElementById("app")).render(<StaffRegisterStation actorId={id(4)} {...{scope,locale,loadCatalogue,transport}}/>)
`
let outputFiles
const output=suffix=>outputFiles.find(file=>file.path.endsWith(suffix))?.text??''
const server=createServer((req,res)=>{
 if(req.url==='/fixture.js'){res.setHeader('content-type','text/javascript; charset=utf-8');return res.end(output('.js'))}
 if(req.url==='/fixture.css'){res.setHeader('content-type','text/css');return res.end(output('.css'))}
 res.setHeader('content-type','text/html');res.end('<link rel="stylesheet" href="/fixture.css"><div id="app"></div><script type="module" src="/fixture.js"></script>')
})
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
const labels={
 nl:['Afrekenen','Bevestig ontvangen cash','Controleer vóór ontvangst','Cash','Opnieuw controleren','Volgende bestelling'],
 en:['Checkout','Confirm cash received','Check before accepting','Cash','Check again','Next order'],
 fr:['Encaisser','Confirmer les espèces reçues','Vérifier avant de recevoir','Espèces','Vérifier à nouveau','Commande suivante'],
 de:['Abrechnen','Bargeldempfang bestätigen','Vor Annahme prüfen','Bar','Erneut prüfen','Nächste Bestellung'],
}
let browser
try{
 const origin='http://127.0.0.1:'+server.address().port
 const plan=browserEvidencePlan({root,fixture:'staff-register-tender-recovery',bundleUrl:origin+'/fixture.js',
  tracked:['components/crew/use-staff-register.ts','components/crew/staff-register-shift.tsx','lib/venue/register-checkout-intent.ts',
   'components/crew/staff-bar-checkout.tsx','components/crew/staff-token-checkout.tsx','components/crew/staff-merch-checkout.tsx',
   'components/crew/staff-interrupted-tender.tsx','components/crew/staff-unbooked-resolution.tsx']})
 ;({outputFiles}=await build({absWorkingDir:root,stdin:{contents:fixture,loader:'tsx',resolveDir:root},
  bundle:true,write:false,format:'esm',jsx:'automatic',target:'esnext',
  ...(plan.buildOptions.outfile?plan.buildOptions:{outdir:'fixture'})}))
 const evidence=plan.track(outputFiles)
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 const matrix=Object.entries(labels).flatMap(([locale,words])=>['bar','tokens','merch'].flatMap(station=>
  [false,true].map(mobile=>({locale,words,station,mobile}))))
 for(const {locale,words,station,mobile} of matrix){
  const [pay,confirm,verifyBar,cash,retry,next]=words
  const context=await browser.newContext(mobile?{viewport:{width:390,height:844},isMobile:true,hasTouch:true}:{viewport:{width:1280,height:800}})
  try{
   const page=await context.newPage()
   page.setDefaultTimeout(5000)
   await evidence?.start(page)
   await page.clock.install()
   await page.addInitScript(()=>{
    if(sessionStorage.getItem('lock-delay-tested'))return
    const request=navigator.locks.request
    navigator.locks.request=function(name,options,visit){
     navigator.locks.request=request
     sessionStorage.setItem('lock-delay-tested','yes')
     return new Promise(resolve=>{window.finishFixtureDeskLock=()=>resolve(visit({name}))})
    }
   })
   await page.goto(origin+'/?station='+station+'&locale='+locale)
   const button=(name)=>page.getByRole('button',{name,exact:typeof name==='string'})
   const tile=station==='tokens'?button(/10[.,]00/):button(/^Fixture item/)
   const beforeTender=()=>button(station==='tokens'?pay:station==='bar'?verifyBar:cash)
   const attempts=()=>page.evaluate(()=>Number(sessionStorage.getItem('attempts')))
   const receipt=page.locator('[data-staff-'+(station==='tokens'?'token':station)+'-receipt]')
   await page.waitForFunction(()=>typeof window.finishFixtureDeskLock==='function')
   await page.clock.fastForward(8_100)
   await button(retry).waitFor()
   assert.equal(await tile.count(),0,'catalogue is not ready before the lock can be checked')
   assert.equal(await attempts(),0)
   await button(retry).click()
   await tile.waitFor()
   await page.evaluate(()=>window.finishFixtureDeskLock())
   assert.equal(await attempts(),0,'late lock reply must not send a sale')
   await tile.click()
   await page.evaluate(()=>sessionStorage.setItem('reprice','yes'))
   await beforeTender().click()
   await page.locator('[data-staff-'+(station==='tokens'?'token':station)+'-tender-status="changed"]').waitFor()
   assert.equal(await attempts(),0,'no write on changed catalogue')
   await tile.click()
   await beforeTender().click()
   if(station==='bar')await page.locator('fieldset button[aria-label]').filter({hasText:/^\+ /}).first().click()
   await page.evaluate(()=>sessionStorage.setItem('receipt-mode','absent'))
   await button(station==='bar'?pay:confirm).click()
   await button(retry).waitFor()
   assert.equal(await attempts(),1)
   const alert=page.getByRole('alert').first()
   await alert.waitFor()
   assert.doesNotMatch(await alert.textContent(),/synthetic response lost/)
   assert.equal(await receipt.count(),0,'no receipt is shown without confirmation')
   await page.reload()
   await button(retry).click()
   await page.locator('section[aria-busy="false"]').first().waitFor()
   assert.equal(await receipt.count(),0)
   assert.equal(await tile.count(),0,'do not offer an extra order while unconfirmed')
   assert.equal(await attempts(),1,'must not submit again after the missing reply')
   await page.evaluate(()=>sessionStorage.setItem('receipt-mode','found'))
   await button(retry).click()
   await receipt.waitFor()
   assert.match(await receipt.textContent(),/000000000022/)
   await button(next).click()
   await tile.waitFor()
   assert.equal(await attempts(),1,'receipt verification and Next read only')
   // A reload between accepting tender and confirming must keep the station
   // blocked until the operator explicitly states that nothing is owed.
   await tile.click()
   await beforeTender().click()
   if(station==='bar'){
    const voucher=page.locator('fieldset button[aria-label]').filter({hasText:/^\+ /}).first()
    await voucher.click()
   }
   await page.waitForFunction(label=>[...document.querySelectorAll('button')].some(b=>b.textContent===label&&!b.disabled),station==='bar'?pay:confirm)
   await page.reload()
   const recovery=page.locator('[data-staff-interrupted-tender]')
   await recovery.waitFor()
   assert.equal(await recovery.getByRole('button').isDisabled(),true)
   assert.equal(await tile.count(),0)
   await recovery.getByRole('checkbox').check()
   await recovery.getByRole('button').click()
   await tile.waitFor()
   assert.equal(await attempts(),1,'interrupted tender recovery does not submit')
   await evidence?.finish(page)
   console.log('PASS',station,locale,mobile?'mobile':'desktop')
  }catch(error){throw new Error([station,locale,mobile?'mobile':'desktop'].join(' '),{cause:error})}
  finally{await context.close()}
 }
 evidence?.write()
}finally{
 await browser?.close()
 await new Promise(resolve=>server.close(resolve))
}
