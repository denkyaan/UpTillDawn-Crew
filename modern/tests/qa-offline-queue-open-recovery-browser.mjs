import {chromium} from 'playwright'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFileSync} from 'node:fs'

const html=readFileSync(new URL('../../public/offline.html',import.meta.url))
const labels={
 nl:['Offline opslag kon niet worden geopend.','PAUZE STARTEN'],
 fr:['Impossible d’ouvrir le stockage hors ligne.','COMMENCER LA PAUSE'],
 en:['Could not open offline storage.','START BREAK'],
 de:['Offline-Speicher konnte nicht geöffnet werden.','PAUSE STARTEN'],
}
const s=createServer((req,res)=>{
 if(req.url==='/operations'){
  res.setHeader('content-type','text/html; charset=utf-8');return res.end(html)
 }
 res.end('<main></main>')
})
await new Promise(r=>s.listen(0,'127.0.0.1',r))
const origin='http://127.0.0.1:'+s.address().port
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']})
try{
 for(const [locale,[unavailable,pause]] of Object.entries(labels))for(const mobile of [false,true]){
 const ctx=await browser.newContext({locale,viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
 try{
 await ctx.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort())
 const legacy=await ctx.newPage();await legacy.goto(origin)
 await legacy.evaluate(async()=>{
  window.v1=await new Promise((resolve,reject)=>{
   const open=indexedDB.open('uptilldawn-operations',1)
   open.onupgradeneeded=()=>open.result.createObjectStore('operations',{keyPath:'id'})
   open.onsuccess=()=>resolve(open.result);open.onerror=()=>reject(open.error)
  })
  const shell=await new Promise((resolve,reject)=>{
   const open=indexedDB.open('uptilldawn-offline-shell',1)
   open.onupgradeneeded=()=>{
    open.result.createObjectStore('snapshots',{keyPath:'userId'})
    open.result.createObjectStore('meta',{keyPath:'key'})
   }
   open.onsuccess=()=>resolve(open.result);open.onerror=()=>reject(open.error)
  })
  await new Promise(resolve=>{
   const t=shell.transaction(['meta','snapshots'],'readwrite')
   t.objectStore('meta').put({key:'activeUserId',value:'fixture'})
   t.objectStore('snapshots').put({userId:'fixture',activeSession:{id:'session',event_id:'event'},savedAt:1,events:[]})
   t.oncomplete=resolve
  });shell.close()
 })
 const page=await ctx.newPage();await page.goto(origin+'/operations')
 await page.locator('#statusBody[role="alert"]').getByText(unavailable,{exact:true}).waitFor({timeout:4000})
 await page.locator('#queueBody').getByText(unavailable,{exact:true}).waitFor()
 assert.equal(await page.locator('#statusBody button').count(),0)
 await legacy.evaluate(()=>window.v1.close())
 // The abandoned open must not upgrade/replay on its own. Opening v1
 // after it completes remains legal, proving the late upgrade was aborted.
 const lateVersion=await legacy.evaluate(()=>new Promise((resolve,reject)=>{
  const request=indexedDB.open('uptilldawn-operations',1)
  request.onsuccess=()=>{const db=request.result;resolve(db.version);db.close()}
  request.onerror=()=>reject(request.error)
 }))
 assert.equal(lateVersion,1)
 assert.equal(await page.locator('#statusBody').textContent(),unavailable)
 const retry=page.locator('.fixed button')
 await Promise.all([page.waitForNavigation(),mobile?retry.tap():retry.click()])
 const action=page.getByRole('button',{name:pause,exact:true})
 await action.waitFor()
 assert.equal(await action.isEnabled(),true)
 assert.equal(await page.locator('#statusBody[role="alert"]').count(),0)
 await (mobile?action.tap():action.click())
 await page.locator('#queueBody').getByText('start_break',{exact:false}).waitFor()
 // An open connection is not enough: a write in another tab can block
 // the initial read transaction after the two version checks have passed.
 await legacy.evaluate(async()=>{
  const db=await new Promise((ok,no)=>{
   const r=indexedDB.open('uptilldawn-operations',2)
   r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)
  })
  const tx=db.transaction('operations','readwrite'),store=tx.objectStore('operations')
  window.releaseReadLock=()=>{tx.abort();db.close()}
  await new Promise(ok=>{
   const keep=()=>{const r=store.get('fixture-lock');r.onsuccess=()=>{keep();ok()}}
   keep()
  })
 })
 try{
  await page.reload()
  await page.locator('#statusBody[role="alert"]').getByText(unavailable,{exact:true}).waitFor({timeout:5500})
  assert.equal(await page.locator('#statusBody button').count(),0)
 }finally{await legacy.evaluate(()=>window.releaseReadLock())}
 await Promise.all([page.waitForNavigation(),mobile?retry.tap():retry.click()])
 await page.locator('#queueBody').getByText('start_break',{exact:false}).waitFor()
 assert.equal(await page.locator('#queueBody').getByText('start_break',{exact:false}).count(),1)
 console.log('PASS offline storage recovers retained operations after a blocked upgrade or read',locale,mobile?'mobile':'desktop')
 }finally{await ctx.close()}
 }
}finally{await browser.close();await new Promise(r=>s.close(r))}
