import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')
const before=process.env.UPT_STAFF_TOKEN_LIMIT_BEFORE==='1'
let assets
const server=createServer((req,res)=>{
 if(assets.has(req.url)){
  res.setHeader('content-type',req.url.endsWith('.css')?'text/css; charset=utf-8':'text/javascript; charset=utf-8')
  return res.end(assets.get(req.url))
 }
 res.setHeader('content-type','text/html; charset=utf-8')
 res.end('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/fixture.css"><main></main><script src="/fixture.js"></script>')
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const origin='http://127.0.0.1:'+server.address().port
const plan=browserEvidencePlan({root,fixture:'staff-token-limit',bundleUrl:origin+'/fixture.js',
 tracked:['components/crew/staff-token-checkout.tsx','lib/venue/token-cash-checkout.ts']})
const {outputFiles}=await build({
 absWorkingDir:root,bundle:true,write:false,jsx:'automatic',outfile:'fixture.js',...plan.buildOptions,
 stdin:{sourcefile:'staff-tokens.tsx',resolveDir:root,loader:'tsx',contents:`
 import {createRoot} from 'react-dom/client'
 import {StaffTokenCheckout} from './components/crew/staff-token-checkout'
 const locale=new URLSearchParams(location.search).get('locale')
 const scope={station:'tokens',eventId:'205d41fa-08f9-4bf1-908f-badfa2f095a5',workplaceId:'dcb0ef36-947e-43d8-9d73-3c69d8ba7ed8',workSessionId:'09f9dab3-e767-4bab-9d83-ff54650143e2'}
 const tariff={revision:1,voucherCents:1000,vouchersPerStrip:5,minimumCents:1000,amounts:[400000,200000,100000]}
 const actorId='29cb844b-19f2-4c88-bffd-36030aca7a63'
 const fail=()=>{window.fixtureTenderCalls=(window.fixtureTenderCalls??0)+1;throw Error('Unexpected attempt')}
 const loadCatalogue=()=>{
  const number=window.fixtureReads=(window.fixtureReads??0)+1
  const report={...scope,tariff,tiles:[]}
  if(number===2)return new Promise(resolve=>{window.finishVerification=()=>resolve(report)})
  return Promise.resolve(report)
 }
 createRoot(document.querySelector('main')).render(<StaffTokenCheckout {...{actorId,scope,locale,loadCatalogue,transport:{checkout:fail,receipt:fail}}}/>)
 `},
})
assets=new Map(outputFiles.filter(file=>!file.path.endsWith('.map')).map(file=>[file.path.endsWith('.css')?'/fixture.css':'/fixture.js',file.contents]))
const evidence=plan.track(outputFiles)

const labels={nl:['Afrekenen','Behoud huidig bedrag'],fr:['Encaisser','Conserver le montant actuel'],en:['Checkout','Keep current amount'],de:['Abrechnen','Aktuellen Betrag behalten']}
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [locale,[pay,keep]] of Object.entries(labels))for(const mobile of [false,true]){
  if(before&&(locale!=='nl'||mobile))continue
  const ctx=await browser.newContext({locale,viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
  try{
   const external=[]
   await ctx.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():(external.push(r.request().url()),r.abort()))
   const page=await ctx.newPage(), activate=target=>mobile?target.tap():target.click()
   page.setDefaultTimeout(7500)
   await evidence?.start(page)
   await page.goto(origin+'/?locale='+locale)
   const tiles=page.locator('fieldset button'),total=page.locator('[data-staff-token-preview]'),checkout=page.getByRole('button',{name:pay,exact:true})
   await activate(tiles.nth(0))
   const amount=await total.textContent()
   assert.equal(await checkout.isEnabled(),true)
   await activate(tiles.nth(1))
   assert.equal(await total.textContent(),amount)
   if(before){
    assert.equal(await checkout.isEnabled(),true)
    assert.equal(await page.getByRole('alert').count(),0)
    console.log('Reproduced over-limit tile silently dropped while previous-price checkout stays enabled')
   }else{
    const rejected=page.locator('[data-staff-token-rejected-tile]')
    await rejected.getByRole('alert').waitFor()
    assert.equal(await checkout.isDisabled(),true)
    await activate(rejected.getByRole('button',{name:keep,exact:true}))
    assert.equal(await checkout.isEnabled(),true)
    assert.equal(await total.textContent(),amount)
    await activate(tiles.nth(1))
    await rejected.getByRole('alert').waitFor()
    await activate(tiles.nth(2))
    await rejected.waitFor({state:'detached'})
    assert.equal(await checkout.isEnabled(),true)
    assert.notEqual(await total.textContent(),amount)
    console.log('PASS over-limit tile requires explicit decision before the prior amount can be used',locale,mobile?'mobile':'desktop')
   }
   assert.deepEqual(await page.evaluate(()=>[window.fixtureReads,window.fixtureTenderCalls??0]),[1,0])
   if(!before){
    const confirmLabels={nl:'Bevestig ontvangen cash',fr:'Confirmer les espèces reçues',en:'Confirm cash received',de:'Bargeldempfang bestätigen'}
    await checkout.evaluate(button=>{button.click();button.click()})
    await page.waitForFunction(()=>typeof window.finishVerification==='function')
    await page.evaluate(()=>window.finishVerification())
    const confirm=page.getByRole('button',{name:confirmLabels[locale],exact:true})
    await confirm.waitFor()
    assert.equal(await page.locator('[data-staff-token-tender-status]').count(),0,'A matched verification must not still show a contradictory warning')
    assert.deepEqual(await page.evaluate(()=>[window.fixtureReads,window.fixtureTenderCalls??0]),[2,0])
    console.log('PASS double activation opens one confirmation without a conflicting warning',locale,mobile?'mobile':'desktop')
   }
   assert.deepEqual(external,[])
   await evidence?.finish(page)
  }finally{await ctx.close()}
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
