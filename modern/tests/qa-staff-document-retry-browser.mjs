import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {build} from 'esbuild'
import {resolve} from 'node:path'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')
const evidencePlan=browserEvidencePlan({root,fixture:'staff-document-retry',tracked:['components/crew/staff-events-client.tsx'],bundleUrl:'http://127.0.0.1:39582/bundle.js'})
const stubs={
 'next/link':'export default function Link(){return null}',
 'next/navigation':'export const useRouter=()=>({refresh(){}})',
 '@/lib/actions/uptilldawn':'export async function setEventAvailability(){}',
 '@/lib/locale-preferences':'export const activeUiLocale=()=>document.documentElement.lang; export const LANGUAGE_APPLIED_EVENT="fixture-language"',
 '@/components/crew/emergency-information-panel':'export function EmergencyInformationPanel(){return null}',
 '@/lib/supabase/crew-client':`
  const query=(data,error=null)=>{
   const q={select:()=>q,eq:()=>q,neq:()=>q,order:()=>q,abortSignal:()=>q,
    then(resolve,reject){return Promise.resolve({data,error}).then(resolve,reject)}}
   return q
  }
  export function createClient(){
   return {from(name){
    if(name==="events"){
     const now=Date.now(), when=n=>new Date(now+n).toISOString()
     return query([
      {id:"limited-event",name:"Fixture event",start_at:when(3600000),end_at:when(7200000),max_joiners:2,status:"published"},
      {id:"unlimited-event",name:"Unlimited fixture",start_at:when(3600000),end_at:when(7200000),max_joiners:null,status:"published"},
     ])
    }
    if(name==="event_documents"){
     window.fixture.documentReads++
     const row={id:"fixture-doc",title:"Fixture safety plan",kind:"safety",description:null,
      file_name:"fixture.pdf",file_size_bytes:null,storage_path:"fixture.pdf",offline_critical:false,audience:"event",workplace_id:null}
     if(window.fixture.malformed&&window.fixture.documentReads===1)delete row.description
     return query([row])
    }
    return query([])
   }, storage:{from(){return {async createSignedUrls(){
    window.fixture.storageCalls++
    if(window.fixture.expiry)return {data:[{path:"fixture.pdf",signedUrl:"http://127.0.0.1:39582/download/"+window.fixture.storageCalls}],error:null}
    if(window.fixture.storageCalls===1)return {data:null,error:{message:"Fixture temporary Storage failure"}}
    return {data:[{path:"fixture.pdf",signedUrl:"http://127.0.0.1:39582/download"}],error:null}
   }}}},rpc(){return query([])}}
  }`,
}
const {outputFiles}=await build({...evidencePlan.buildOptions,bundle:true,absWorkingDir:root,write:false,jsx:'automatic',
 stdin:{resolveDir:root,loader:'tsx',contents:`
  import {createRoot} from 'react-dom/client'
  import {StaffEventsClient} from './components/crew/staff-events-client'
  const scenario=new URL(location.href).searchParams
  window.fixture={storageCalls:0,documentReads:0,expiry:scenario.has("expiry"),malformed:scenario.has("malformed")}
  createRoot(document.querySelector('main')).render(<StaffEventsClient userId="fixture-staff" focusEvent="limited-event"/>)
 `},
 define:{'process.env.NODE_ENV':'"production"'},
 plugins:[{name:'staff-event-fixture',setup(plugin){
  plugin.onResolve({filter:/.*/},({path})=>Object.hasOwn(stubs,path)?{path,namespace:'fixture'}:undefined)
  plugin.onLoad({filter:/.*/,namespace:'fixture'},({path})=>({contents:stubs[path]}))
 }}],
})
const bundle=outputFiles.find(file=>!file.path.endsWith('.map'))
const evidence=evidencePlan.track(outputFiles)
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,headless:true,args:['--no-sandbox']})
const retryLabels={nl:'Opnieuw proberen',fr:'Réessayer',en:'Try again',de:'Erneut versuchen'}
const unavailableLabels={nl:'Documentlink niet beschikbaar.',fr:'Lien du document indisponible.',en:'Document link unavailable.',de:'Dokumentlink nicht verfügbar.'}
try{
 for(const [lang,retryName] of Object.entries(retryLabels)){
  const page=await browser.newPage({viewport:lang==='nl'||lang==='de'?{width:390,height:844}:{width:1280,height:800}})
  const errors=[]
  page.on('pageerror',err=>errors.push(err.message))
  await evidence?.start(page)
  await page.route('http://127.0.0.1:39582/**',route=>route.fulfill(route.request().url().endsWith('/bundle.js')
   ?{contentType:'text/javascript; charset=utf-8',body:Buffer.from(bundle.contents)}
   :{contentType:'text/html; charset=utf-8',body:'<!doctype html><html lang="'+lang+'"><main></main><script src="/bundle.js"></script></html>'}))
  await page.goto('http://127.0.0.1:39582/events?malformed=1')
  const invalidList=page.getByRole('alert').filter({has:page.getByRole('button',{name:retryName,exact:true})})
  await invalidList.waitFor()
  assert.equal(await page.evaluate(()=>window.fixture.storageCalls),0,'A malformed list must not request private links')
  await invalidList.getByRole('button',{name:retryName,exact:true}).click()
  await page.getByText('Fixture safety plan',{exact:false}).waitFor()
  await page.waitForFunction(()=>window.fixture.storageCalls===1)
  await page.getByText(unavailableLabels[lang],{exact:false}).waitFor()
  const retry=page.getByRole('button',{name:retryName,exact:true})
  const open=page.locator('a[href="/download"],a[href="http://127.0.0.1:39582/download"]')
  assert.equal(await open.count(),0,'No file access until Storage supplies an authorized link')
  await retry.click()
  await open.waitFor()
  assert.equal(await page.evaluate(()=>window.fixture.storageCalls),2)
  assert.equal(await retry.count(),0)
  assert.deepEqual(errors,[])
  await evidence?.finish(page)
  await page.close()
  const expiry=await browser.newPage({viewport:lang==='nl'||lang==='de'?{width:390,height:844}:{width:1280,height:800}})
  await expiry.clock.install({time:new Date('2026-12-11T12:00:00Z')})
  await expiry.route('http://127.0.0.1:39582/**',route=>route.fulfill(route.request().url().endsWith('/bundle.js')
   ?{contentType:'text/javascript; charset=utf-8',body:Buffer.from(bundle.contents)}
   :{contentType:'text/html; charset=utf-8',body:'<!doctype html><html lang="'+lang+'"><main></main><script src="/bundle.js"></script></html>'}))
  await evidence?.start(expiry)
  await expiry.goto('http://127.0.0.1:39582/events?expiry=1')
  const first=expiry.locator('a[href="http://127.0.0.1:39582/download/1"]')
  await first.waitFor()
  await expiry.clock.fastForward(9*60_000)
  assert.equal(await first.count(),1,'A current authorized link remains usable')
  await expiry.clock.fastForward(61_000)
  const retryExpired=expiry.getByRole('button',{name:retryName,exact:true})
  await expiry.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
  assert.equal(await first.count(),0,'Expired Storage links must not stay clickable')
  await retryExpired.click()
  await expiry.locator('a[href="http://127.0.0.1:39582/download/2"]').waitFor()
  assert.equal(await expiry.evaluate(()=>window.fixture.storageCalls),2)
  await evidence?.finish(expiry)
  await expiry.close()
 }
 evidence?.write()
 console.log('PASS: malformed Staff document lists, interrupted signing and expired links can be retried in NL/FR/EN/DE')
}finally{await browser.close()}
