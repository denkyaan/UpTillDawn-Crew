import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')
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
const plan=browserEvidencePlan({root,fixture:'register-discovery-recovery',bundleUrl:origin+'/fixture.js',
 bundlePath:resolve(root,'artifacts/browser-source-map/register-discovery-recovery/fixture.js'),
 tracked:['components/crew/staff-register-live.tsx','components/crew/staff-workplace-register.tsx']})
const labels={
 nl:['Kassa opnieuw controleren','Opnieuw controleren'],
 fr:['Revérifier la caisse','Vérifier à nouveau'],
 en:['Check register again','Check again'],
 de:['Kasse erneut prüfen','Erneut prüfen'],
}
let browser
try{
 const {outputFiles}=await build({absWorkingDir:root,write:false,bundle:true,format:'esm',target:'esnext',jsx:'automatic',
  outfile:'fixture.js',...plan.buildOptions,stdin:{contents:`
import {createRoot} from "react-dom/client"
import StaffRegisterLive from "./components/crew/staff-register-live"
const id=n=>"10000000-0000-4000-8000-"+String(n).padStart(12,"0")
const cards=[{eventId:id(1),workplaceId:id(2)},{eventId:id(1),workplaceId:id(3)}]
const scopes=cards.map((card,i)=>({...card,workSessionId:id(10+i),station:i===0?"tokens":"bar"}))
let mode="first"
const state={requests:[],writes:[],setMode:value=>mode=value,held:[]}
window.fixture=state
window.fetch=async (path,options)=>{
 const url=new URL(path,location.origin)
 if(options.method==="POST"){state.writes.push(url.pathname);throw Error("no mutations")}
 state.requests.push({path:url.pathname,station:url.searchParams.get("station"),signal:options.signal})
 if(url.pathname.endsWith("/active-register")){
  if(mode==="held")return new Promise(resolve=>state.held.push(resolve))
  if(mode==="offline")throw Error("simulated network outage")
  if(mode==="ended")return Response.json(null)
  return Response.json(scopes[mode==="second"?1:0])
 }
 if(url.pathname.endsWith("/catalogue")){
  if(url.searchParams.get("station")!=="bar")throw Error("stale catalogue")
  return Response.json({...scopes[1],tariff:{allowHalf:false,vouchersPerStrip:5},
   tiles:[{id:id(8),name:"Fixture fresh bar item",color:null,menu:"softs",price:2,available:10}]})
 }
 if(url.pathname.endsWith("/shift-summary"))
  return Response.json({...scopes[1],totals:{receiptCount:0,originalCashSalesCents:0,bookedCashCents:0,issuedHalfUnits:0,redeemedHalfUnits:0}})
 throw Error("unexpected request "+url.pathname)
}
createRoot(document.querySelector("#mount")).render(<StaffRegisterLive actorId={id(4)} cards={cards}
 locale={new URLSearchParams(location.search).get("locale")} ordinary/>)
  `,loader:'tsx',resolveDir:root},plugins:[{name:'fixture-origin',setup(build){
   build.onResolve({filter:/god-mode-environments$/},args=>{
    if(args.importer.endsWith('/staff-register-live.tsx'))return {path:'loopback',namespace:'fixture-origin'}
   })
   build.onLoad({filter:/.*/,namespace:'fixture-origin'},()=>({contents:'export const GOD_ENVIRONMENTS={main:{origin:'+JSON.stringify(origin)+'}}'}))
  }}]})
 assets=outputFiles
 const evidence=plan.track(outputFiles)
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [locale,[hostRetry,entryRetry]] of Object.entries(labels)){
  for(const mobile of [false,true]){
   const context=await browser.newContext({locale,viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'})
   try{
    await context.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort())
    const page=await context.newPage()
    page.setDefaultTimeout(5000)
    await evidence?.start(page)
    await page.clock.install()
    await page.goto(origin+'/?locale='+locale)
    const tokens=page.locator('[data-staff-app-register="tokens"]')
    const bar=page.locator('[data-staff-app-register="bar"]')
    const discovery=page.locator('[data-staff-app-register-discovery-error]')
    const setMode=mode=>page.evaluate(mode=>window.fixture.setMode(mode),mode)
    const wake=async mode=>{await setMode(mode);await page.clock.fastForward(1600);await page.evaluate(()=>window.dispatchEvent(new Event('online')))}
    const count=path=>page.evaluate(path=>window.fixture.requests.filter(r=>r.path.endsWith('/'+path)).length,path)
    await tokens.waitFor()
    await wake('held')
    await page.waitForFunction(()=>window.fixture.held.length===1)
    await page.clock.fastForward(8100)
    await discovery.waitFor()
    assert.equal(await tokens.count(),0,'unconfirmed old station retires on a stalled transport')
    assert.equal(await page.evaluate(()=>window.fixture.requests.at(-1).signal.aborted),true)
    await setMode('first')
    await discovery.getByRole('button',{name:hostRetry,exact:true}).click()
    await tokens.waitFor()
    // Deliver the older result after a newer discovery already succeeded.
    await page.evaluate(()=>window.fixture.held[0](Response.json(null)))
    await page.waitForTimeout(30)
    assert.equal(await tokens.count(),1)
    await wake('offline')
    await discovery.waitFor()
    assert.equal(await tokens.count(),0,'network errors must not leave the old register selectable')
    const retry=discovery.getByRole('button',{name:hostRetry,exact:true})
    const activate=()=>mobile?retry.tap():retry.press('Enter')
    const afterOutage=await count('active-register')
    await setMode('held')
    await activate()
    await page.waitForFunction(()=>window.fixture.held.length===2)
    assert.equal(await retry.count(),1,'the retry control stays mounted during manual discovery')
    assert.equal(await retry.getAttribute('aria-disabled'),'true')
    if(!mobile)assert.equal(await retry.evaluate(element=>document.activeElement===element),true,'retry keeps keyboard focus')
    await (mobile?retry.evaluate(element=>element.click()):page.keyboard.press('Enter'))
    assert.equal(await count('active-register'),afterOutage+1,'repeat activation cannot restart the signed read')
    await page.evaluate(()=>window.fixture.held[1](Response.json({status:'unavailable'},{status:503})))
    await page.waitForFunction(()=>document.querySelector('[data-staff-app-register-discovery-error] button')?.getAttribute('aria-disabled')!=='true')
    if(!mobile)assert.equal(await retry.evaluate(element=>document.activeElement===element),true,'a second failure keeps keyboard focus')
    await setMode('first')
    await activate()
    await tokens.waitFor()
    await setMode('second')
    await tokens.getByRole('button').click()
    await tokens.getByRole('button',{name:entryRetry,exact:true}).waitFor()
    assert.equal(await count('catalogue'),0,'no old or replacement catalogue before explicit selection')
    await tokens.getByRole('button',{name:entryRetry,exact:true}).click()
    await bar.waitFor()
    assert.equal(await bar.getByRole('button').getAttribute('aria-expanded'),'false')
    await bar.getByRole('button').click()
    await bar.getByRole('button',{name:/Fixture fresh bar item/}).waitFor()
    assert.equal(await count('catalogue'),1)
    const barToggle=bar.locator('button[aria-expanded]')
    await barToggle.click()
    await page.evaluate(()=>{
     const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0')
     const prefix=id(4)+':',tender='upt-register-tender-v1:'
     const old=prefix+'tokens:'+id(1)+':'+id(2),blocked=prefix+'merch:'+id(1)+':'+id(6)
     window.fixture.unreadableTender=tender+blocked
     localStorage.setItem(tender+old,'1')
     localStorage.setItem(tender+blocked,'1')
     const get=Storage.prototype.getItem
     Storage.prototype.getItem=function(key){
      if(key==='upt-register-intent-v1:'+blocked)throw Error('One previous till is unavailable')
      return get.call(this,key)
     }
     window.dispatchEvent(new Event('storage'))
    })
    const incomplete=page.locator('[data-staff-prior-tender-incomplete]')
    const previous=page.locator('[data-staff-previous-tender]')
    await incomplete.waitFor()
    await previous.waitFor()
    assert.equal(await barToggle.getAttribute('aria-disabled'),'true')
    await barToggle.evaluate(button=>button.click())
    assert.equal(await barToggle.getAttribute('aria-expanded'),'false')
    await previous.getByRole('checkbox').check()
    await previous.getByRole('button').click()
    await previous.waitFor({state:'detached'})
    assert.equal(await incomplete.isVisible(),true)
    assert.equal(await barToggle.getAttribute('aria-disabled'),'true')
    assert.equal(await page.evaluate(()=>localStorage.getItem(window.fixture.unreadableTender)),'1')
    await page.evaluate(()=>localStorage.removeItem(window.fixture.unreadableTender))
    await incomplete.getByRole('button').click()
    await incomplete.waitFor({state:'detached'})
    assert.equal(await barToggle.getAttribute('aria-disabled'),null)
    await wake('ended')
    await bar.waitFor({state:'detached'})
    assert.deepEqual(await page.evaluate(()=>window.fixture.writes),[])
    await evidence?.finish(page)
    console.log('PASS',locale,mobile?'mobile':'desktop','deadline, retries, safe partial tender recovery and shift transfer')
   }finally{await context.close()}
  }
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
