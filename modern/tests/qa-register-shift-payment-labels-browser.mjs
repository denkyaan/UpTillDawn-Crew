import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')
let asset
const server=createServer((req,res)=>{
 if(req.url==='/fixture.js'){
  res.setHeader('content-type','text/javascript; charset=utf-8')
  return res.end(asset)
 }
 res.setHeader('content-type','text/html; charset=utf-8')
 res.end('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script src="/fixture.js"></script>')
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const origin='http://127.0.0.1:'+server.address().port
const plan=browserEvidencePlan({root,fixture:'register-shift-payment-labels',bundleUrl:origin+'/fixture.js',
 tracked:['components/crew/staff-register-shift.tsx','lib/venue/staff-register-shift.ts']})
const {outputFiles}=await build({
 absWorkingDir:root,bundle:true,write:false,jsx:'automatic',outfile:'fixture.js',...plan.buildOptions,
 stdin:{sourcefile:'staff-shift-report.tsx',resolveDir:root,loader:'tsx',contents:`
 import {createRoot} from 'react-dom/client'
 import {StaffRegisterShiftPanel} from './components/crew/staff-register-shift'
 const locale=new URLSearchParams(location.search).get('locale')
 const station=new URLSearchParams(location.search).get('station')
 const actorId='29cb844b-19f2-4c88-bffd-36030aca7a63', eventId='205d41fa-08f9-4bf1-908f-badfa2f095a5'
 const scope={station,eventId,workplaceId:'dcb0ef36-947e-43d8-9d73-3c69d8ba7ed8',workSessionId:'09f9dab3-e767-4bab-9d83-ff54650143e2'}
 const data={bar:[0,0,0,7],tokens:[1500,1500,30,0],merch:[1238,1240,0,0]}[station]
 const [originalCashSalesCents,bookedCashCents,issuedHalfUnits,redeemedHalfUnits]=data
 const totals={receiptCount:1,originalCashSalesCents,bookedCashCents,issuedHalfUnits,redeemedHalfUnits}
 window.shiftReads=0;window.mutations=0;window.readUnavailable=false
 const load=async()=>{window.shiftReads++;if(window.holdRead)await new Promise(r=>window.finishRead=r);if(window.readUnavailable)throw new Error('test read fault');return {...scope,totals:window.upperBound?{...totals,originalCashSalesCents:9007199254740987,bookedCashCents:9007199254740991,receiptCount:2}:window.invalidLedger?{...totals,receiptCount:2,...(station==='bar'?{redeemedHalfUnits:1}:station==='tokens'?{issuedHalfUnits:2}:{bookedCashCents:1250})}:totals}}
 const checkout=async()=>{window.mutations++;throw new Error('no sale in UI fixture')}
 const transport={checkout,receipt:async()=>null}
 createRoot(document.querySelector('main')).render(<StaffRegisterShiftPanel {...{actorId,scope,locale,load,transport}} loadCatalogue={async()=>null}/>)
 `},
})
asset=outputFiles.find(file=>file.path.endsWith('.js')).contents
const evidence=plan.track(outputFiles)
const labels={
 nl:['Geboekte cash','Vóór afronding','Uitgegeven bonnen','Aangenomen bonnen','Shifttotaal opnieuw laden','nl-BE'],
 fr:['Espèces enregistrées','Avant arrondi','Bons émis','Bons encaissés','Recharger le total du service','fr-BE'],
 en:['Recorded cash','Before rounding','Vouchers issued','Vouchers accepted','Reload shift total','en-GB'],
 de:['Gebuchtes Bargeld','Vor Rundung','Ausgegebene Bons','Angenommene Bons','Schichtsumme neu laden','de-DE'],
}
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [locale,[cash,before,issued,accepted,retry,region]] of Object.entries(labels))
  for(const mobile of [false,true])for(const station of ['bar','tokens','merch']){
   const context=await browser.newContext({locale,viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'})
   try{
    await context.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort())
    const page=await context.newPage()
    page.setDefaultTimeout(7500)
    await evidence?.start(page)
    await page.goto(origin+'/?locale='+locale+'&station='+station)
    const panel=page.locator('[data-staff-shift-total="verified"]')
    await panel.waitFor()
    const euro=n=>new Intl.NumberFormat(region,{style:'currency',currency:'EUR'}).format(n)
    const num=n=>new Intl.NumberFormat(region).format(n)
    const cashValue=panel.locator('[data-staff-shift-cash]')
    if(station==='bar'){
     assert.equal(await panel.getByText(cash,{exact:true}).count(),0,'paper-voucher bar must not advertise recorded cash')
     assert.equal(await cashValue.count(),0)
     assert.equal(await panel.getByText(accepted,{exact:true}).count(),1)
     assert.equal(await panel.locator('[data-staff-shift-vouchers]').textContent(),num(3.5))
    }else{
     assert.equal(await panel.getByText(cash,{exact:true}).count(),1)
     assert.equal(await cashValue.textContent(),euro(station==='tokens'?15:12.4))
    }
    if(station==='tokens'){
     assert.equal(await panel.getByText(issued,{exact:true}).count(),1)
     assert.equal(await panel.locator('[data-staff-shift-vouchers]').textContent(),num(15))
    }
    if(station==='merch'){
     assert.equal(await panel.getByText(before,{exact:true}).count(),1)
     assert.equal(await panel.locator('[data-staff-shift-before]').textContent(),euro(12.38))
    }
    const refresh=page.getByRole('button',{name:retry,exact:true})
    await page.evaluate(()=>{window.readUnavailable=true;window.holdRead=true})
    await (mobile?refresh.tap():refresh.press('Enter'))
    await page.waitForFunction(()=>typeof window.finishRead==='function')
    assert.equal(await refresh.count(),1,'The reload control must stay mounted while a read is pending')
    assert.equal(await refresh.getAttribute('aria-disabled'),'true')
    const pending=page.locator('[data-staff-shift-total="loading"]')
    await pending.waitFor()
    assert.equal(await pending.getAttribute('aria-busy'),'true')
    if(station==='bar')assert.equal(await pending.locator('[data-staff-shift-vouchers]').textContent(),num(3.5))
    else assert.equal(await pending.locator('[data-staff-shift-cash]').textContent(),euro(station==='tokens'?15:12.4))
    if(!mobile)assert.equal(await refresh.evaluate(e=>document.activeElement===e),true,'The reload button must retain keyboard focus')
    await page.keyboard.press('Enter')
    assert.equal(await page.evaluate(()=>window.shiftReads),2,'No second read while the first is pending')
    await page.evaluate(()=>{window.holdRead=false;window.finishRead()})
    await page.locator('[data-staff-shift-total="unavailable"]').waitFor()
    assert.equal(await page.locator('[data-staff-shift-cash],[data-staff-shift-vouchers]').count(),0)
    if(!mobile)assert.equal(await refresh.evaluate(e=>document.activeElement===e),true,'Read failure must not strand keyboard focus')
    await page.evaluate(()=>window.readUnavailable=false)
    await (mobile?refresh.tap():page.keyboard.press('Enter'))
    await panel.waitFor()
    assert.deepEqual(await page.evaluate(()=>[window.shiftReads,window.mutations]),[3,0])
    await page.evaluate(()=>window.invalidLedger=true)
    await (mobile?refresh.tap():page.keyboard.press('Enter'))
    await page.locator('[data-staff-shift-total="unavailable"]').waitFor()
    assert.equal(await page.locator('[data-staff-shift-cash],[data-staff-shift-vouchers]').count(),0)
    await page.evaluate(()=>window.invalidLedger=false)
    await (mobile?refresh.tap():page.keyboard.press('Enter'))
    await panel.waitFor()
    assert.deepEqual(await page.evaluate(()=>[window.shiftReads,window.mutations]),[5,0])
    if(station!=='bar'){
     await page.evaluate(()=>window.upperBound=true)
     await (mobile?refresh.tap():page.keyboard.press('Enter'))
     await page.waitForFunction(()=>window.shiftReads===6)
     await panel.waitFor()
     const localizedEuro=(fraction)=>new Intl.NumberFormat(region,{style:'currency',currency:'EUR'}).formatToParts(90071992547409)
      .map(part=>part.type==='fraction'?fraction:part.value).join('')
     assert.equal(await panel.locator('[data-staff-shift-cash]').textContent(),localizedEuro('91'),'recorded cash remains exact at the upper supported bound')
     if(station==='merch')assert.equal(await panel.locator('[data-staff-shift-before]').textContent(),localizedEuro('87'),'before-rounding amount retains exact cents too')
     assert.equal(await page.evaluate(()=>window.mutations),0)
    }
    const completedReads=await page.evaluate(()=>window.shiftReads)
    await page.evaluate(()=>{
     const now=Date.now.bind(Date)
     Date.now=()=>now()+15000
     Object.defineProperty(navigator,'onLine',{configurable:true,value:false})
     Object.defineProperty(document,'visibilityState',{configurable:true,value:'visible'})
     window.dispatchEvent(new Event('focus'))
    })
    assert.equal(await page.evaluate(()=>window.shiftReads),completedReads,'Offline focus must not automatically request shift totals')
    await page.evaluate(()=>{
     Object.defineProperty(navigator,'onLine',{configurable:true,value:true})
     Object.defineProperty(document,'visibilityState',{configurable:true,value:'hidden'})
     window.dispatchEvent(new Event('online'))
    })
    assert.equal(await page.evaluate(()=>window.shiftReads),completedReads,'Hidden register must wait to refresh after reconnect')
    await page.evaluate(()=>{
     Object.defineProperty(document,'visibilityState',{configurable:true,value:'visible'})
     window.dispatchEvent(new Event('online'))
     document.dispatchEvent(new Event('visibilitychange'))
     window.dispatchEvent(new Event('focus'))
    })
    await page.waitForFunction(count=>window.shiftReads===count+1,completedReads)
    await panel.waitFor()
    assert.deepEqual(await page.evaluate(()=>[window.shiftReads,window.mutations]),[completedReads+1,0])
    await evidence?.finish(page)
    console.log(JSON.stringify({locale,mobile,station,correctPaymentLabels:true,readOnlyRecovery:true,stableReloadControl:true,confirmedTotalsVisibleDuringRefresh:true,contradictoryTotalsRecover:true,autoRecheckAfterReconnect:true}))
   }finally{await context.close()}
  }
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
