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
    return query([])
   },rpc(name,args){
    window.fixture.calls.push({name,args})
    if(window.fixture.mode==="failure")return query(null,{message:"Fixture read failed"})
    if(window.fixture.mode==="missing")return query([])
    return query([{event_id:"limited-event",confirmed:window.fixture.mode==="full"?2:0}])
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
  plugin.onLoad({filter:/.*/,namespace:'fixture'},({path})=>({contents:stubs[path]}))
 }}],
})
const locales={
 nl:{limit:'Maximaal 2 bevestigde deelnemers',full:/Maximum aantal bevestigde deelnemers bereikt/},
 fr:{limit:'Maximum de 2 participants confirmés',full:/La liste d'attente est prioritaire/},
 en:{limit:'Up to 2 confirmed participants',full:/The waitlist takes priority/},
 de:{limit:'Höchstens 2 bestätigte Teilnehmende',full:/Die Warteliste hat Vorrang/},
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
    {name:'upt_event_staff_capacity',args:{p_event_ids:['limited-event']}},
   ])
  }
  assert.deepEqual(errors,[])
  await evidence?.finish(page)
  await page.close()
 }
 evidence?.write()
 console.log('PASS: 16 Staff Events browser cases (full, empty, unavailable, missing in NL/FR/EN/DE)')
}finally{await browser.close()}
