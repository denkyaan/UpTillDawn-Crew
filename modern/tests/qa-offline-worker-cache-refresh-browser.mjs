import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {chromium} from 'playwright'

const root=resolve(import.meta.dirname,'../..')
const worker=readFileSync(resolve(root,'public/sw.js'),'utf8')
const script=readFileSync(resolve(root,'public/offline-content.js'),'utf8')
const active=worker.match(/const CACHE='(uptilldawn-public-v\d+)'/)?.[1]
assert.ok(active)
const previous=active.replace(/\d+$/,version=>String(Number(version)-1))
assert.notEqual(active,previous)
let release=false
const server=createServer((req,res)=>{
 res.setHeader('cache-control','no-store')
 if(req.url==='/sw.js'){
  res.setHeader('content-type','text/javascript')
  return res.end(release?worker:worker.replace(active,previous))
 }
 if(req.url==='/offline-content.js'){
  res.setHeader('content-type','text/javascript')
  return res.end(release?script:'window.fixtureOldOffline=true;')
 }
 if(['/','/offline.html','/offline-public.html','/up-till-dawn-mark.webp'].includes(req.url)){
  res.setHeader('content-type','text/html')
  return res.end('<main>Local worker fixture</main>')
 }
 res.statusCode=404;res.end()
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const origin='http://127.0.0.1:'+server.address().port
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 const page=await browser.newPage({serviceWorkers:'allow'});page.setDefaultTimeout(7500)
 await page.goto(origin)
 await page.evaluate(async()=>{window.fixtureRegistration=await navigator.serviceWorker.register('/sw.js');await navigator.serviceWorker.ready})
 await page.waitForFunction(()=>navigator.serviceWorker.controller)
 assert.equal(await page.evaluate(async()=>await (await fetch('/offline-content.js')).text()),'window.fixtureOldOffline=true;')
 release=true
 await page.evaluate(()=>window.fixtureRegistration.update())
 await page.waitForFunction(()=>window.fixtureRegistration.waiting)
 assert.equal(await page.evaluate(async()=>await (await fetch('/offline-content.js')).text()),'window.fixtureOldOffline=true;')
 await page.evaluate(()=>window.fixtureRegistration.waiting.postMessage({type:'UPT_ACTIVATE_UPDATE'}))
 let keys=[]
 for(let i=0;i<60;i++){
  const state=await page.evaluate(async()=>({state:window.fixtureRegistration.active?.state,keys:await caches.keys()}))
  keys=state.keys
  if(state.state==='activated'&&keys.length===1&&keys[0]===active)break
  await new Promise(resolve=>setTimeout(resolve,25))
 }
 assert.deepEqual(keys,[active])
 assert.equal(await page.evaluate(async()=>await (await fetch('/offline-content.js')).text()),script)
 console.log('PASS actual local Worker updates cached offline actions only after safe activation')
}finally{await browser?.close();await new Promise(r=>server.close(r))}
