import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')
const before=process.env.UPT_EARLIER_RECEIPT_BEFORE==='1'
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
const plan=browserEvidencePlan({root,fixture:'staff-earlier-receipt-retry',bundleUrl:origin+'/fixture.js',
 tracked:['components/crew/staff-earlier-register-receipts.tsx','lib/venue/register-checkout-intent.ts']})
const {outputFiles}=await build({
 absWorkingDir:root,bundle:true,write:false,jsx:'automatic',outfile:'fixture.js',...plan.buildOptions,
 stdin:{sourcefile:'staff-earlier-receipts.tsx',resolveDir:root,loader:'tsx',contents:`
 import {createRoot} from 'react-dom/client'
 import {StaffEarlierRegisterReceipts} from './components/crew/staff-earlier-register-receipts'
 import {registerPendingKey} from './lib/venue/register-checkout-intent'
 const locale=new URLSearchParams(location.search).get('locale')
 const actorId='29cb844b-19f2-4c88-bffd-36030aca7a63', eventId='205d41fa-08f9-4bf1-908f-badfa2f095a5'
 const scope={eventIds:[eventId],active:null}
 const token={station:'tokens',eventId,workplaceId:'dcb0ef36-947e-43d8-9d73-3c69d8ba7ed8',workSessionId:'09f9dab3-e767-4bab-9d83-ff54650143e2',requestId:'f80f2146-6243-4f37-8739-4eff9981c62b'}
 const merch={...token,station:'merch',workplaceId:'7312a80f-4359-47aa-9e90-d5fe174ac75b',requestId:'a928663d-2560-48d8-8ba2-45c062c30bb9'}
 const names={tokens:'Fixture Tokens',bar:'Fixture Drank',merch:'Fixture Merch'}
 const keyOf=Storage.prototype.key, read=Storage.prototype.getItem, local=window.localStorage
 local.clear()
 for(const reference of [merch,token])local.setItem(registerPendingKey(actorId,reference),JSON.stringify({v:1,reference,receiptId:null}))
 window.fixtureFault='all'
 window.fixtureReads=[]
 window.fixtureScans=0
 Storage.prototype.key=function(index){
  if(this===local)window.fixtureScans++
  if(this===local&&window.fixtureFault==='all')throw Error('Storage unavailable')
  const key=keyOf.call(this,index)
  if(this===local&&window.fixtureFault==='key'&&key===registerPendingKey(actorId,merch))throw Error('Storage key temporarily unavailable')
  return key
 }
 Storage.prototype.getItem=function(key){
  if(this===local&&window.fixtureFault==='merch'&&key===registerPendingKey(actorId,merch))throw Error('Receipt temporarily unreadable')
  return read.call(this,key)
 }
 const receipt=async reference=>{
  window.fixtureReads.push(reference.requestId)
  return {status:'closed-unbooked',closure:{status:'closed-unbooked',...reference}}
 }
 createRoot(document.querySelector('main')).render(<StaffEarlierRegisterReceipts {...{actorId,scope,locale,receipt,names}}/>)
 `},
})
asset=outputFiles.find(file=>file.path.endsWith('.js')).contents
const evidence=plan.track(outputFiles)
const labels={
 nl:['Eerdere bonnetjes konden niet volledig worden gelezen. Reken een onbevestigde bestelling niet opnieuw af.','Bonnetjes opnieuw laden'],
 fr:['Impossible de lire tous les anciens reçus. N’encaissez pas à nouveau une commande non confirmée.','Recharger les reçus'],
 en:['Earlier receipts could not all be read. Do not check out an unconfirmed order again.','Reload receipts'],
 de:['Nicht alle früheren Belege konnten geladen werden. Rechne eine unbestätigte Bestellung nicht erneut ab.','Belege erneut laden'],
}
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [locale,[warning,retry]] of Object.entries(labels))for(const mobile of [false,true]){
  if(before&&(locale!=='nl'||mobile))continue
  const context=await browser.newContext({locale,viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'})
  try{
   const external=[]
   await context.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():(external.push(r.request().url()),r.abort()))
   const page=await context.newPage()
   page.setDefaultTimeout(7500)
   const hit=target=>mobile?target.tap():target.click()
   await evidence?.start(page)
   await page.goto(origin+'/?locale='+locale)
   const alert=page.getByRole('alert').filter({hasText:warning})
   if(before){
    await page.waitForFunction(()=>window.fixtureScans>0)
    assert.equal(await alert.count(),0)
    assert.equal(await page.locator('[data-staff-earlier-register]').count(),0)
    assert.deepEqual(await page.evaluate(()=>window.fixtureReads),[])
    console.log('Reproduced prior receipt scan failure with neither the saved receipt nor any warning')
    continue
   }
   await alert.waitFor()
   const recheck=page.getByRole('button',{name:retry,exact:true})
   await page.evaluate(()=>{window.fixtureFault='merch'})
   await hit(recheck)
   const panel=page.locator('[data-staff-earlier-register]')
   await panel.waitFor()
   await alert.waitFor()
   await hit(panel.locator('summary'))
   await panel.getByRole('button',{name:/Fixture Tokens/}).waitFor()
   assert.equal(await panel.getByRole('button',{name:/Fixture Merch/}).count(),0)
   assert.deepEqual(await page.evaluate(()=>window.fixtureReads),[])
   await page.evaluate(()=>{window.fixtureFault='key'})
   await hit(recheck)
   await alert.waitFor()
   const tokens=panel.getByRole('button',{name:/Fixture Tokens/})
   await hit(tokens)
   await panel.locator('[data-staff-earlier-result="closed-unbooked"]').waitFor()
   assert.deepEqual(await page.evaluate(()=>window.fixtureReads),['f80f2146-6243-4f37-8739-4eff9981c62b'])
   await page.evaluate(()=>{window.fixtureFault=null})
   await hit(recheck)
   await alert.waitFor({state:'detached'})
   const merch=panel.getByRole('button',{name:/Fixture Merch/})
   await hit(merch)
   await merch.locator('..').locator('[data-staff-earlier-result="closed-unbooked"]').waitFor()
   assert.deepEqual(await page.evaluate(()=>window.fixtureReads),['f80f2146-6243-4f37-8739-4eff9981c62b','a928663d-2560-48d8-8ba2-45c062c30bb9'])
   await page.evaluate(()=>{window.fixtureFault='merch';window.dispatchEvent(new Event('focus'))})
   await alert.waitFor()
   await page.evaluate(()=>{window.fixtureFault=null;window.dispatchEvent(new Event('focus'))})
   await alert.waitFor({state:'detached'})
   assert.deepEqual(await page.evaluate(()=>window.fixtureReads),['f80f2146-6243-4f37-8739-4eff9981c62b','a928663d-2560-48d8-8ba2-45c062c30bb9'])
   assert.deepEqual(external,[])
   await evidence?.finish(page)
   console.log('PASS earlier cashier receipt scan warns and recovers without repeating checkout',locale,mobile?'mobile':'desktop')
  }finally{await context.close()}
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
