import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')
const origin='http://127.0.0.1:39589'
const drainRace=process.env.UPT_SYNC_DISCARD_DRAIN_RACE==='1'
const drainRaceBefore=drainRace&&process.env.UPT_SYNC_DISCARD_DRAIN_RACE_BEFORE==='1'
const plan=browserEvidencePlan({root,fixture:'sync-discard',tracked:['components/crew/sync-center.tsx','lib/crew-queue.ts'],bundleUrl:origin+'/bundle.js'})
const stubs={
 '@/lib/providers':'export const useAuth=()=>({user:{id:"fixture-crew"}})',
 '@/lib/supabase/crew-client':`export const createClient=()=>{
  if(!window.fixture.allowSync)throw Error('OFFLINE_FIXTURE_NETWORK_FORBIDDEN')
  return {
   auth:{getUser:async()=>{
    if(window.fixture.awaitSession)throw Error('Fixture session temporarily unavailable')
    return {data:{user:{id:'fixture-crew'}},error:null}
   }},
   rpc:async(name,args)=>{
    if(name!=='upt_sync_operation')throw Error('Unexpected queued action')
    window.fixture.sent.push(args)
    if(window.fixture.deferResult)return await new Promise(resolve=>{
     window.fixture.finishDrain=()=>resolve({data:null,error:{code:'PGRST000',message:'fixture connection unavailable'}})
    })
    return {data:{id:'10000000-0000-4000-8000-000000000003'},error:null}
   },
  }
 }`,
}
const {outputFiles}=await build({...plan.buildOptions,bundle:true,write:false,absWorkingDir:root,jsx:'automatic',
 stdin:{resolveDir:root,loader:'tsx',contents:`
  import {createRoot} from 'react-dom/client'
  import {SyncCenter} from './components/crew/sync-center'
  import {enqueue,synchronize} from './lib/crew-queue'
  import {LocaleSync} from './components/locale-sync'
  const fixture={writes:[],rejects:[],sent:[],abort:true}
  window.fixture=fixture
  window.addEventListener('unhandledrejection',event=>fixture.rejects.push(String(event.reason)))
  fixture.saveChecklist=()=>enqueue('fixture-crew','checklist_item',{
   item_id:'10000000-0000-4000-8000-000000000003',done:true,
  })
  fixture.startDrain=()=>{
   fixture.allowSync=true
   fixture.deferResult=true
   fixture.drain=synchronize('fixture-crew')
  }
  const open=()=>new Promise((resolve,reject)=>{
   const request=indexedDB.open('uptilldawn-operations',2)
   request.onupgradeneeded=()=>{
    request.result.createObjectStore('operations',{keyPath:'id'})
    request.result.createObjectStore('uploads',{keyPath:'id'})
   }
   request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error)
  })
  fixture.ids=async store=>{
   const db=await open()
   try{return await new Promise((resolve,reject)=>{
    const request=db.transaction(store).objectStore(store).getAllKeys()
    request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error)
   })}finally{db.close()}
  }
  fixture.seedPauses=async()=>{
   const db=await open()
   try{await new Promise((resolve,reject)=>{
    const tx=db.transaction('operations','readwrite'),store=tx.objectStore('operations')
    const row={userId:'fixture-crew',createdAt:Date.now(),attempts:0,type:'stop_break'}
    store.put({...row,id:'fixture-unreadable-stop',payload:{}})
    store.put({...row,id:'fixture-recorded-stop',createdAt:row.createdAt+1,
     payload:{break_operation_id:'10000000-0000-4000-8000-000000000002'}})
    tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error)
   })}finally{db.close()}
   fixture.allowSync=true
   window.dispatchEvent(new Event('crew-queue-change'))
  }
  async function seed(){
   const db=await open()
   const row={userId:'fixture-crew',createdAt:Date.now(),attempts:0,payload:{}}
   await new Promise((resolve,reject)=>{
    const tx=db.transaction(['operations','uploads'],'readwrite')
    tx.objectStore('operations').put({...row,id:'fixture-action',type:'task'})
    tx.objectStore('uploads').put({...row,id:'fixture-file',kind:'chat_photo',blob:new Blob(['fixture'])})
    tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error)
   })
   db.close()
   const all=IDBObjectStore.prototype.getAll
   IDBObjectStore.prototype.getAll=function(...args){
    const req=all.apply(this,args)
    if(fixture.stallNext===this.name){
     fixture.stallNext=null
     Object.defineProperty(req,'onsuccess',{set(callback){fixture.late=()=>callback.call(req)}})
    }
    return req
   }
   const remove=IDBObjectStore.prototype.delete
   fixture.changeElsewhere=async add=>{
    const db=await open()
    try{await new Promise((resolve,reject)=>{
     const tx=db.transaction('operations','readwrite'),store=tx.objectStore('operations')
     if(add)store.put({...row,id:'fixture-elsewhere',type:'task'})
     else remove.call(store,'fixture-elsewhere')
     tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error)
    })}finally{db.close()}
    if(add)window.dispatchEvent(new Event('crew-queue-change'))
   }
   IDBObjectStore.prototype.delete=function(key){
    const req=remove.call(this,key)
    fixture.writes.push([this.name,key])
    if(fixture.abort)req.onsuccess=()=>this.transaction.abort()
    return req
   }
   createRoot(document.querySelector('main')).render(<><SyncCenter/><LocaleSync clientRendered/></>)
  }
  void seed()
 `},
 define:{'process.env.NODE_ENV':'"production"'},
 plugins:[{name:'isolated-local-sync',setup(plugin){
  plugin.onResolve({filter:/.*/},({path})=>Object.hasOwn(stubs,path)?{path,namespace:'fixture'}:undefined)
  plugin.onLoad({filter:/.*/,namespace:'fixture'},({path})=>({contents:stubs[path]}))
 }}],
})
const bundle=outputFiles.find(file=>!file.path.endsWith('.map'))
const coverage=plan.track(outputFiles)
const labels={
 nl:['Definitief uit wachtrij verwijderen','Bestand definitief verwijderen','Verwijderen kon niet worden bevestigd. Probeer opnieuw.','Actie expliciet verwijderd uit de lokale wachtrij.','Bestand expliciet verwijderd uit de lokale wachtrij.','Deze actie is nog niet door de server bevestigd. Definitief verwijderen?','Dit bestand is mogelijk nog NIET door de server verwerkt. Definitief lokaal verwijderen?'],
 fr:['Supprimer définitivement de la file','Supprimer définitivement le fichier','La suppression n’a pas pu être confirmée. Réessayez.','Action explicitement supprimée de la file locale.','Fichier explicitement supprimé de la file locale.','Cette action n’a pas encore été confirmée par le serveur. La supprimer définitivement ?','Ce fichier n’a peut-être pas encore été traité par le serveur. Le supprimer définitivement de cet appareil ?'],
 en:['Permanently remove from queue','Permanently delete file','Removal could not be confirmed. Try again.','Action explicitly removed from the local queue.','File explicitly removed from the local queue.','The server has not confirmed this action yet. Remove it permanently?','The server may not have processed this file yet. Permanently delete it from this device?'],
 de:['Endgültig aus Warteschlange entfernen','Datei endgültig löschen','Das Entfernen konnte nicht bestätigt werden. Versuche es erneut.','Aktion ausdrücklich aus der lokalen Warteschlange entfernt.','Datei ausdrücklich aus der lokalen Warteschlange entfernt.','Der Server hat diese Aktion noch nicht bestätigt. Endgültig entfernen?','Der Server hat diese Datei möglicherweise noch nicht verarbeitet. Endgültig von diesem Gerät löschen?'],
}
const absent={
 nl:'Dit item staat niet meer in de lokale wachtrij.',
 fr:'Cet élément ne se trouve plus dans la file locale.',
 en:'This item is no longer in the local queue.',
 de:'Dieser Eintrag ist nicht mehr in der lokalen Warteschlange.',
}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,headless:true,args:['--no-sandbox']})
try{
 for(const [lang,[opLabel,uploadLabel,error,opSuccess,uploadSuccess,opConfirm,uploadConfirm]] of Object.entries(labels))for(const mobile of [false,true]){
  if(drainRaceBefore&&(lang!=='nl'||mobile))continue
  const page=await browser.newPage({locale:lang,offline:true,isMobile:mobile,hasTouch:mobile,viewport:{width:mobile?390:1280,height:840}})
  await coverage?.start(page)
  const errors=[]
  page.on('pageerror',err=>errors.push(err.message))
  await page.route('**/*',route=>{
   if(new URL(route.request().url()).origin!==origin)return route.abort()
   return route.fulfill(route.request().url()===origin+'/bundle.js'
    ?{contentType:'text/javascript; charset=utf-8',body:Buffer.from(bundle.contents)}
    :{contentType:'text/html; charset=utf-8',body:'<!doctype html><html lang="'+lang+'"><main></main><script src="/bundle.js"></script></html>'})
  })
  await page.addInitScript(()=>{const run=window.setTimeout.bind(window);window.setTimeout=(fn,n,...args)=>run(fn,n===2200?400:n,...args)})
  await page.goto(origin+'/sync')
  const ids=store=>page.evaluate(store=>window.fixture.ids(store),store)
  async function clickDialog(button,accept){
   const dialog=page.waitForEvent('dialog').then(async d=>{
    const message=d.message()
    if(accept)await d.accept();else await d.dismiss()
    return message
   })
   const [message]=await Promise.all([dialog,button.click()])
   return message
  }
  if(drainRace){
   const operation=page.getByRole('button',{name:opLabel,exact:true})
   const upload=page.getByRole('button',{name:uploadLabel,exact:true})
   await page.evaluate(()=>{window.fixture.abort=false})
   assert.equal(await clickDialog(upload,true),uploadConfirm)
   await page.getByRole('status').filter({hasText:uploadSuccess}).waitFor()
   assert.deepEqual(await ids('uploads'),[])
   await page.context().setOffline(false)
   await page.evaluate(()=>{window.fixture.startDrain()})
   await page.waitForFunction(()=>typeof window.fixture.finishDrain==='function')
   assert.equal(await clickDialog(operation,true),opConfirm)
   await page.getByRole('status').filter({hasText:opSuccess}).waitFor()
   assert.deepEqual(await ids('operations'),[])
   await page.evaluate(()=>{window.fixture.finishDrain();return window.fixture.drain})
   if(drainRaceBefore){
    assert.deepEqual(await ids('operations'),['fixture-action'])
    console.log('REPRO explicitly deleted local action returns after a late failed synchronization')
   }else{
    assert.deepEqual(await ids('operations'),[])
    await page.locator('article').waitFor({state:'detached'})
    assert.deepEqual(await page.evaluate(()=>window.fixture.sent.map(row=>row.p_id)),['fixture-action'])
    assert.deepEqual(await page.evaluate(()=>window.fixture.rejects),[])
    assert.deepEqual(errors,[])
    console.log('PASS real IndexedDB does not recreate an explicitly removed queue entry',lang,mobile?'mobile':'desktop')
   }
   await coverage?.finish(page)
   await page.close()
   continue
  }
  for(const [store,id,otherStore,otherId,label,success,confirm] of [
   ['operations','fixture-action','uploads','fixture-file',opLabel,opSuccess,opConfirm],
   ['uploads','fixture-file','operations',null,uploadLabel,uploadSuccess,uploadConfirm],
  ]){
   const button=page.getByRole('button',{name:label,exact:true})
   await button.waitFor()
   const count=await page.evaluate(()=>window.fixture.writes.length)
   await page.evaluate(store=>{window.fixture.stallNext=store},store)
   assert.equal(await clickDialog(button,true),confirm)
   await page.getByRole('status').filter({hasText:error}).waitFor({timeout:1800})
   assert.equal(await page.evaluate(()=>window.fixture.writes.length),count)
   await page.evaluate(()=>window.fixture.late())
   assert.deepEqual(await ids(store),[id])
   assert.equal(await button.isEnabled(),true,'a stalled lookup releases the original action')
   assert.equal(await page.evaluate(()=>window.fixture.writes.length),count,'late lookup must not delete')
   const cancelPrompt=await clickDialog(button,false)
   assert.equal(await page.evaluate(()=>window.fixture.writes.length),count)
   await page.evaluate(()=>{window.fixture.abort=true})
   const prompt=await clickDialog(button,true)
   await page.waitForFunction(count=>window.fixture.writes.length===count+1,count)
   assert.equal(cancelPrompt,confirm);assert.equal(prompt,confirm)
   await page.getByRole('status').filter({hasText:error}).waitFor()
   assert.deepEqual(await ids(store),[id])
   assert.deepEqual(await ids(otherStore),otherId?[otherId]:[])
   assert.ok(await button.isEnabled(),'retry is available after the local error')
   await page.evaluate(()=>{window.fixture.abort=false})
   assert.equal(await clickDialog(button,true),confirm)
   await page.getByRole('status').filter({hasText:success}).waitFor()
   await button.waitFor({state:'detached'})
   assert.deepEqual(await ids(store),[])
   assert.deepEqual(await ids(otherStore),otherId?[otherId]:[])
   assert.equal(await page.evaluate(()=>window.fixture.writes.length),count+2)
  }
  await page.evaluate(()=>window.fixture.changeElsewhere(true))
  const stale=page.getByRole('button',{name:opLabel,exact:true})
  await stale.waitFor()
  await page.evaluate(()=>window.fixture.changeElsewhere(false))
  const writes=await page.evaluate(()=>window.fixture.writes.length)
  assert.equal(await clickDialog(stale,true),opConfirm)
  await page.getByRole('status').filter({hasText:absent[lang]}).waitFor()
  await stale.waitFor({state:'detached'})
  assert.equal(await page.evaluate(()=>window.fixture.writes.length),writes,'a row already removed elsewhere is not written again')
  assert.deepEqual(await ids('operations'),[])
  await page.evaluate(()=>window.fixture.seedPauses())
  await page.context().setOffline(false)
  const sync=page.getByRole('button',{name:({
   nl:'OPNIEUW SYNCHRONISEREN',fr:'RESYNCHRONISER',en:'SYNC AGAIN',de:'ERNEUT SYNCHRONISIEREN',
  })[lang],exact:true})
  const review=({
   nl:'CONTROLE NODIG',fr:'VÉRIFICATION REQUISE',en:'CHECK REQUIRED',de:'PRÜFUNG ERFORDERLICH',
  })[lang]
  await sync.click()
  const held=page.locator('article').filter({has:page.getByText(review,{exact:true})})
  await held.waitFor()
  assert.deepEqual(await ids('operations'),['fixture-recorded-stop','fixture-unreadable-stop'])
  assert.deepEqual(await page.evaluate(()=>window.fixture.sent.map(row=>row.p_id)),['fixture-unreadable-stop'])
  assert.equal(await clickDialog(held.getByRole('button',{name:opLabel,exact:true}),true),opConfirm)
  await held.waitFor({state:'detached'})
  await sync.click()
  await page.locator('article').waitFor({state:'detached'})
  assert.deepEqual(await ids('operations'),[])
  assert.deepEqual(await page.evaluate(()=>window.fixture.sent.map(row=>row.p_id)),['fixture-unreadable-stop','fixture-recorded-stop'])
  const checklist=await page.evaluate(()=>{
   window.fixture.awaitSession=true
   return window.fixture.saveChecklist()
  })
  await page.locator('article').waitFor()
  assert.deepEqual(await ids('operations'),[checklist])
  assert.deepEqual(await page.evaluate(()=>window.fixture.sent.map(row=>row.p_id)),
   ['fixture-unreadable-stop','fixture-recorded-stop'])
  await page.evaluate(()=>{window.fixture.awaitSession=false})
  await sync.click()
  await page.locator('article').waitFor({state:'detached'})
  assert.deepEqual(await ids('operations'),[])
  assert.deepEqual(await page.evaluate(()=>window.fixture.sent.at(-1)),{
   p_id:checklist,p_type:'checklist_item',p_payload:{item_id:'10000000-0000-4000-8000-000000000003',done:true},
  })
  assert.equal(await page.evaluate(id=>window.fixture.sent.filter(row=>row.p_id===id).length,checklist),1)
  assert.deepEqual(await page.evaluate(()=>window.fixture.rejects),[])
  assert.deepEqual(errors,[])
  await coverage?.finish(page)
  console.log('PASS stalled local lookup, rollback, scoped pause reconciliation and checklist retry',lang,mobile?'mobile':'desktop')
  await page.close()
 }
 coverage?.write()
 if(!drainRace)console.log('Offline queue: 8/8 profiles; real IndexedDB rollback, explicit removal ordered pause and checklist confirmation')

}finally{await browser.close()}
