import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'

const before=process.env.UPT_INCIDENT_QUEUE_BEFORE==='1'
const root=resolve(import.meta.dirname,'../..')
let bundle
const server=createServer((req,res)=>{
 if(req.url==='/fixture.js'){
  res.setHeader('content-type','application/javascript');return res.end(bundle)
 }
 if(req.url==='/incident'){
  res.setHeader('content-type','text/html');return res.end('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script src="/fixture.js"></script>')
 }
 res.end('<!doctype html><main></main>')
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const origin='http://127.0.0.1:'+server.address().port
const evidence=browserEvidencePlan({root,fixture:'incident-local-write-recovery',tracked:['lib/crew-queue.ts','components/crew/incident-form.tsx'],bundleUrl:origin+'/fixture.js'})
const {outputFiles}=await build({...evidence.buildOptions,absWorkingDir:root,alias:{'@':root},bundle:true,jsx:'automatic',write:false,
 define:{'process.env.NODE_ENV':'"production"'},stdin:{loader:'tsx',resolveDir:root,contents:`
 import {createRoot} from 'react-dom/client'
 import {IncidentForm} from './components/crew/incident-form'
 createRoot(document.querySelector('main')).render(<IncidentForm userId="fixture-staff"
  events={[{id:'one',name:'Fixture event'}]} contexts={[]} defaultEventId="one"
  locale={document.cookie.split('; ').find(x=>x.startsWith('lang='))?.slice(5)??'nl'}/>)
 `},plugins:[{name:'fixture-no-network',setup(b){
  b.onResolve({filter:/^(next\/navigation|@\/lib\/supabase\/crew-client)$/},a=>({path:a.path,namespace:'stub'}))
  b.onLoad({filter:/.*/,namespace:'stub'},a=>({contents:a.path==='next/navigation'
   ?'export const useRouter=()=>({refresh(){window.refreshes++}})'
   :'export function createClient(){throw Error("Unexpected network")}' }))
 }}]})
bundle=outputFiles.find(file=>!file.path.endsWith('.map')).contents
const receipt=evidence.track(outputFiles)
const copy={
 nl:['Melding op dit toestel bewaard','De melding kon niet worden bewaard'],
 fr:['Signalement enregistré sur cet appareil','Le signalement n’a pas pu être enregistré'],
 en:['Report saved on this device','The report could not be saved'],
 de:['Meldung auf diesem Gerät gespeichert','Die Meldung konnte nicht gespeichert werden'],
}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 for(const [locale,[saved,failed]] of Object.entries(copy)){
  if(before&&locale!=='nl')break
  await Promise.all((before?[false]:[false,true]).map(async mobile=>{
   const context=await browser.newContext({locale,viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'})
   try{
    await context.addCookies([{name:'lang',value:locale,url:origin}])
    await context.addInitScript(()=>{Object.defineProperty(navigator,'onLine',{value:false});window.refreshes=0})
    await context.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort())
    const locker=await context.newPage();await locker.goto(origin)
    await locker.evaluate(async()=>{
     window.db=await new Promise((ok,no)=>{
      const r=indexedDB.open('uptilldawn-operations',1)
      r.onupgradeneeded=()=>r.result.createObjectStore('operations',{keyPath:'id'})
      r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)
     })
    })
    const page=await context.newPage();await receipt?.start(page);await page.goto(origin+'/incident')
    const message=page.locator('textarea[name="message"]'),button=page.locator('[data-action="incident-submit"]')
    const status=page.getByRole('status'),tap=target=>mobile?target.tap():target.click()
    const submit=async()=>{await message.fill('Fictional incident');await tap(button)}
    const read=store=>locker.evaluate(store=>new Promise((ok,no)=>{
     const r=indexedDB.open('uptilldawn-operations',2)
     r.onsuccess=()=>{const db=r.result;const q=db.transaction(store).objectStore(store).getAll();q.onsuccess=()=>{db.close();ok(q.result)};q.onerror=()=>{db.close();no(q.error)}}
     r.onerror=()=>no(r.error)
    }),store)
    await submit();await status.filter({hasText:failed}).waitFor();assert.equal(await message.inputValue(),'Fictional incident')
    const version=await locker.evaluate(async()=>{
     window.db.close()
     return new Promise(ok=>{
      const r=indexedDB.open('uptilldawn-operations',1)
      r.onsuccess=()=>{ok(r.result.version);r.result.close()};r.onerror=()=>ok(r.error.name)
     })
    })
    if(before){assert.equal(version,'VersionError');console.log('Reproduced late upgrade after the form reported failure');return}
    assert.equal(version,1,'Abandoned local open must never advance the schema')
    await tap(button);await status.filter({hasText:saved}).waitFor()
    assert.equal((await read('operations')).length,1)
    const lock=store=>locker.evaluate(async store=>{
     const db=await new Promise((ok,no)=>{const r=indexedDB.open('uptilldawn-operations',2);r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)})
     const tx=db.transaction(store,'readwrite'),data=tx.objectStore(store)
     window.releaseLock=()=>{tx.abort();db.close()}
     await new Promise(ok=>{
      const keep=()=>{const q=data.get('keep-lock-alive');q.onsuccess=()=>{keep();ok()}}
      keep()
     })
    },store)
    const release=()=>locker.evaluate(()=>window.releaseLock())
    for(const store of ['operations','uploads']){
     await lock(store)
     try{
      if(store==='uploads')await page.locator('input[type="file"]').setInputFiles({name:'fixture.png',mimeType:'image/png',buffer:Buffer.from([137,80,78,71,13,10,26,10,1])})
      await submit()
      await status.filter({hasText:failed}).waitFor({timeout:7000})
      assert.equal(await message.inputValue(),'Fictional incident')
      assert.equal(await page.evaluate(()=>window.refreshes),store==='uploads'?2:1)
     }finally{await release()}
     assert.equal((await read(store)).length,store==='uploads'?0:1,'Timed-out transaction must not commit after lock release')
     await tap(button);await status.filter({hasText:saved}).waitFor()
     const rows=await read(store)
     assert.equal(rows.length,store==='uploads'?1:2)
     assert.equal(new Set(rows.map(x=>x.id)).size,rows.length)
     assert.equal(await message.inputValue(),'')
    }
    await receipt?.finish(page)
    console.log('PASS incident draft, abandoned open and locked text/media writes recover without replay',locale,mobile?'mobile':'desktop')
   }finally{await context.close()}
  }))
 }
 if(!before)receipt?.write()
}finally{await browser.close();await new Promise(r=>server.close(r))}
