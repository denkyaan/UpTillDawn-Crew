import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0')
const labels={
 nl:['Bonnetje van je vorige kassa','Bonnetje controleren','Niet bevestigd','Bonnetjes opnieuw laden'],
 fr:['Reçu de votre caisse précédente','Vérifier le reçu','Non confirmé','Recharger les reçus'],
 en:['Receipt from your previous register','Check receipt','Not confirmed','Reload receipts'],
 de:['Beleg deiner vorherigen Kasse','Beleg prüfen','Nicht bestätigt','Belege erneut laden'],
}
let assets=[]
const server=createServer((req,res)=>{
 if(req.url==='/fixture.js'||req.url==='/fixture.css'){
  const file=assets.find(x=>x.path.endsWith(req.url))
  if(!file){res.statusCode=404;return res.end()}
  res.setHeader('content-type',req.url.endsWith('.js')?'text/javascript':'text/css')
  return res.end(file.contents)
 }
 res.setHeader('content-type','text/html')
 res.end('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/fixture.css"><main data-app-shell-ready="true"><div id="mount" data-workplace-context-ready="true"></div></main><script type="module" src="/fixture.js"></script>')
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const origin='http://127.0.0.1:'+server.address().port
const plan=browserEvidencePlan({root,fixture:'register-earlier-receipt-race',bundleUrl:origin+'/fixture.js',
 bundlePath:resolve(root,'artifacts/browser-source-map/register-earlier-receipt-race/fixture.js'),
 tracked:['components/crew/staff-earlier-register-receipts.tsx','components/crew/staff-register-receipt-details.tsx']})
let browser
try{
 const {outputFiles}=await build({absWorkingDir:root,write:false,bundle:true,format:'esm',target:'esnext',jsx:'automatic',
  outfile:'fixture.js',...plan.buildOptions,stdin:{contents:`
import {createRoot} from "react-dom/client"
import StaffRegisterLive from "./components/crew/staff-register-live"
const id=${id.toString()}, q=new URLSearchParams(location.search)
const station=q.get("station"), eventId=id(1), workplaceId=id(2), actorId=id(4)
const reference={station,eventId,workplaceId,workSessionId:id(10),requestId:id(11)}
const key=["upt-register-intent-v1",actorId,station,eventId,workplaceId].join(":")
const pin=(receiptId)=>localStorage.setItem(key,JSON.stringify({v:1,reference,receiptId}))
pin(null)
const damagedKey=key.replace(workplaceId,id(20));localStorage.setItem(damagedKey,'damaged-receipt-fixture')
const held=[],writes=[]
window.fixture={held,writes,pin,repair(){localStorage.removeItem(damagedKey)},resolve(index,receiptId,contradictory=false){
 const request=held[index]
 const details=station==="tokens"?{originalCents:1000,cashCents:1000,issuedVouchers:5,vouchersPerStrip:5,strips:1,looseVouchers:0,tariffRevision:1,redeemedHalfUnits:0,lines:[{amountCents:1000,quantity:1}]}:
 station==="bar"?{redeemedHalfUnits:2,receivedHalfPieces:0,...(contradictory?{}:{cupEligible:1,cupReturned:1,cupUnitHalfUnits:3}),originalCents:0,cashCents:contradictory?100:0,issuedVouchers:0,lines:[{tileId:id(8),label:"Fixture cola",quantity:1,unitHalfUnits:2}]}:
 {originalCents:1000,cashCents:1000,issuedVouchers:0,redeemedHalfUnits:0,lines:[{tileId:id(8),label:"Fixture shirt",quantity:1,unitCents:1000}]}
 request.done(Response.json({status:"found",receipt:{...reference,receiptId,...details}}))
}}
window.fetch=async (path,options)=>{
 const url=new URL(path,location.origin)
 if(options.method==="POST"){writes.push(url.pathname);throw Error("no mutations")}
 if(url.pathname.endsWith("/active-register"))return Response.json(null)
 if(url.pathname.endsWith("/receipt")){
  if(JSON.stringify(Object.fromEntries(url.searchParams))!==JSON.stringify(reference))throw Error("wrong receipt reference")
  return new Promise(done=>held.push({done,signal:options.signal}))
 }
 throw Error("unexpected request "+url.pathname)
}
createRoot(document.querySelector("#mount")).render(<StaffRegisterLive actorId={actorId} cards={[{eventId,workplaceId}]}
 locale={q.get("locale")} ordinary/>)
  `,loader:'tsx',resolveDir:root},plugins:[{name:'fixture-origin',setup(build){
   build.onResolve({filter:/god-mode-environments$/},args=>{
    if(args.importer.endsWith('/staff-register-live.tsx'))return {path:'loopback',namespace:'fixture-origin'}
   })
   build.onLoad({filter:/.*/,namespace:'fixture-origin'},()=>({contents:'export const GOD_ENVIRONMENTS={main:{origin:'+JSON.stringify(origin)+'}}'}))
  }}]})
 assets=outputFiles
 const evidence=plan.track(outputFiles)
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [locale,[title,check,unknown,reloadReceipts]] of Object.entries(labels)){
  for(const mobile of [false,true])for(const station of ['tokens','bar','merch']){
   const context=await browser.newContext({locale,viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'})
   try{
    await context.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort())
    const page=await context.newPage()
    page.setDefaultTimeout(4000)
    await evidence?.start(page)
    await page.goto(origin+'/?locale='+locale+'&station='+station)
    const panel=page.locator('[data-staff-earlier-register]')
    assert.equal(await panel.locator('summary').textContent(),title)
    const retry=page.getByRole('button',{name:reloadReceipts,exact:true})
    await retry.waitFor()
    assert.equal(await page.evaluate(()=>window.fixture.held.length),0)
    await page.evaluate(()=>window.fixture.repair())
    await (mobile?retry.tap():retry.press('Enter'))
    await retry.waitFor({state:'detached'})
    assert.equal(await page.evaluate(()=>window.fixture.held.length),0,'refresh must only reread local receipt references')
    await panel.locator('summary').click()
    const button=panel.getByRole('button',{name:new RegExp('^'+check+':')})
    const activate=()=>mobile?button.tap():button.press('Enter')
    await activate()
    await page.waitForFunction(()=>window.fixture.held.length===1)
    // Storage already changed but the second tab's storage event has not
    // necessarily been delivered when an outstanding response settles.
    await page.evaluate(({oldId,newId})=>{
     window.fixture.pin(newId)
     window.fixture.resolve(0,oldId)
    },{oldId:id(12),newId:id(13)})
    const result=panel.locator('[data-staff-earlier-result]')
    await result.waitFor()
    assert.equal(await result.getAttribute('data-staff-earlier-result'),'unverified','an obsolete receipt must not be shown as booked')
    assert.ok((await result.textContent()).startsWith(unknown))
    assert.equal(await panel.locator('output').count(),0)
    await activate()
    await page.waitForFunction(()=>window.fixture.held.length===2)
    if(station==='bar'){
     await page.evaluate(receiptId=>window.fixture.resolve(1,receiptId,true),id(13))
     await result.waitFor()
     assert.equal(await result.getAttribute('data-staff-earlier-result'),'unverified','a contradictory cash receipt must not confirm paper-voucher collection')
     assert.equal(await result.locator('output').count(),0)
     await activate()
     await page.waitForFunction(()=>window.fixture.held.length===3)
    }
    await page.evaluate(({index,receiptId})=>window.fixture.resolve(index,receiptId),{index:station==='bar'?2:1,receiptId:id(13)})
    const confirmed=panel.locator('[data-staff-earlier-result="confirmed"]')
    await confirmed.waitFor()
    assert.equal(await confirmed.locator('output').first().textContent(),id(13))
    if(station!=='tokens')assert.match(await confirmed.textContent(),/Fixture (cola|shirt)/u)
    if(station==='bar'){
     const eco=confirmed.locator('[data-staff-bar-eco] dd')
     assert.equal(await eco.count(),2)
     assert.match(await eco.nth(1).textContent(),/^1 · /u)
    }
    await page.evaluate(receiptId=>{window.fixture.pin(receiptId);window.dispatchEvent(new Event('storage'))},id(14))
    await confirmed.waitFor({state:'detached'})
    assert.deepEqual(await page.evaluate(()=>window.fixture.writes),[])
    await evidence?.finish(page)
    console.log('PASS',station,locale,mobile?'mobile':'desktop','damaged local pointer, exact receipt and no replay')
   }finally{await context.close()}
  }
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
