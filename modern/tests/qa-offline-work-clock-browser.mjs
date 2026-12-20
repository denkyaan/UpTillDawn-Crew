import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFileSync} from 'node:fs'
import {chromium} from 'playwright'
import {resolve} from 'node:path'
import {offlineInlineScriptEvidence} from '../tooling/html-inline-coverage.mjs'

const read=name=>readFileSync(new URL('../../public/'+name,import.meta.url))
const before=process.env.UPT_OFFLINE_CLOCK_BEFORE==='1',html=read('offline.html')
const duplicateBefore=process.env.UPT_OFFLINE_CLOCK_DUPLICATE_BEFORE==='1'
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
const evidence=before||duplicateBefore?null:offlineInlineScriptEvidence({
 root:resolve(import.meta.dirname,'../..'),path:'public/offline.html',fixture:'offline-inline-work-clock',documentUrl:origin+'/operations',
})
const labels={
 nl:['WERK STARTEN','WERK STOPPEN','WERK ACTIEF','PAUZE STARTEN','Vraag starturen online aan via QR.','Vraag stopuren online aan via QR.','CONTROLE NODIG'],
 en:['START WORK','STOP WORK','WORK IN PROGRESS','START BREAK','Request your start time online via QR.','Request your end time online via QR.','REVIEW NEEDED'],
 fr:['COMMENCER LE TRAVAIL','TERMINER LE TRAVAIL','TRAVAIL EN COURS','COMMENCER LA PAUSE','Demandez votre heure de début en ligne via QR.','Demandez votre heure de fin en ligne via QR.','VÉRIFICATION NÉCESSAIRE'],
 de:['ARBEIT STARTEN','ARBEIT BEENDEN','ARBEIT LÄUFT','PAUSE STARTEN','Beantrage deine Startzeit online per QR.','Beantrage deine Endzeit online per QR.','PRÜFUNG ERFORDERLICH'],
}
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [locale,[start,stop,active,pause,qrStart,qrStop,needsReview]] of Object.entries(labels))for(const mobile of [false,true]){
  if((before||duplicateBefore)&&(locale!=='nl'||mobile))continue
  const ctx=await browser.newContext({locale,serviceWorkers:'allow',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
  try{
   const external=[]
   await ctx.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():(external.push(r.request().url()),r.abort()))
   const page=await ctx.newPage(), activate=target=>mobile?target.tap():target.click()
   page.setDefaultTimeout(7500)
   await page.goto(origin+'/setup')
   const seed=async mode=>page.evaluate(async mode=>{
    const open=(name,version,setup)=>new Promise((resolve,reject)=>{
     const r=indexedDB.open(name,version)
     r.onupgradeneeded=()=>setup(r.result);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)
    })
    const write=(db,stores,run)=>new Promise((resolve,reject)=>{
     const tx=db.transaction(stores,'readwrite');run(tx)
     tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error)
    })
    const userId='qa-personnel',event_id='sample-event',workplace_id='sample-workplace',shift_id='sample-shift'
    const shell=await open('uptilldawn-offline-shell',1,db=>{db.createObjectStore('meta',{keyPath:'key'});db.createObjectStore('snapshots',{keyPath:'userId'})})
    await write(shell,['meta','snapshots'],tx=>{
     tx.objectStore('meta').put({key:'activeUserId',value:userId})
     tx.objectStore('snapshots').put({userId,savedAt:'2026-01-02T13:14:00Z',events:[{id:event_id,name:'Fixture event'}],workplaces:[{id:workplace_id,event_id,name:'Fixture workplace'}],
      shifts:[{id:shift_id,event_id,workplace_id,scheduled_start:'2026-01-02T12:00:00Z',scheduled_end:'2026-01-02T16:00:00Z'},
       ...(mode==='transition'?[{id:'other-shift',event_id,workplace_id:'other-workplace',scheduled_start:'2026-01-02T12:00:00Z',scheduled_end:'2026-01-02T16:00:00Z'}]:[])],checkins:[{event_id,workplace_id,status:'approved'}],
      activeSession:['confirmed','legacy-stop','server-break','transition'].includes(mode)?{id:'confirmed-session',event_id,shift_id}:null,
      activeBreak:mode==='server-break'?{id:'confirmed-break',work_session_id:'confirmed-session'}:null})
    })
    shell.close()
    const operations=await open('uptilldawn-operations',2,db=>{db.createObjectStore('operations',{keyPath:'id'});db.createObjectStore('uploads',{keyPath:'id'})})
    await write(operations,'operations',tx=>{
     const store=tx.objectStore('operations');store.clear()
     if(mode==='legacy-start'||mode==='legacy-stop')store.put({id:'historic-item',userId,type:mode==='legacy-start'?'start_work':'stop_work',createdAt:Date.now(),attempts:0,payload:{event_id,shift_id,session_id:'confirmed-session'}})
    });operations.close()
   },mode)
   await seed('start')
   await page.evaluate(async()=>{await navigator.serviceWorker.register('/sw.js');await navigator.serviceWorker.ready})
   await page.waitForFunction(()=>navigator.serviceWorker.controller)
   const visit=async()=>{await evidence?.start(page);await page.goto(origin+'/operations');await page.locator('#shiftBody').getByText('Fixture event · Fixture workplace',{exact:true}).waitFor()}
   const readQueue=()=>page.evaluate(async()=>await new Promise((resolve,reject)=>{
    const r=indexedDB.open('uptilldawn-operations',2)
    r.onsuccess=()=>{const q=r.result.transaction('operations').objectStore('operations').getAll();q.onsuccess=()=>{r.result.close();resolve(q.result)};q.onerror=()=>reject(q.error)}
    r.onerror=()=>reject(r.error)
   }))
   await visit()
   if(before){
    await page.getByRole('button',{name:start,exact:true}).waitFor()
    await seed('legacy-start');await visit()
    await page.locator('#statusBody').getByText(active,{exact:true}).waitFor()
    console.log('Reproduced retired offline start prompt and local queue overriding last confirmed work status')
    continue
   }
   await page.getByText(qrStart,{exact:true}).waitFor()
   assert.equal(await page.getByRole('button',{name:start,exact:true}).count(),0)
   await evidence?.finish(page)
   await seed('legacy-start');await visit()
   assert.equal(await page.locator('#statusBody').getByText(active,{exact:true}).count(),0)
   await page.locator('#queueBody').getByText(needsReview,{exact:false}).waitFor()
   assert.deepEqual((await readQueue()).map(row=>row.type),['start_work'])
   await evidence?.finish(page)
   await seed('legacy-stop');await visit()
   await page.locator('#statusBody').getByText(active,{exact:true}).waitFor()
   await page.getByText(qrStop,{exact:true}).waitFor()
   assert.equal(await page.getByRole('button',{name:stop,exact:true}).count(),0)
   assert.equal(await page.getByRole('button',{name:pause,exact:true}).isDisabled(),true)
   assert.deepEqual((await readQueue()).map(row=>row.type),['stop_work'])
   await evidence?.finish(page)
   await seed('confirmed');await visit()
   const startPause=page.getByRole('button',{name:pause,exact:true})
   const otherPage=await ctx.newPage()
   await otherPage.goto(origin+'/operations')
   const staleStart=otherPage.getByRole('button',{name:pause,exact:true})
   await staleStart.waitFor()
   await startPause.evaluate(control=>{control.click();control.click()})
   await page.locator('#queueBody').getByText('start_break',{exact:false}).first().waitFor()
   await (mobile?staleStart.tap():staleStart.click())
   await otherPage.locator('#queueBody').getByText('start_break',{exact:false}).first().waitFor()
   const queued=await readQueue()
   if(duplicateBefore){
    assert.ok(queued.length>1,'expected repeated offline clicks to duplicate the break start')
    console.log('Reproduced multiple queued break starts from two offline tabs:',queued.length)
    continue
   }
   assert.equal(queued.length,1)
   assert.equal(queued[0].type,'start_break')
   assert.deepEqual(queued[0].payload,{session_id:'confirmed-session'})
   const stopPause=page.locator('#statusBody button')
   await stopPause.evaluate(control=>{control.click();control.click()})
   await page.locator('#queueBody').getByText('stop_break',{exact:false}).waitFor()
   const stopped=(await readQueue()).sort((a,b)=>a.createdAt-b.createdAt)
   assert.deepEqual(stopped.map(row=>row.type),['start_break','stop_break'])
   assert.deepEqual(stopped[1].payload,{break_operation_id:queued[0].id})
   await activate(page.getByRole('button',{name:pause,exact:true}))
   await page.locator('#queueBody').getByText('start_break',{exact:false}).nth(1).waitFor()
   const next=(await readQueue()).sort((a,b)=>a.createdAt-b.createdAt)
   assert.deepEqual(next.map(row=>row.type),['start_break','stop_break','start_break'])
   assert.notEqual(next[2].id,next[0].id)
   const staleStop=otherPage.locator('#statusBody button')
   await (mobile?staleStop.tap():staleStop.click())
   await otherPage.locator('#queueBody').getByText('start_break',{exact:false}).nth(1).waitFor()
   assert.deepEqual((await readQueue()).sort((a,b)=>a.createdAt-b.createdAt),next)
   await evidence?.finish(page)
   await seed('server-break')
   await visit()
   await page.evaluate(()=>{
    const original=IDBObjectStore.prototype.getAll
    IDBObjectStore.prototype.getAll=function(...args){
     const result=original.apply(this,args)
     if(this.name==='operations'&&this.transaction.mode==='readwrite'){
      IDBObjectStore.prototype.getAll=original
      this.transaction.abort()
     }
     return result
    }
   })
   const confirmedStop=page.locator('#statusBody button')
   await activate(confirmedStop)
   await page.locator('#statusBody').getByRole('alert').waitFor()
   assert.deepEqual(await readQueue(),[],'aborted writes must remain visibly retryable and not store a pause')
   await activate(confirmedStop)
   await page.locator('#queueBody').getByText('stop_break',{exact:false}).waitFor()
   const [serverStop]=await readQueue()
   assert.deepEqual(serverStop.payload,{break_id:'confirmed-break'})
   assert.equal(await page.locator('#statusBody').getByRole('alert').count(),0)
   await evidence?.finish(page)
   await seed('transition');await visit()
   await otherPage.goto(origin+'/operations')
   const transition=page.locator('#shiftBody button'),staleTransition=otherPage.locator('#shiftBody button')
   await staleTransition.waitFor()
   const errors=[];page.on('pageerror',err=>errors.push(err.message))
   await page.evaluate(()=>{
    const put=IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put=function(...args){
     const result=put.apply(this,args)
     if(this.name==='operations'&&args[0]?.type==='transition'){
      IDBObjectStore.prototype.put=put
      this.transaction.abort()
     }
     return result
    }
   })
   await activate(transition)
   await page.locator('#shiftBody').getByRole('alert').waitFor({timeout:2000})
   assert.equal(await transition.isEnabled(),true)
   assert.deepEqual(await readQueue(),[])
   await transition.evaluate(control=>{control.click();control.click()})
   await page.locator('#queueBody').getByText('transition',{exact:false}).waitFor()
   await (mobile?staleTransition.tap():staleTransition.click())
   await otherPage.locator('#queueBody').getByText('transition',{exact:false}).first().waitFor()
   const changed=await readQueue()
   assert.equal(changed.length,1)
   assert.deepEqual(changed[0].payload,{session_id:'confirmed-session',workplace_id:'other-workplace'})
   assert.deepEqual(errors,[])
   assert.deepEqual(external,[])
   await evidence?.finish(page)
   console.log('PASS offline clock deduplicates pauses and workplace changes, and recovers failed writes',locale,mobile?'mobile':'desktop')
  }finally{await ctx.close()}
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
