import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFileSync} from 'node:fs'
import {chromium} from 'playwright'
import {resolve} from 'node:path'
import {offlineInlineScriptEvidence} from '../tooling/html-inline-coverage.mjs'

const read=name=>readFileSync(new URL('../../public/'+name,import.meta.url))
const before=process.env.UPT_OFFLINE_URGENT_BEFORE==='1',html=read('offline.html')
const server=createServer((req,res)=>{
 if(req.url==='/setup')return res.end('<main></main>')
 if(req.url==='/offline.html'||req.url==='/offline-public.html'){
  res.setHeader('content-type','text/html; charset=utf-8');return res.end(req.url==='/offline.html'?html:read('offline-public.html'))
 }
 if(req.url==='/offline-content.js'||req.url==='/sw.js'){
  res.setHeader('content-type','text/javascript; charset=utf-8');return res.end(read(req.url.slice(1)))
 }
 if(req.url==='/up-till-dawn-mark.webp')return res.end('local fixture')
 if(req.url==='/operations')return req.socket.destroy()
 res.statusCode=404;res.end()
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const origin='http://127.0.0.1:'+server.address().port
const evidence=before?null:offlineInlineScriptEvidence({
 root:resolve(import.meta.dirname,'../..'),path:'public/offline.html',fixture:'offline-inline-urgent-receipt',documentUrl:origin+'/operations',
})

const messages={
 nl:'URGENT-melding lokaal bewaard.',
 fr:'Signalement URGENT enregistré localement.',
 en:'URGENT report saved locally.',
 de:'DRINGENDE Meldung lokal gespeichert.',
}
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [locale,confirmed] of Object.entries(messages)){
  if(before&&locale!=='nl')break
  await Promise.all((before?[false]:[false,true]).map(async mobile=>{
  const ctx=await browser.newContext({locale,serviceWorkers:'allow',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
  try{
   const external=[]
   await ctx.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():(external.push(r.request().url()),r.abort()))
   const page=await ctx.newPage()
   page.setDefaultTimeout(7500)
   await page.addInitScript(()=>{
    Object.defineProperty(navigator,'geolocation',{configurable:true,value:{getCurrentPosition(_success,fail){setTimeout(()=>fail({code:1}),40)}}})
    const getAll=IDBObjectStore.prototype.getAll
    IDBObjectStore.prototype.getAll=function(...args){
     const result=getAll.apply(this,args)
     if(this.name==='operations'&&window.fixtureReadDown){
      window.fixtureReadDown=false
      queueMicrotask(()=>this.transaction.abort())
     }
     return result
    }
   })
   await page.goto(origin+'/setup')
   await page.evaluate(async()=>{
    const r=indexedDB.open('uptilldawn-offline-shell',1)
    r.onupgradeneeded=()=>{r.result.createObjectStore('meta',{keyPath:'key'});r.result.createObjectStore('snapshots',{keyPath:'userId'})}
    await new Promise((resolve,reject)=>{
     r.onerror=()=>reject(r.error)
     r.onsuccess=()=>{
      const db=r.result,tx=db.transaction(['meta','snapshots'],'readwrite')
      tx.objectStore('meta').put({key:'activeUserId',value:'qa-personnel'})
      tx.objectStore('snapshots').put({userId:'qa-personnel',savedAt:'2026-01-02T13:14:00Z',events:[{id:'sample-event',name:'Fixture event'}],workplaces:[],shifts:[]})
      tx.oncomplete=()=>{db.close();resolve()}
      tx.onerror=()=>reject(tx.error)
     }
    })
   })
   await page.evaluate(async()=>{await navigator.serviceWorker.register('/sw.js');await navigator.serviceWorker.ready})
   await page.waitForFunction(()=>navigator.serviceWorker.controller)
   await evidence?.start(page)
   await page.goto(origin+'/operations')
   const form=page.locator('#urgentForm'), message=form.locator('#urgentMessage'),result=page.locator('#urgentResult')
   await form.locator('#urgentEvent option[value="sample-event"]').waitFor({state:'attached'})
   await form.locator('#urgentEvent').selectOption('sample-event')
   await message.fill('Synthetic urgent report only')
   const read=()=>page.evaluate(async()=>await new Promise((resolve,reject)=>{
    const r=indexedDB.open('uptilldawn-operations',2)
    r.onsuccess=()=>{const q=r.result.transaction('operations').objectStore('operations').getAll();q.onsuccess=()=>{r.result.close();resolve(q.result)};q.onerror=()=>reject(q.error)}
    r.onerror=()=>reject(r.error)
   }))
   await form.evaluate(el=>{el.requestSubmit();el.requestSubmit()})
   await result.getByText(confirmed,{exact:false}).waitFor()
   if(before){
    await page.waitForFunction(()=>document.querySelector('#queueBody').textContent.includes('2 actie(s)'))
    assert.equal((await read()).length,2)
    console.log('Reproduced identical urgent offline reports queued twice on duplicate submit')
    return
   }
   assert.equal((await read()).length,1)
   const locker=await ctx.newPage()
   try{
    await locker.goto(origin+'/setup')
    await locker.evaluate(async()=>{
     const db=await new Promise((ok,no)=>{
      const r=indexedDB.open('uptilldawn-operations',2)
      r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)
     })
     const tx=db.transaction('operations','readwrite'),store=tx.objectStore('operations')
     window.releaseUrgentQueue=()=>{tx.abort();db.close()}
     await new Promise(ok=>{
      const keep=()=>{const r=store.get('fixture-lock');r.onsuccess=()=>{keep();ok()}}
      keep()
     })
    })
    await form.locator('#urgentEvent').selectOption('sample-event')
    await message.fill('Locked synthetic incident draft')
    await (mobile?form.locator('button[type=submit]').tap():form.locator('button[type=submit]').click())
    await result.and(page.locator('.bad')).waitFor({timeout:6500})
    assert.equal(await message.inputValue(),'Locked synthetic incident draft')
    assert.equal(await form.locator('button[type=submit]').isEnabled(),true)
    await locker.evaluate(()=>window.releaseUrgentQueue())
    assert.equal((await read()).length,1,'Aborted incident must not appear after release')
   }finally{await locker.close()}
   await form.locator('#urgentEvent').selectOption('sample-event')
   await message.fill('A different synthetic report')
   await page.evaluate(()=>{window.fixtureReadDown=true})
   await (mobile?form.locator('button[type=submit]').tap():form.locator('button[type=submit]').click())
   await result.getByText(confirmed,{exact:false}).waitFor()
   assert.equal(await message.inputValue(),'')
   const queue=(await read()).filter(op=>op.type==='incident')
   assert.equal(queue.length,2)
   assert.notEqual(queue[0].payload.message,queue[1].payload.message)
   assert.deepEqual(external,[])
   await evidence?.finish(page)
   console.log('PASS offline urgent save is single and durable even if the status refresh fails',locale,mobile?'mobile':'desktop')
  }finally{await ctx.close()}
  }))
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
