import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {build} from 'esbuild'
import {resolve} from 'node:path'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')
const evidencePlan=browserEvidencePlan({root,fixture:'staff-event-decline',tracked:['components/crew/staff-events-client.tsx'],bundleUrl:'http://127.0.0.1:39582/bundle.js'})
const stubs={
  'next/link':`import React from "react";export default function Link({href,children}){return React.createElement("a",{href},children)}`,
 'next/navigation':'export const useRouter=()=>({refresh(){}})',
  '@/lib/actions/uptilldawn':`export async function setEventAvailability(form){
  window.fixture.calls.push(Object.fromEntries(form))
  if(window.fixture.mode==="ambiguous")return {code:"availability_unconfirmed"}
  if(window.fixture.mode==="slow")return new Promise(resolve=>{ window.fixture.finishSave=resolve })
  if(window.fixture.calls.length===1)throw new Error("Temporary fixture error")
  return {saved:true}
 }`,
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
      {id:"limited-event",name:"Fixture event",start_at:when(3600000),end_at:when(7200000),registration_deadline:when(window.fixture.mode==="after"?-60000:1800000),max_joiners:null,status:"published"},
      {id:"unlimited-event",name:"Unlimited fixture",start_at:when(3600000),end_at:when(7200000),max_joiners:null,status:"published"},
     ])
    }
    if(name==="event_members"&&window.fixture.mode==="member")return query([{event_id:"limited-event"}])
    if(name==="shifts"&&window.fixture.mode==="shift-only")return query([{event_id:"limited-event"}])
    if(name==="event_availability"&&["before","after"].includes(window.fixture.mode))
     return query([{event_id:"limited-event",response:"can",setup_available:true,breakdown_available:false}])
    return query([])
   }}
  }`,
}
const {outputFiles}=await build({...evidencePlan.buildOptions,bundle:true,absWorkingDir:root,write:false,jsx:'automatic',
 stdin:{resolveDir:root,loader:'tsx',contents:`
  import {createRoot} from 'react-dom/client'
  import {StaffEventsClient} from './components/crew/staff-events-client'
  window.fixture={mode:new URL(location.href).searchParams.get("mode"),calls:[]}
  createRoot(document.querySelector('main')).render(<StaffEventsClient userId="fixture-staff" focusEvent="limited-event"/>)
 `},
 define:{'process.env.NODE_ENV':'"production"'},
 plugins:[{name:'staff-event-fixture',setup(plugin){
  plugin.onResolve({filter:/.*/},({path})=>Object.hasOwn(stubs,path)?{path,namespace:'fixture'}:undefined)
  plugin.onLoad({filter:/.*/,namespace:'fixture'},({path})=>({contents:stubs[path],resolveDir:root}))
 }}],
})

const locales={
 nl:['Reden van afmelding','Beschikbaarheid kon niet worden opgeslagen.'],
 fr:['Motif du désistement',"Impossible d’enregistrer la disponibilité."],
 en:['Cancellation reason','Could not save availability.'],
 de:['Absagegrund','Verfügbarkeit konnte nicht gespeichert werden.'],
}
const verifyLabels={
 nl:'Beschikbaarheid controleren',
 fr:'Vérifier la disponibilité',
 en:'Check availability',
 de:'Verfügbarkeit prüfen',
}
const bundle=outputFiles.find(file=>!file.path.endsWith('.map'))
const evidence=evidencePlan.track(outputFiles)
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,headless:true,args:['--no-sandbox']})
try{
 await Promise.all(Object.entries(locales).flatMap(([lang,labels])=>[
  {width:390,height:844},{width:1280,height:800}
 ].map(async viewport=>{
  const page=await browser.newPage({viewport})
  await evidence?.start(page)
  await page.route('http://127.0.0.1:39582/**',route=>route.fulfill(route.request().url().endsWith('/bundle.js')
   ?{contentType:'text/javascript; charset=utf-8',body:Buffer.from(bundle.contents)}
   :{contentType:'text/html; charset=utf-8',body:'<!doctype html><html lang="'+lang+'"><main></main><script src="/bundle.js"></script></html>'}))
  for(const mode of ['before','member','after','shift-only']){
   await page.goto('http://127.0.0.1:39582/events?mode='+mode)
   const expanded=page.locator('details[open]')
   const form=expanded.locator('form')
   await form.waitFor()
   const timesheet=expanded.locator('a[href="/timesheets?event=limited-event"]')
   if(mode==='member')await timesheet.waitFor({timeout:5000})
   else assert.equal(await timesheet.count(),0,'An event without confirmed membership must not link to an unavailable timesheet')
   const reason=form.getByLabel(labels[0])
   if(mode!=='after'){
    assert.equal(await reason.count(),0)
    await form.locator('[name=response][value=cannot]').check()
    if(mode==='member'||mode==='shift-only'){
     await form.locator('[name=setup_available][value=yes]').check()
     await form.locator('[name=breakdown_available][value=no]').check()
    }
   }
   if(mode!=='shift-only'){
    await reason.waitFor()
    await reason.fill('  a  ')
    await form.getByRole('button').click()
    assert.equal(await page.evaluate(()=>window.fixture.calls.length),0)
    await reason.fill('Fixture reason')
   }else assert.equal(await reason.count(),0)
   await form.getByRole('button').click()
   await page.getByRole('alert').filter({hasText:labels[1].replace('’', "'")}).waitFor()
   if(mode!=='shift-only')assert.equal(await reason.inputValue(),'Fixture reason')
   if(mode!=='after')assert.equal(await form.locator('[name=response][value=cannot]').isChecked(),true)
   await form.getByRole('button').click()
   await page.waitForFunction(()=>window.fixture.calls.length===2)
   const [first,retried]=await page.evaluate(()=>window.fixture.calls)
   assert.deepEqual(first,retried)
   assert.equal(first.response,'cannot')
   assert.equal(first.reason,mode==='shift-only'?undefined:'Fixture reason')
  }
  await page.clock.install({time:new Date('2026-12-17T17:00:00Z')})
  await page.goto('http://127.0.0.1:39582/events?mode=slow')
  const slowForm=page.locator('details[open] form')
  await slowForm.locator('[name=response][value=can]').check()
  await slowForm.locator('[name=setup_available][value=yes]').check()
  await slowForm.locator('[name=breakdown_available][value=no]').check()
  const saveButton=slowForm.getByRole('button')
  await saveButton.click()
  await page.waitForFunction(()=>window.fixture.calls.length===1)
  await page.clock.fastForward(11_500)
  const verify=page.getByRole('button',{name:verifyLabels[lang],exact:true})
  await verify.waitFor({timeout:5000})
  assert.equal(await saveButton.isDisabled(),true)
  assert.equal(await slowForm.locator('[name=response][value=can]').isChecked(),true)
  await page.evaluate(()=>window.fixture.finishSave())
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
  assert.equal(await verify.count(),1,'Late response must not erase the uncertain result')
  assert.equal(await page.evaluate(()=>window.fixture.calls.length),1)
  await verify.click()
  await verify.waitFor({state:'hidden'})
  assert.equal(await page.evaluate(()=>window.fixture.calls.length),1,'Status verification cannot send another write')
  await page.goto('http://127.0.0.1:39582/events?mode=ambiguous')
  const ambiguous=page.locator('details[open] form')
  await ambiguous.locator('[name=response][value=can]').check()
  await ambiguous.locator('[name=setup_available][value=yes]').check()
  await ambiguous.locator('[name=breakdown_available][value=no]').check()
  await ambiguous.getByRole('button').click()
  await verify.waitFor({timeout:5000})
  assert.equal(await ambiguous.getByRole('button').isDisabled(),true)
  assert.equal(await ambiguous.locator('[name=response][value=can]').isChecked(),true)
  await verify.click()
  await verify.waitFor({state:'hidden'})
  assert.equal(await page.evaluate(()=>window.fixture.calls.length),1,'An incomplete server receipt must not resend availability')
  await evidence?.finish(page)
  await page.close()
 })))
 evidence?.write()
 console.log('PASS: 48 availability and decline cases in four languages, on mobile and desktop')
}finally{await browser.close()}
