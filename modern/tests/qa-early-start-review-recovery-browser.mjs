import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')
const origin='http://127.0.0.1:39598',bundleUrl=origin+'/bundle.js'
const plan=browserEvidencePlan({root,fixture:'early-start-review-recovery',
 tracked:['app/(app)/operations/operations-client.tsx'],bundleUrl})
const mocks={
 'next/link':'export default function Link(){return null}',
 'next/navigation':'export function useRouter(){return {refresh(){window.refreshes++}}}',
 '@/lib/crew-queue':'export async function enqueue(){throw Error("unexpected queue")}',
 '@/lib/crew-offline-snapshot':'export async function saveOperationsSnapshot(){}',
 '@/lib/supabase/crew-client':`export function createClient(){
  return {rpc(name,args){window.calls.push({name,args});
   if(window.mode==='throw')return Promise.reject(Error("Fixture sensitive transport data"));
   if(window.mode==='denied')return Promise.resolve({error:{message:'Fixture validation denial'}});
   return Promise.resolve({error:null});
  }}
 }`,
}
const {outputFiles}=await build({...plan.buildOptions,absWorkingDir:root,bundle:true,write:false,jsx:'automatic',
 stdin:{resolveDir:root,loader:'tsx',contents:`
 import {createRoot} from 'react-dom/client'
 import Operations from './app/(app)/operations/operations-client'
 const shift={id:'shift-fixture',event_id:'event-fixture',workplace_id:'place-fixture',role_name:'Bar',scheduled_start:'2026-12-19T23:30:00Z',scheduled_end:'2026-12-20T03:30:00Z'}
 const review={id:'review-fixture',requested_start:'2026-12-05T05:10:00Z',scheduled_start:'2026-12-05T06:00:00Z',reason:'Soundcheck',user_id:'fixture-worker'}
 createRoot(document.querySelector('main')).render(<Operations userId="admin" manager={false} personalWork={true}
  isAdmin summaryAsOf={Date.now()} activeBreak={null} checkins={[]} checkouts={[]} shifts={[shift]} workplaces={[{id:'place-fixture',event_id:'event-fixture',name:'Fixture Bar'}]} events={[{id:'event-fixture',name:'Fictional Venue'}]}
  liveSessions={[]} liveBreaks={[]} crewDirectory={[]} timeReviews={[review]} operationalAlerts={[]} activeSession={null} summary={null}/>)
 `},define:{'process.env.NODE_ENV':'"production"'},plugins:[{name:'fixture-transport',setup(b){
  b.onResolve({filter:/.*/},a=>a.path in mocks?{path:a.path,namespace:'stub'}:undefined)
  b.onLoad({filter:/.*/,namespace:'stub'},a=>({loader:'js',contents:mocks[a.path]}))
 }}]})
const bundle=outputFiles.find(file=>!file.path.endsWith('.map')),evidence=plan.track(outputFiles)
const words={
 nl:['Niet bevestigd','Aangepaste starttijd'],
 en:['Not confirmed','Adjusted start time'],
 fr:['Non confirmé','Heure de début ajustée'],
 de:['Nicht bestätigt','Angepasste Startzeit'],
}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 for(const [locale,[uncertain,label]] of Object.entries(words))for(const mobile of [false,true]){
  const page=await browser.newPage({locale,timezoneId:mobile?'America/New_York':'UTC',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
  try{
   page.setDefaultTimeout(4500)
   await page.route('**/*',r=>{
    const url=r.request().url()
    if(url===bundleUrl)return r.fulfill({contentType:'text/javascript; charset=utf-8',body:Buffer.from(bundle.contents)})
    if(url===origin+'/operations')return r.fulfill({contentType:'text/html; charset=utf-8',body:'<!doctype html><html lang="'+locale+'"><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script src="/bundle.js"></script></html>'})
    return r.abort()
   })
   await page.addInitScript(()=>{window.calls=[];window.refreshes=0;window.mode='throw'})
   const uncaught=[]
   page.on('pageerror',error=>uncaught.push(error.message))
   await evidence?.start(page)
   await page.goto(origin+'/operations')
   const tap=target=>mobile?target.tap():target.click()
   const area=page.locator('article').filter({hasText:'Soundcheck'})
   const approve=area.getByRole('button',{name:'GOEDKEUREN',exact:true})
   const date=area.getByLabel(label,{exact:true})
   const adjust=area.getByRole('button',{name:'TIJD AANPASSEN',exact:true})
   const msg=area.getByRole('status')
   await approve.waitFor()
   assert.equal(await adjust.isDisabled(),true)
   const hint=area.locator('p[id="early-review-time-review-fixture"]')
   assert.equal(await date.getAttribute('aria-describedby'),await hint.getAttribute('id'))
   assert.match(await hint.textContent(),/Belgi|belge/i)
   const asked=area.locator('time[datetime="2026-12-05T05:10:00Z"]')
   const planned=area.locator('time[datetime="2026-12-05T06:00:00Z"]')
   assert.match(await asked.textContent(),/06:10:00/)
   assert.match(await planned.textContent(),/07:00:00/)
   const personal=page.locator('article').filter({hasText:'Fictional Venue'})
   assert.match(await personal.innerText(),/00:30:00.*04:30:00/)
   await date.fill('2026-12-05T06:20')
   await adjust.evaluate(el=>{el.click();el.click()})
   await msg.filter({hasText:uncertain}).waitFor()
   assert.equal(await adjust.isEnabled(),true)
   assert.equal(await date.inputValue(),'2026-12-05T06:20')
   assert.deepEqual(await page.evaluate(()=>window.calls),[{name:'upt_admin_review_early_start',args:{p_review:'review-fixture',p_start:'2026-12-05T05:20:00.000Z'}}])
   assert.equal(await page.evaluate(()=>window.refreshes),1,'refresh without repeating the write after uncertain result')
   assert.equal(await area.getByText('Fixture sensitive transport data',{exact:false}).count(),0)
   await page.evaluate(()=>window.mode='denied')
   await tap(approve)
   await msg.filter({hasText:'Fixture validation denial'}).waitFor()
   assert.equal(await approve.isEnabled(),true)
   await page.evaluate(()=>window.mode='ok')
   await tap(adjust)
   await msg.filter({hasText:'Vroegstart verwerkt'}).waitFor()
   assert.equal(await page.evaluate(()=>window.calls.length),3)
   assert.equal(await page.evaluate(()=>window.refreshes),2)
   await date.fill('2026-03-29T02:30')
   await tap(adjust)
   await msg.waitFor()
   assert.equal(await page.evaluate(()=>window.calls.length),3,'nonexistent spring time cannot submit')
   await date.fill('2026-10-25T02:30')
   await tap(adjust)
   const occurrence=area.getByRole('combobox')
   await occurrence.waitFor()
   assert.equal(await adjust.isDisabled(),true)
   assert.equal(await page.evaluate(()=>window.calls.length),3,'ambiguous autumn time cannot submit without a choice')
   await occurrence.selectOption('earlier')
   await tap(adjust)
   assert.equal((await page.evaluate(()=>window.calls)).at(-1).args.p_start,'2026-10-25T00:30:00.000Z')
   await occurrence.selectOption('later')
   await tap(adjust)
   assert.equal((await page.evaluate(()=>window.calls)).at(-1).args.p_start,'2026-10-25T01:30:00.000Z')
   assert.equal(await page.evaluate(()=>window.calls.length),5)
   assert.deepEqual(uncaught,[])
   await evidence?.finish(page)
   console.log(JSON.stringify({locale,mobile,exactLocalTime:true,adjustedTimeRetained:true,localOnly:true}))
  }finally{await page.close()}
 }
 evidence?.write()
}finally{await browser.close()}
