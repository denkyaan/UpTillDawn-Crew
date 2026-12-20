import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')
const actor='aaec6bfc-3c3a-44bb-949f-913e64fee733'
const event='d4e22682-f91f-4d6e-85ea-677123ef9161'
const fixture={
 event_id:event,events:{name:'Synthetic festival',address:'Synthetic street'},
 emergency_number:'112',first_aid_contact:'Updated synthetic first aid',
 security_contact:null,assembly_point:null,procedure:null,updated_at:'2026-01-01T00:00:00.000Z',
}
let asset
const server=createServer((req,res)=>{
 if(req.url==='/fixture.js'){
  res.setHeader('content-type','application/javascript')
  return res.end(asset)
 }
 res.setHeader('content-type','text/html')
 if(req.url==='/?cache-lock=1')return res.end('<!doctype html><main></main>')
 res.end('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script src="/fixture.js"></script>')
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const origin='http://127.0.0.1:'+server.address().port
const plan=browserEvidencePlan({root,fixture:'offline-snapshot-read-recovery',bundleUrl:origin+'/fixture.js',
 tracked:['components/crew/global-offline-content-sync.tsx','lib/crew-offline-snapshot.ts','lib/events/emergency-observation.ts','lib/offline-critical-documents.ts']})
let browser
try{
 const {outputFiles}=await build({absWorkingDir:root,outfile:'fixture.js',bundle:true,write:false,...plan.buildOptions,jsx:'automatic',
  plugins:[{name:'mock-transport',setup(plugin){
   plugin.onResolve({filter:/@\/lib\/supabase\/crew-client/},()=>({path:'supabase',namespace:'offline-fixture'}))
   plugin.onLoad({filter:/.*/,namespace:'offline-fixture'},()=>({contents:`
    export const createClient=()=>({
     auth:{onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),getSession:async()=>({data:{session:{user:{id:'${actor}'}}},error:null})},
     from(key){
      const chain={select:()=>chain,order:()=>chain,eq:()=>chain,gt:()=>chain,limit:()=>chain,abortSignal:()=>chain,
       then(resolve){
        window.fixtureReads.push(key)
        const data=key==='event_documents'?(window.fixtureMode==='confirmed'?[{id:'bad-document',storage_path:'',events:null}]:window.fixtureMode==='empty'?[]:null):key!=='event_emergency_information'?[]:
          window.fixtureMode==='missing'?null:window.fixtureMode==='malformed'?[null]:
          window.fixtureMode==='empty'?[]:[${JSON.stringify(fixture)}]
        return Promise.resolve({data,error:null,count:key==='event_documents'?(data?.length??null):0,status:200}).then(resolve)
       }}
      return chain
     }
    })
   `}))
  }}],
  stdin:{sourcefile:'offline-snapshot-read-fixture.tsx',resolveDir:root,loader:'tsx',contents:`
   import {createRoot} from 'react-dom/client'
   import {GlobalOfflineContentSync} from './components/crew/global-offline-content-sync'
   import {saveOfflineEmergency,loadOfflineDocuments,replaceOfflineDocuments} from './lib/crew-offline-snapshot'
   window.fixtureReads=[]
   window.fixtureMode='missing'
   window.fixtureReadCache=()=>new Promise((resolve,reject)=>{
    const open=indexedDB.open('uptilldawn-offline-content',2)
    open.onerror=()=>reject(open.error)
    open.onsuccess=()=>{
     const db=open.result,request=db.transaction('content').objectStore('content').get('${actor}')
     request.onsuccess=()=>{db.close();resolve(request.result)}
     request.onerror=()=>{db.close();reject(request.error)}
    }
   })
   const contact=${JSON.stringify(fixture)}
   window.fixtureDocuments=async()=>(await loadOfflineDocuments('${actor}')).map(item=>item.id)
   const documentFixture={key:'${actor}:existing',userId:'${actor}',id:'existing',event_id:contact.event_id,
    event_name:contact.events.name,kind:'safety',title:'Previously downloaded',description:null,
    file_name:'notice.txt',mime_type:'text/plain',storage_path:'fixture/notice.txt',
    updated_at:contact.updated_at,blob:new Blob(['existing'])}
   void replaceOfflineDocuments('${actor}',[documentFixture]).then(()=>saveOfflineEmergency('${actor}',[{
    ...contact,event_name:contact.events.name,event_address:contact.events.address,first_aid_contact:'Original synthetic first aid',
   }])).then(()=>{
    const root=createRoot(document.querySelector('main'))
    root.render(<GlobalOfflineContentSync userId='${actor}'/>)
    window.fixtureReady=true
   })
  `},
 })
 asset=outputFiles.find(file=>file.path.endsWith('.js')).contents
 const evidence=plan.track(outputFiles)
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 const before=process.env.UPT_OFFLINE_SNAPSHOT_BEFORE==='1'
 for(const mobile of before?[false]:[false,true]){
  const context=await browser.newContext({serviceWorkers:'block',viewport:{width:mobile?390:1280,height:840},isMobile:mobile,hasTouch:mobile})
  try{
   const external=[]
   await context.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():(external.push(r.request().url()),r.abort()))
   const page=await context.newPage()
   await page.clock.install()
   await evidence?.start(page)
   await page.goto(origin)
   await page.waitForFunction(()=>window.fixtureReady)
   const baseline=await page.evaluate(()=>window.fixtureReadCache())
   assert.equal(baseline.emergency[0].first_aid_contact,'Original synthetic first aid')
   const readUntilComplete=async n=>page.waitForFunction(({n,actor})=>
    window.fixtureReads.length>=n&&!localStorage.getItem('upt-offline:active-sync:'+actor),{n,actor})
   await page.clock.fastForward(59000)
   await readUntilComplete(16)
   const documents=()=>page.evaluate(()=>window.fixtureDocuments())
   assert.deepEqual(await documents(),['existing'])
   const cached=()=>page.evaluate(()=>window.fixtureReadCache())
   if(before){
    assert.deepEqual((await cached()).emergency,[])
    console.log('REPRO: missing remote response clears verified emergency contacts in Chromium IndexedDB')
    continue
   }
   const holder=await context.newPage()
   await holder.goto(origin+'/?cache-lock=1')
   try{
    await holder.evaluate(()=>new Promise((resolve,reject)=>{
     const open=indexedDB.open('uptilldawn-offline-content',2)
     open.onerror=()=>reject(open.error)
     open.onsuccess=()=>{
      const db=open.result, transaction=db.transaction('documents','readwrite')
      const store=transaction.objectStore('documents')
      window.releaseDocuments=()=>{transaction.abort();db.close()}
      const keep=()=>{const req=store.get('held-doc');req.onsuccess=()=>{keep();resolve()}}
      keep()
     }
    }))
    await page.evaluate(()=>{
     const get=IDBObjectStore.prototype.getAll
     IDBObjectStore.prototype.getAll=function(...args){
      const request=get.apply(this,args)
      if(this.name==='documents'){window.fixtureReadStarted=true;IDBObjectStore.prototype.getAll=get}
      return request
     }
     window.fixtureStalledDocumentRead=window.fixtureDocuments().then(()=>null,e=>e.name)
    })
    await page.waitForFunction(()=>window.fixtureReadStarted===true)
    await page.clock.fastForward(2300)
    assert.equal(await page.evaluate(()=>window.fixtureStalledDocumentRead),'TimeoutError')
    await holder.evaluate(()=>window.releaseDocuments())
   }finally{await holder.close()}
   assert.deepEqual(await documents(),['existing'])
   console.log('PASS real Chromium cached document survives a stalled IndexedDB transaction',mobile?'mobile':'desktop')
   assert.deepEqual(await cached(),baseline)
   assert.equal(await page.evaluate(user=>localStorage.getItem('upt-offline:last-success:'+user),actor),null)
   let count=16
   for(const mode of ['malformed','confirmed','empty']){
    await page.evaluate(value=>{window.fixtureMode=value;dispatchEvent(new Event('online'))},mode)
    await page.clock.fastForward(61000)
    count+=16
    await readUntilComplete(count)
    const result=await cached()
    if(mode==='malformed')assert.deepEqual(result,baseline)
    if(mode==='confirmed'){
     assert.equal(result.emergency[0].first_aid_contact,fixture.first_aid_contact)
     assert.deepEqual(await documents(),['existing'])
    }
    if(mode==='empty'){
     assert.deepEqual(result.emergency,[])
     assert.deepEqual(await documents(),[])
    }
   }
   assert.deepEqual(external,[])
   await evidence?.finish(page)
   console.log('PASS real Chromium cache retains last verified emergency data and accepts verified recovery',mobile?'mobile':'desktop')
  }finally{await context.close()}
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
