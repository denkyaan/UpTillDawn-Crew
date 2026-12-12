import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createServer} from 'node:http'
import {chromium} from 'playwright'
import {resolve} from 'node:path'
import {offlineInlineScriptEvidence} from '../tooling/html-inline-coverage.mjs'

const read=name=>readFileSync(new URL('../../public/'+name,import.meta.url),'utf8')
const before=process.env.UPT_OFFLINE_LANGUAGE_BEFORE==='1'
const full=read('offline.html')
const publicShell=read('offline-public.html'), content=read('offline-content.js'),worker=read('sw.js')
let networkAvailable=false
const server=createServer((req,res)=>{
 res.setHeader('cache-control','no-store')
 if(req.url==='/setup')return res.end('<main></main>')
 if(req.url==='/offline.html'||req.url==='/offline-public.html'){
  res.setHeader('content-type','text/html; charset=utf-8');return res.end(req.url==='/offline.html'?full:publicShell)
 }
 if(req.url==='/offline-content.js'||req.url==='/sw.js'){
  res.setHeader('content-type','text/javascript; charset=utf-8');return res.end(req.url==='/offline-content.js'?content:worker)
 }
 if(req.url==='/up-till-dawn-mark.webp')return res.end('local fixture')
 // A transport failure triggers the actual worker's navigation fallback.
 if(req.url==='/offline'||req.url==='/login'){
  if(!networkAvailable)return req.socket.destroy()
  return res.end('Fixture connection restored: '+req.url)
 }
 res.statusCode=404;res.end()
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const origin='http://127.0.0.1:'+server.address().port
const root=resolve(import.meta.dirname,'../..')
const privateEvidence=before?null:offlineInlineScriptEvidence({root,path:'public/offline.html',fixture:'offline-inline-private',documentUrl:origin+'/offline'})
const publicEvidence=before?null:offlineInlineScriptEvidence({root,path:'public/offline-public.html',fixture:'offline-inline-public',documentUrl:origin+'/login'})
const cases={
 nl:{banner:'GEEN VERBINDING',event:'Selecteer evenement',empty:'Geen opgeslagen diensten.',file:'OFFLINE BESTAND OPENEN',assembly:'Verzamelpunt',emptySales:'Geen verkoopitems offline beschikbaar.'},
 fr:{banner:'PAS DE CONNEXION',event:'Sélectionner un événement',empty:'Aucun service enregistré.',file:'OUVRIR LE FICHIER HORS LIGNE',assembly:'Point de rassemblement',emptySales:'Aucun article en vente disponible hors ligne.'},
 en:{banner:'NO CONNECTION',event:'Select event',empty:'No saved shifts.',file:'OPEN OFFLINE FILE',assembly:'Assembly point',emptySales:'No sales items available offline.'},
 de:{banner:'KEINE VERBINDUNG',event:'Veranstaltung auswählen',empty:'Keine gespeicherten Schichten.',file:'OFFLINE-DATEI ÖFFNEN',assembly:'Sammelstelle',emptySales:'Keine Verkaufsartikel offline verfügbar.'},
}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
for(const [locale,labels] of Object.entries(cases))for(const mobile of [false,true]){
 if(before&&(locale!=='en'||mobile))continue
 const ctx=await browser.newContext({locale,serviceWorkers:'allow',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
 try{
  const blocked=[]
  await ctx.route('**/*',r=>{
   const url=new URL(r.request().url())
   if(url.origin!==origin){blocked.push(url.origin);return r.abort()}
   return r.continue()
  })
  const page=await ctx.newPage()
  page.setDefaultTimeout(7500)
  await page.goto(origin+'/setup')
  await page.evaluate(async()=>{
   const open=(name,version,setup)=>new Promise((resolve,reject)=>{
    const r=indexedDB.open(name,version)
    r.onupgradeneeded=()=>setup(r.result);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)
   })
   const put=(db,store,value)=>new Promise((resolve,reject)=>{
    const tx=db.transaction(store,'readwrite');tx.objectStore(store).put(value)
    tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error)
   })
   const shell=await open('uptilldawn-offline-shell',1,db=>{db.createObjectStore('meta',{keyPath:'key'});db.createObjectStore('snapshots',{keyPath:'userId'})})
   await put(shell,'meta',{key:'activeUserId',value:'qa-personnel'})
   await put(shell,'snapshots',{userId:'qa-personnel',savedAt:'2026-01-02T13:14:00Z',events:[{id:'one',name:'Fixture event'}],workplaces:[],shifts:[]})
   shell.close()
   const db=await open('uptilldawn-offline-content',2,db=>{db.createObjectStore('content',{keyPath:'userId'});db.createObjectStore('documents',{keyPath:'key'})})
   await put(db,'documents',{key:'sample',userId:'qa-personnel',title:'Fixture document',event_name:'Fixture event',file_name:'fixture.txt',blob:new Blob(['fixture'])})
   await put(db,'content',{userId:'qa-personnel',emergency:[{event_name:'Fixture event',emergency_number:'000',assembly_point:'Fixture assembly point'}]})
   db.close()
  })
  await page.evaluate(async()=>{await navigator.serviceWorker.register('/sw.js');await navigator.serviceWorker.ready})
  await page.waitForFunction(()=>navigator.serviceWorker.controller)
  await privateEvidence?.start(page)
  await page.goto(origin+'/offline')
  await page.getByText('Fixture document',{exact:false}).waitFor()
  assert.equal(await page.locator('html').getAttribute('lang'),locale)
  assert.equal(await page.locator('.pill').textContent(),labels.banner)
  if(before){
   assert.equal(await page.locator('#urgentEvent option').first().textContent(),'Selecteer evenement')
   assert.equal(await page.locator('#shiftBody').textContent(),'Geen opgeslagen diensten.')
   await page.getByRole('link',{name:'OPEN OFFLINE BESTAND',exact:true}).waitFor()
   console.log('Reproduced English offline screen resetting its select and examples to Dutch')
   continue
  }
  assert.equal(await page.locator('#urgentEvent option').first().textContent(),labels.event)
  assert.equal(await page.locator('#shiftBody').textContent(),labels.empty)
  await page.getByRole('link',{name:labels.file,exact:true}).waitFor()
  await page.getByText(labels.emptySales,{exact:true}).waitFor()
  await page.getByText(labels.assembly+':',{exact:true}).waitFor()
  await privateEvidence?.finish(page)
  const activate=target=>mobile?target.tap():target.click()
  networkAvailable=true
  await activate(page.locator('.fixed button'))
  await page.getByText('Fixture connection restored: /offline',{exact:true}).waitFor()
  networkAvailable=false
  await publicEvidence?.start(page)
  await page.goto(origin+'/login')
  assert.equal(await page.locator('#urgentForm').count(),0)
  assert.equal(await page.getByText('Fixture document',{exact:false}).count(),0)
  assert.equal(await page.locator('html').getAttribute('lang'),locale)
  assert.deepEqual(blocked,[])
  await publicEvidence?.finish(page)
  networkAvailable=true
  await activate(page.locator('#retry'))
  await page.getByText('Fixture connection restored: /login',{exact:true}).waitFor()
  networkAvailable=false
  console.log('PASS offline operations and documents remain in the selected device language',locale,mobile?'mobile':'desktop')
 }finally{await ctx.close()}
}
 privateEvidence?.write();publicEvidence?.write()
}finally{await browser.close();await new Promise(r=>server.close(r))}
