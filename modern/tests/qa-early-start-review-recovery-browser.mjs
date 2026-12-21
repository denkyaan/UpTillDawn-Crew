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
  return {rpc(name,args){return {abortSignal(){
   window.calls.push({name,args});
   if(window.mode==='stall')return new Promise(()=>{});
   if(window.mode==='wrong')return Promise.resolve({data:'other-review',error:null});
   if(window.mode==='partial-write')return Promise.resolve({data:args.p_review});
   if(window.mode==='denied')return Promise.resolve({error:{code:'P0001',message:'Ongeldige gecorrigeerde starttijd.'}});
   return Promise.resolve({data:args.p_review,error:null});
  }}},from(table){return {select(){return this},eq(field,id){window.reads.push({table,field,id});return this},
   abortSignal(){return this},maybeSingle(){
    const base=window.review;
    if(window.readMode==='stall')return new Promise(()=>{});
    if(window.readMode==='fail')return Promise.resolve({data:null,error:{message:'Fixture internal data'}});
    if(window.readMode==='other')return Promise.resolve({data:{...base,shift_id:'wrong-shift'},error:null});
    if(window.readMode==='changed-request')return Promise.resolve({data:{...base,requested_start:'2026-12-05T05:10:00.001002Z'},error:null});
    if(window.readMode==='changed-schedule')return Promise.resolve({data:{...base,scheduled_start:'2026-12-05T06:00:00.001002Z'},error:null});
    if(window.readMode==='partial')return Promise.resolve({data:base});
    if(window.readMode==='invalid-calendar')return Promise.resolve({data:{...base,status:'adjusted',adjusted_start:'2026-02-31T12:00:00Z'},error:null});
    if(window.readMode==='same-instant')return Promise.resolve({data:{...base,requested_start:'2026-12-05T06:10:00.001001+01:00'},error:null});
    if(window.readMode==='malformed')return Promise.resolve({data:{...base,status:'adjusted',adjusted_start:'invalid'},error:null});
    if(window.readMode==='approved')return Promise.resolve({data:{...base,status:'approved'},error:null});
    if(window.readMode==='adjusted')return Promise.resolve({data:{...base,status:'adjusted',adjusted_start:'2026-12-05T05:30:00Z'},error:null});
    return Promise.resolve({data:base,error:null});
   }}}}
 }`,
}
const {outputFiles}=await build({...plan.buildOptions,absWorkingDir:root,bundle:true,write:false,jsx:'automatic',
 stdin:{resolveDir:root,loader:'tsx',contents:`
 import {createRoot} from 'react-dom/client'
 import Operations from './app/(app)/operations/operations-client'
 const shift={id:'shift-fixture',event_id:'event-fixture',workplace_id:'place-fixture',role_name:'Bar',scheduled_start:'2026-12-19T23:30:00Z',scheduled_end:'2026-12-20T03:30:00Z'}
 const review={id:'review-fixture',requested_start:'2026-12-05T05:10:00.001001Z',scheduled_start:'2026-12-05T06:00:00.001001Z',reason:'Soundcheck',user_id:'fixture-worker',shift_id:shift.id,work_session_id:'session-fixture',status:'pending',adjusted_start:null}
 window.review=review
 createRoot(document.querySelector('main')).render(<Operations userId="admin" manager={false} personalWork={true}
  isAdmin summaryAsOf={Date.now()} activeBreak={null} checkins={[]} checkouts={[]} shifts={[shift]} workplaces={[{id:'place-fixture',event_id:'event-fixture',name:'Fixture Bar'}]} events={[{id:'event-fixture',name:'Fictional Venue'}]}
  liveSessions={[]} liveBreaks={[]} crewDirectory={[]} timeReviews={[review]} operationalAlerts={[]} activeSession={null} summary={null}/>)
 `},define:{'process.env.NODE_ENV':'"production"'},plugins:[{name:'fixture-transport',setup(b){
  b.onResolve({filter:/.*/},a=>a.path in mocks?{path:a.path,namespace:'stub'}:undefined)
  b.onLoad({filter:/.*/,namespace:'stub'},a=>({loader:'js',contents:mocks[a.path]}))
 }}]})
const bundle=outputFiles.find(file=>!file.path.endsWith('.map')),evidence=plan.track(outputFiles)
const words={
 nl:['Niet bevestigd','Aangepaste starttijd','GOEDKEUREN','TIJD AANPASSEN','Status controleren','Status niet beschikbaar','Nog open','Kies een geldige tijd','Vroegstart verwerkt','als verwerkt geregistreerd'],
 en:['Not confirmed','Adjusted start time','APPROVE','ADJUST TIME','Check status','Status unavailable','Still pending','Choose a valid time','Early start reviewed','recorded as reviewed'],
 fr:['Non confirmé','Heure de début ajustée','APPROUVER','AJUSTER L’HEURE','Vérifier le statut','Statut indisponible','Toujours en attente','Choisissez une heure valide','Début anticipé traité','enregistré comme traité'],
 de:['Nicht bestätigt','Angepasste Startzeit','GENEHMIGEN','ZEIT ANPASSEN','Status prüfen','Status nicht verfügbar','Noch offen','Wähle eine gültige Uhrzeit','Frühstart bearbeitet','als bearbeitet erfasst'],
}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 for(const [locale,[uncertain,label,approval,adjustment,check,unavailable,pending,invalid,saved,processed]] of Object.entries(words))for(const mobile of [false,true]){
  const page=await browser.newPage({locale,timezoneId:mobile?'America/New_York':'UTC',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
  try{
   page.setDefaultTimeout(4500)
   await page.route('**/*',r=>{
    const url=r.request().url()
    if(url===bundleUrl)return r.fulfill({contentType:'text/javascript; charset=utf-8',body:Buffer.from(bundle.contents)})
    if(url===origin+'/operations')return r.fulfill({contentType:'text/html; charset=utf-8',body:'<!doctype html><html lang="'+locale+'"><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script src="/bundle.js"></script></html>'})
    return r.abort()
   })
   await page.addInitScript(()=>{window.calls=[];window.reads=[];window.refreshes=0;window.mode='stall';window.readMode='stall'})
   const uncaught=[]
   page.on('pageerror',error=>uncaught.push(error.message))
   await evidence?.start(page)
   await page.clock.install()
   await page.goto(origin+'/operations')
   const tap=target=>mobile?target.tap():target.click()
   const area=page.locator('article').filter({hasText:'Soundcheck'})
   const approve=area.getByRole('button',{name:approval,exact:true})
   const date=area.getByLabel(label,{exact:true})
   const adjust=area.getByRole('button',{name:adjustment,exact:true})
   const msg=area.getByRole('status')
   await approve.waitFor()
   assert.equal(await adjust.isDisabled(),true)
   const hint=area.locator('p[id="early-review-time-review-fixture"]')
   assert.equal(await date.getAttribute('aria-describedby'),await hint.getAttribute('id'))
   assert.match(await hint.textContent(),/Belgi|belge/i)
   const asked=area.locator('time[datetime="2026-12-05T05:10:00.001001Z"]')
   const planned=area.locator('time[datetime="2026-12-05T06:00:00.001001Z"]')
   assert.match(await asked.textContent(),/06:10:00/)
   assert.match(await planned.textContent(),/07:00:00/)
   const personal=page.locator('article').filter({hasText:'Fictional Venue'})
   assert.match(await personal.innerText(),/00:30:00.*04:30:00/)
   await date.fill('2026-12-05T06:20')
   await adjust.evaluate(el=>{el.click();el.click()})
   await page.waitForFunction(()=>window.calls.length===1)
   await page.clock.fastForward(21000)
   await msg.filter({hasText:uncertain}).waitFor()
   const checkStatus=area.getByRole('button',{name:check,exact:true})
   assert.equal(await approve.isDisabled(),true)
   assert.equal(await adjust.isDisabled(),true)
   assert.equal(await date.inputValue(),'2026-12-05T06:20')
   assert.deepEqual(await page.evaluate(()=>window.calls),[{name:'upt_admin_review_early_start',args:{p_review:'review-fixture',p_start:'2026-12-05T05:20:00.000Z'}}])
   assert.equal(await page.evaluate(()=>window.refreshes),0)
   assert.equal(await page.evaluate(()=>window.reads.length),0,'never read or resend automatically')
   await tap(checkStatus)
   await page.waitForFunction(()=>window.reads.length===1)
   await page.clock.fastForward(9000)
   await msg.filter({hasText:unavailable}).waitFor()
   for(const readMode of ['fail','other','malformed','changed-request','changed-schedule','partial','invalid-calendar']){
    await page.evaluate(mode=>window.readMode=mode,readMode)
    await tap(checkStatus)
    await page.waitForFunction(({check,approval})=>[...document.querySelectorAll('[data-early-start-reviews] button')].some(
     button=>[check,approval].includes(button.textContent)&&!button.disabled
    ),{check,approval})
    assert.match(await msg.innerText(),new RegExp(unavailable))
    assert.equal(await approve.isDisabled(),true)
   }
   await page.evaluate(()=>window.readMode='same-instant')
   await tap(checkStatus)
   await msg.filter({hasText:pending}).waitFor()
   assert.equal(await adjust.isEnabled(),true)
   assert.equal(await date.inputValue(),'2026-12-05T06:20')
   assert.equal(await page.evaluate(()=>window.calls.length),1)
   assert.deepEqual(await page.evaluate(()=>window.reads),Array(9).fill({table:'time_review_requests',field:'id',id:'review-fixture'}))
   await page.evaluate(()=>window.mode='denied')
   await tap(approve)
   await msg.filter({hasText:invalid}).waitFor()
   assert.equal(await approve.isEnabled(),true)
   await date.fill('2026-03-29T02:30')
   await tap(adjust)
   await msg.waitFor()
   assert.equal(await page.evaluate(()=>window.calls.length),2,'nonexistent spring time cannot submit')
   await date.fill('2026-10-25T02:30')
   await tap(adjust)
   const occurrence=area.getByRole('combobox')
   await occurrence.waitFor()
   assert.equal(await adjust.isDisabled(),true)
   assert.equal(await page.evaluate(()=>window.calls.length),2,'ambiguous autumn time cannot submit without a choice')
   await page.evaluate(()=>window.mode='wrong')
   await occurrence.selectOption('earlier')
   await tap(adjust)
   await msg.filter({hasText:uncertain}).waitFor()
   assert.equal((await page.evaluate(()=>window.calls)).at(-1).args.p_start,'2026-10-25T00:30:00.000Z')
   assert.equal(await occurrence.inputValue(),'earlier')
   await page.evaluate(()=>window.readMode='pending')
   await tap(checkStatus)
   await msg.filter({hasText:pending}).waitFor()
   await page.evaluate(()=>window.mode='ok')
   await occurrence.selectOption('later')
   await tap(adjust)
   await msg.filter({hasText:saved}).waitFor()
   assert.equal((await page.evaluate(()=>window.calls)).at(-1).args.p_start,'2026-10-25T01:30:00.000Z')
   assert.equal(await page.evaluate(()=>window.calls.length),4)
   assert.equal(await page.evaluate(()=>window.refreshes),1)
   assert.equal(await approve.isDisabled(),true)
   assert.equal(await checkStatus.count(),0)
   await page.reload()
   await approve.waitFor()
   await page.evaluate(()=>window.mode='partial-write')
   await tap(approve)
   await page.waitForFunction(()=>window.calls.length===1)
   await page.waitForFunction(()=>Boolean(document.querySelector('[data-early-start-reviews] [role="status"]')?.textContent))
   assert.match(await msg.innerText(),new RegExp(uncertain))
   assert.equal(await page.evaluate(()=>window.refreshes),0)
   await evidence?.finish(page)
   for(const mode of ['approved','adjusted']){
    await page.reload()
    await page.evaluate(readMode=>{window.mode='wrong';window.readMode=readMode},mode)
    await tap(approve)
    await msg.filter({hasText:uncertain}).waitFor()
    await tap(checkStatus)
    await msg.filter({hasText:processed}).waitFor()
    assert.equal(await approve.isDisabled(),true)
    assert.equal(await checkStatus.count(),0)
    assert.equal(await page.evaluate(()=>window.calls.length),1)
    assert.equal(await page.evaluate(()=>window.refreshes),0)
   }
   assert.deepEqual(uncaught,[])
   console.log(JSON.stringify({locale,mobile,exactLocalTime:true,adjustedTimeRetained:true,localOnly:true}))
  }finally{await page.close()}
 }
 evidence?.write()
}finally{await browser.close()}
