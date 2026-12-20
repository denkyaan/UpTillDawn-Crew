import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {dirname,relative,resolve} from 'node:path'
import {addSegment,GenMapping,setSourceContent,toEncodedMap} from '@jridgewell/gen-mapping'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..'),origin='http://127.0.0.1:39597'
const sourcePath='public/offline-content.js',bundleUrl=origin+'/offline-content.js'
const source=readFileSync(resolve(root,sourcePath),'utf8')
assert.equal(readFileSync(resolve(root,'modern',sourcePath),'utf8'),source,'Main and the original app must serve the same offline renderer')
const plan=browserEvidencePlan({root,fixture:'offline-shell-actions',tracked:[sourcePath],bundleUrl})
const output=plan.buildOptions.outfile
const evidence=output?(()=>{
 const map=new GenMapping({file:'offline-content.js'}),path=relative(dirname(output),resolve(root,sourcePath))
 setSourceContent(map,path,source)
 for(const [line,text] of source.split('\n').entries()){
  const column=text.search(/\S/)
  if(column>=0)addSegment(map,line,column,path,line,column)
 }
 return plan.track([{path:output,text:source},{path:output+'.map',text:JSON.stringify(toEncodedMap(map))}])
})():null
const before=process.env.UPT_OFFLINE_SHELL_BEFORE==='1', userId='qa-personnel',documentName='Fictief offline bestand'
const copy={
 nl:['Afvinken','Inchecken +1','Cash +1','Actie kon niet lokaal worden bewaard. Probeer opnieuw.'],
 fr:['Cocher','Enregistrer une entrée +1','Espèces +1','Impossible d’enregistrer l’action localement. Réessayez.'],
 en:['Check off','Check in +1','Cash +1','Could not save this action locally. Try again.'],
 de:['Abhaken','Einchecken +1','Bar +1','Aktion konnte nicht lokal gespeichert werden. Versuche es erneut.'],
}
const queuedCopy={nl:'WACHT OP SYNC',fr:'EN ATTENTE DE SYNC',en:'WAITING FOR SYNC',de:'WARTET AUF SYNC'}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 for(const [locale,labels] of Object.entries(copy)){
  if(before&&locale!=='nl')break
  await Promise.all((before?[false]:[false,true]).map(async mobile=>{
  const ctx=await browser.newContext({locale,serviceWorkers:'block',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
  try{
   const external=[]
   await ctx.route('**/*',r=>{
    const url=new URL(r.request().url())
    if(url.origin!==origin){external.push(url.origin);return r.abort()}
    if(url.pathname==='/setup')return r.fulfill({contentType:'text/html',body:'<main></main>'})
    if(url.pathname==='/offline')return r.fulfill({contentType:'text/html; charset=utf-8',body:'<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><main><section id="queue"></section></main><script src="/offline-content.js"></script>'})
    if(url.href===bundleUrl)return r.fulfill({contentType:'text/javascript; charset=utf-8',body:source})
    return r.fulfill({status:404,body:''})
   })
   const page=await ctx.newPage(),errors=[]
   page.on('pageerror',err=>errors.push(err.message))
   page.setDefaultTimeout(7500)
   await page.goto(origin+'/setup')
   await page.evaluate(async({userId,documentName})=>{
    const open=(name,version,setup)=>new Promise((resolve,reject)=>{
     const request=indexedDB.open(name,version)
     request.onupgradeneeded=()=>setup(request.result)
     request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error)
    })
    const insert=(db,store,values)=>new Promise((resolve,reject)=>{
     const tx=db.transaction(store,'readwrite')
     for(const value of values)tx.objectStore(store).put(value)
     tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error)
    })
    const shell=await open('uptilldawn-offline-shell',1,db=>db.createObjectStore('meta',{keyPath:'key'}))
    await insert(shell,'meta',[{key:'activeUserId',value:userId}]);shell.close()
    const content=await open('uptilldawn-offline-content',2,db=>{
     db.createObjectStore('content',{keyPath:'userId'});db.createObjectStore('documents',{keyPath:'key'})
    })
    await insert(content,'documents',[
     {key:'fictief-document',userId,title:documentName,event_name:'Event fixture',file_name:'fixture.txt',blob:new Blob(['fixture'])},
     {key:'onvolledig-document',userId,title:'Unreadable fixture',event_name:'Event fixture',file_name:'missing.txt'},
     {key:'ander-document',userId:'other-fixture',title:'Different account fixture',blob:new Blob(['other'])},
    ])
    content.close()
   },{userId,documentName})
   await evidence?.start(page)
   await page.goto(origin+'/offline')
   if(before){
    await page.waitForTimeout(100)
    assert.equal(await page.getByText(documentName,{exact:false}).count(),0)
    console.log('REPRO: an offline document without a content snapshot is silently missing')
   }else{
    await page.getByText(documentName,{exact:false}).waitFor()
    assert.equal(await page.getByText('Unreadable fixture',{exact:false}).count(),0)
    assert.equal(await page.getByText('Different account fixture',{exact:false}).count(),0)
    const url=await page.locator('a[download="fixture.txt"]').getAttribute('href')
    assert.equal(await page.evaluate(async url=>(await fetch(url)).text(),url),'fixture')
   }
   await evidence?.finish(page)
   await page.goto(origin+'/setup'+(before?'':'?legacy=1'))
   await page.evaluate(async userId=>await new Promise((resolve,reject)=>{
    const req=indexedDB.open('uptilldawn-offline-content',2)
    req.onsuccess=()=>{
     const db=req.result,tx=db.transaction('content','readwrite')
     tx.objectStore('content').put({
      userId,savedAt:Date.now(),
      ...(new URL(location.href).searchParams.has('legacy')?{
       events:{length:1,legacy:true},workplaces:[null,{name:'Saved workplace'}],
       tasks:[null,{title:'Saved shift task',status:'open'}],inventoryIssues:[null],
      }:{}),
      checklists:[{title:'Checklist fixture',items:[...(new URL(location.href).searchParams.has('legacy')?[null]:[]),{id:'item',label:'Checklist point'}]}],
      guestlist:[{id:'guest',name:'Guest fixture',spots_checked_in:0,spots_total:1}],
      saleItems:[{id:'sale',name:'Sale fixture',sale_price_cents:200,available_quantity:1}],
     })
     tx.oncomplete=()=>{db.close();resolve()}
     tx.onerror=()=>reject(tx.error)
    };req.onerror=()=>reject(req.error)
   }),userId)
   await page.addInitScript(()=>{
    const put=IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put=function(...args){
     const result=put.apply(this,args)
     if(this.name==='operations'&&window.fixtureAbort){
      window.fixtureAbort=false
      queueMicrotask(()=>this.transaction.abort())
     }
     return result
    }
   })
   await evidence?.start(page)
   await page.goto(origin+'/offline')
   await page.getByText('Checklist point',{exact:true}).waitFor()
   const row=page.locator('.row').filter({hasText:'Checklist point'})
   if(before){
    const button=row.getByRole('button')
    await page.evaluate(()=>{window.fixtureAbort=true})
    await button.click()
    await page.waitForTimeout(100)
    assert.equal(await page.locator('#offlineActionStatus').textContent(),'')
    assert.ok(errors.length>0)
    await button.evaluate(el=>{el.click();el.click()})
    await page.waitForTimeout(100)
    const keys=await readQueue()
    assert.equal(keys.length,2)
    console.log('REPRO: a local storage failure gives no feedback and double tap can queue twice')
   }else{
    await page.getByText('Saved workplace',{exact:true}).waitFor()
    await page.getByText('Saved shift task',{exact:true}).waitFor()
    await page.getByText(documentName,{exact:false}).waitFor()
    const [check,guest,sale,failed]=labels
    const cases=[[check,'checklist_item',{item_id:'item',complete:true}],[guest,'guestlist_checkin',{entry_id:'guest',delta:1}],[sale,'sale',{item_id:'sale',quantity:1,payment_method:'cash'}]]
    for(const [index,[name,type,payload]] of cases.entries()){
     const button=page.getByRole('button',{name,exact:true})
     const card=page.locator('[data-offline-action='+JSON.stringify(name)+']')
     await page.evaluate(()=>{window.fixtureAbort=true})
     await (mobile?button.tap():button.click())
     await card.getByRole('status').getByText(failed,{exact:true}).waitFor()
     assert.equal(await button.isEnabled(),true)
     assert.equal((await readQueue()).length,index)
     if(index===0){
      const lock=await ctx.newPage()
      try{
       await lock.goto(origin+'/setup')
       await lock.evaluate(async()=>{
        const db=await new Promise((ok,no)=>{
         const r=indexedDB.open('uptilldawn-operations',2)
         r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)
        })
        const tx=db.transaction('operations','readwrite'),store=tx.objectStore('operations')
        window.releaseQueue=()=>{tx.abort();db.close()}
        await new Promise(ok=>{
         const keep=()=>{const r=store.get('fixture-lock');r.onsuccess=()=>{keep();ok()}}
         keep()
        })
       })
       await (mobile?button.tap():button.click())
       await card.getByRole('status').getByText(failed,{exact:true}).waitFor({timeout:5500})
       assert.equal(await button.isEnabled(),true)
       await lock.evaluate(()=>window.releaseQueue())
       assert.equal((await readQueue()).length,0,'The abandoned write must not run when storage becomes available')
      }finally{await lock.close()}
     }
     await button.evaluate(el=>{el.click();el.click()})
     const queued=card.getByRole('button',{name:queuedCopy[locale],exact:true})
     await queued.waitFor()
     assert.equal(await queued.isDisabled(),true)
     await page.waitForFunction(()=>document.getElementById('offlineActionStatus')?.className==='ok'&&document.getElementById('offlineActionStatus')?.textContent.length>0)
     const after=await readQueue()
     assert.equal(after.length,index+1)
     const op=after.find(entry=>entry.type===type)
     assert.equal(op.userId,userId)
     assert.deepEqual(op.payload,payload)
    }
    assert.deepEqual(errors,[])
    assert.deepEqual(external,[])
    console.log('PASS offline shell documents-only and safe retry for three queued actions',locale,mobile?'mobile':'desktop')
   }
   await evidence?.finish(page)
   if(!before){
    await page.addInitScript(()=>{
     const stall=new URL(location.href).searchParams.get('stall')
     if(stall!=='content'&&stall!=='documents')return
     const method=stall==='content'?'get':'getAll'
     const original=IDBObjectStore.prototype[method]
     IDBObjectStore.prototype[method]=function(...args){
      const request=original.apply(this,args)
      if(this.name!==stall)return request
      const held={onsuccess:null,onerror:null,result:undefined,error:null}
      request.onsuccess=()=>{held.result=request.result}
      request.onerror=()=>{held.error=request.error}
      window.fixtureFinishCache=()=>held.onsuccess?.()
      return held
     }
     const schedule=window.setTimeout.bind(window)
     window.setTimeout=(fn,ms,...args)=>schedule(fn,ms===3000?50:ms,...args)
    })
    for(const [stall,visible,hidden] of [
     ['documents','Checklist point',documentName],
     ['content',documentName,'Checklist point'],
    ]){
     await evidence?.start(page)
     await page.goto(origin+'/offline?stall='+stall)
     await page.getByText(visible,{exact:false}).waitFor()
     assert.equal(await page.getByText(hidden,{exact:false}).count(),0)
     await page.evaluate(()=>window.fixtureFinishCache())
     assert.equal(await page.getByText(hidden,{exact:false}).count(),0,'late cached content must not replace the visible shot')
     assert.deepEqual(errors,[])
     assert.deepEqual(external,[])
     await evidence?.finish(page)
    }
    console.log('PASS offline shell continued after a stalled checklist or document read',locale,mobile?'mobile':'desktop')
   }
   async function readQueue(){
    return page.evaluate(async()=>await new Promise((resolve,reject)=>{
     const opened=indexedDB.open('uptilldawn-operations',2)
     opened.onsuccess=()=>{
      const db=opened.result, request=db.transaction('operations').objectStore('operations').getAll()
      request.onsuccess=()=>{db.close();resolve(request.result)}
      request.onerror=()=>{db.close();reject(request.error)}
     }
     opened.onerror=()=>reject(opened.error)
    }))
   }
  }finally{await ctx.close()}
  }))
 }
 evidence?.write()
}finally{await browser.close()}
