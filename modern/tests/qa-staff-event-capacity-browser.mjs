import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {build} from 'esbuild'
import {resolve} from 'node:path'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')
const evidencePlan=browserEvidencePlan({root,fixture:'staff-event-capacity',tracked:['components/crew/staff-events-client.tsx'],bundleUrl:'http://127.0.0.1:39582/bundle.js'})
const stubs={
 'next/link':'export default function Link(){return null}',
 'next/navigation':'export const useRouter=()=>({refresh(){}})',
 '@/lib/actions/uptilldawn':'export async function setEventAvailability(){}',
 '@/lib/locale-preferences':'export const activeUiLocale=()=>document.documentElement.lang; export const LANGUAGE_APPLIED_EVENT="fixture-language"',
 '@/components/crew/emergency-information-panel':`import React from "react";export function EmergencyInformationPanel({info}){return React.createElement("p",{"data-fixture-emergency":true},info.assemblyPoint??"No fixture point")}`,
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
      {id:"442f6f51-f85e-42d2-8a55-6ff1347e9703",name:"Fixture event",start_at:when(3600000),end_at:when(7200000),max_joiners:2,status:"published"},
      {id:"f2a6a987-2726-4b79-9f96-5973e359cc88",name:"Unlimited fixture",start_at:when(3600000),end_at:when(7200000),max_joiners:null,status:"published"},
     ])
    }
    if(name==="event_emergency_information"){
     window.fixture.emergencyReads++
     if(window.fixture.emergency&&window.fixture.emergencyReads===1)return query(null,{code:"PGRST002"})
     if(window.fixture.emergency)return query([{event_id:"442f6f51-f85e-42d2-8a55-6ff1347e9703",emergency_number:"112",first_aid_contact:null,
      security_contact:null,assembly_point:"Fixture muster point",procedure:null,updated_at:"2026-12-11T12:00:00Z"}])
    }
    return query([])
   },rpc(name,args){
    window.fixture.calls.push({name,args})
    if(window.fixture.mode==="failure")return query(null,{message:"Fixture read failed"})
    if(window.fixture.mode==="missing")return query([])
    return query([{event_id:"442f6f51-f85e-42d2-8a55-6ff1347e9703",confirmed:window.fixture.mode==="full"?2:0}])
   }}
  }`,
}
const {outputFiles}=await build({...evidencePlan.buildOptions,bundle:true,absWorkingDir:root,write:false,jsx:'automatic',
 stdin:{resolveDir:root,loader:'tsx',contents:`
  import {createRoot} from 'react-dom/client'
  import {StaffEventsClient} from './components/crew/staff-events-client'
  const params=new URL(location.href).searchParams
  window.fixture={mode:params.get("mode"),emergency:params.has("emergency"),emergencyReads:0,calls:[]}
  createRoot(document.querySelector('main')).render(<StaffEventsClient userId="fixture-staff" focusEvent="442f6f51-f85e-42d2-8a55-6ff1347e9703"/>)
 `},
 define:{'process.env.NODE_ENV':'"production"'},
 plugins:[{name:'staff-event-fixture',setup(plugin){
  plugin.onResolve({filter:/.*/},({path})=>Object.hasOwn(stubs,path)?{path,namespace:'fixture'}:undefined)
  plugin.onLoad({filter:/.*/,namespace:'fixture'},({path})=>({contents:stubs[path],resolveDir:root}))
 }}],
})
const locales={
 nl:{limit:'Maximaal 2 bevestigde deelnemers',full:/Maximum aantal bevestigde deelnemers bereikt/},
 fr:{limit:'Maximum de 2 participants confirmés',full:/La liste d'attente est prioritaire/},
 en:{limit:'Up to 2 confirmed participants',full:/The waitlist takes priority/},
 de:{limit:'Höchstens 2 bestätigte Teilnehmende',full:/Die Warteliste hat Vorrang/},
}
const emergencyCopy={
 nl:['Noodinformatie kon niet worden geladen.','Opnieuw proberen'],
 fr:['Impossible de charger les informations d’urgence.','Réessayer'],
 en:['Emergency information could not be loaded.','Try again'],
 de:['Notfallinformationen konnten nicht geladen werden.','Erneut versuchen'],
}
const bundle=outputFiles.find(file=>!file.path.endsWith('.map'))
const evidence=evidencePlan.track(outputFiles)
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,headless:true,args:['--no-sandbox']})
try{
 for(const [lang,copy] of Object.entries(locales)){
  const page=await browser.newPage({viewport:lang==='nl'||lang==='de'?{width:390,height:844}:{width:1280,height:800}})
  await evidence?.start(page)
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.route('http://127.0.0.1:39582/**',route=>route.fulfill(route.request().url().endsWith('/bundle.js')
   ?{contentType:'text/javascript; charset=utf-8',body:Buffer.from(bundle.contents)}
   :{contentType:'text/html; charset=utf-8',body:'<!doctype html><html lang="'+lang+'"><main></main><script src="/bundle.js"></script></html>'}))
  for(const mode of ['full','empty','failure','missing']){
   await page.goto('http://127.0.0.1:39582/events?mode='+mode)
   await page.getByText('Fixture event',{exact:true}).waitFor()
   await page.waitForFunction(()=>window.fixture.calls.length===1)
   if(mode==='full'){
    await page.getByText('2/2',{exact:true}).waitFor()
    await page.getByText(copy.full).waitFor()
   }else if(mode==='empty'){
    await page.getByText('0/2',{exact:true}).waitFor()
    assert.equal(await page.getByText(copy.full).count(),0)
   }else{
    await page.getByText(copy.limit,{exact:true}).waitFor()
    assert.equal(await page.getByText('0/2',{exact:true}).count(),0)
    assert.equal(await page.getByText(copy.full).count(),0)
   }
   assert.deepEqual(await page.evaluate(()=>window.fixture.calls),[
    {name:'upt_event_staff_capacity',args:{p_event_ids:['442f6f51-f85e-42d2-8a55-6ff1347e9703']}},
   ])
  }
  await page.goto('http://127.0.0.1:39582/events?mode=empty&emergency')
  const [unavailable,retryLabel]=emergencyCopy[lang]
  await page.getByText('Fixture event',{exact:true}).waitFor({timeout:5000})
  await page.getByText('0/2',{exact:true}).waitFor()
  await page.getByText(unavailable,{exact:true}).waitFor()
  assert.equal(await page.locator('[data-fixture-emergency]').count(),0)
  await page.getByRole('button',{name:retryLabel,exact:true}).click()
  await page.getByText('Fixture muster point',{exact:true}).waitFor()
  assert.equal(await page.evaluate(()=>window.fixture.emergencyReads),2)
  assert.equal(await page.evaluate(()=>window.fixture.calls.length),1,'Retry the emergency read only')
  assert.deepEqual(errors,[])
  await evidence?.finish(page)
  await page.close()
 }
 evidence?.write()
 console.log('PASS: 20 Staff Events browser cases (capacity and isolated emergency recovery in NL/FR/EN/DE)')
}finally{await browser.close()}
