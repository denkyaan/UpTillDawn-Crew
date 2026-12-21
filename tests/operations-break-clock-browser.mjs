import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../modern/tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'..')
const origin='http://127.0.0.1:39736',bundleUrl=origin+'/bundle.js'
const plan=browserEvidencePlan({root,fixture:'original-live-break-clock',
 tracked:['app/(app)/operations/operations-client.tsx'],bundleUrl})
const mocks={
 'next/link':"import {createElement} from 'react';export default props=>createElement('a',props)",
 'next/navigation':'const router={refresh(){}};export function useRouter(){return router}',
 '@/lib/crew-queue':'export async function enqueue(){throw Error("unexpected write")}',
 '@/lib/crew-offline-snapshot':'export async function saveOperationsSnapshot(){}',
 '@/lib/supabase/crew-client':'export function createClient(){return {}}',
}
const {outputFiles}=await build({...plan.buildOptions,absWorkingDir:root,bundle:true,write:false,jsx:'automatic',
 stdin:{resolveDir:root,loader:'tsx',contents:`
 import {createRoot} from 'react-dom/client'
 import Operations from './app/(app)/operations/operations-client'
 const root=createRoot(document.querySelector('main'))
 const session={id:'fixture-work',event_id:'fixture-event',shift_id:'fixture-shift',started_at:'2034-01-01T10:00:00Z'}
 const pause={id:'fixture-break',work_session_id:session.id,started_at:'2034-01-01T10:30:00Z'}
 const draw=(onBreak=true,known=true)=>root.render(<Operations userId="fixture-staff" manager={false} personalWork={true}
  isAdmin={false} summaryAsOf={Date.now()} activeBreak={onBreak?pause:null} checkins={[]} checkouts={[]} shifts={[]} workplaces={[]} events={[]}
  liveSessions={[]} liveBreaks={[]} crewDirectory={[]} timeReviews={[]} operationalAlerts={[]} activeSession={session}
  summary={known?{work_session_id:session.id,active_break:onBreak,gross_seconds:3900,break_seconds:3294,
   break_allowance_seconds:3600,regular_break_seconds:3294,excess_break_seconds:0,break_balance_seconds:306,net_payable_seconds:3900}:null}/>)
 window.fixtureDraw=draw
 draw()
 `},define:{'process.env.NODE_ENV':'"production"'},plugins:[{name:'fixture-transport',setup(b){
  b.onResolve({filter:/.*/},({path})=>Object.hasOwn(mocks,path)?{path,namespace:'break-clock-test'}:undefined)
  b.onLoad({filter:/.*/,namespace:'break-clock-test'},({path})=>({loader:'js',contents:mocks[path],resolveDir:root}))
 }}]})
const bundle=outputFiles.find(file=>!file.path.endsWith('.map')),evidence=plan.track(outputFiles)
const words={
 nl:'Pauzetegoed bijna of volledig opgebruikt.',
 en:'Your break allowance is nearly or entirely used.',
 fr:'Votre temps de pause est presque ou entièrement épuisé.',
 de:'Dein Pausenguthaben ist fast oder ganz aufgebraucht.',
}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox','--disable-dev-shm-usage']})
try{
 for(const [locale,warning] of Object.entries(words))for(const mobile of [false,true]){
  const page=await browser.newPage({locale,timezoneId:mobile?'America/New_York':'UTC',
   viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
  try{
   page.setDefaultTimeout(2500)
   await page.route('**/*',r=>{
    const url=r.request().url()
    if(url===bundleUrl)return r.fulfill({contentType:'text/javascript; charset=utf-8',body:Buffer.from(bundle.contents)})
    if(url===origin+'/operations')return r.fulfill({contentType:'text/html; charset=utf-8',body:'<!doctype html><html lang="'+locale+'"><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script src="/bundle.js"></script></html>'})
    return r.abort()
   })
   const uncaught=[]
   page.on('pageerror',error=>uncaught.push(error.message))
   await evidence?.start(page)
   const start=new Date('2034-01-01T11:05:00Z')
   await page.clock.install({time:new Date(start.getTime()-1000)})
   await page.clock.pauseAt(start)
   await page.goto(origin+'/operations')
   const work=page.getByText('Werk',{exact:true}).locator('..').locator('.font-mono')
   const pause=page.getByText('Pauze',{exact:true}).locator('..').locator('.font-mono')
   const balance=page.getByText('Pauze over',{exact:true}).locator('..').locator('.font-mono')
   const alert=page.getByRole('alert')
   await balance.waitFor()
   assert.equal(await work.textContent(),'00:10:06')
   assert.equal(await balance.textContent(),'00:05:06')
   assert.equal(await alert.count(),0)
   await page.clock.runFor(5000)
   assert.equal(await balance.textContent(),'00:05:01')
   assert.equal(await alert.count(),0)
   await page.clock.runFor(1000)
   assert.equal(await balance.textContent(),'00:05:00')
   assert.equal(await alert.count(),1,'The warning must appear at the live five-minute boundary without a refresh')
   assert.equal(await alert.textContent(),warning)
   assert.equal(await work.textContent(),'00:10:06')
   assert.equal(await pause.textContent(),'00:55:00')
   await page.clock.fastForward(302000)
   assert.equal(await balance.textContent(),'00:00:00')
   assert.equal(await alert.count(),1)
   await page.evaluate(()=>window.fixtureDraw(false))
   await page.locator('[data-action="break-start"]').waitFor()
   assert.equal(await alert.count(),0)
   assert.equal(await balance.textContent(),'00:05:06')
   await page.clock.runFor(2000)
   assert.equal(await work.textContent(),'00:10:08')
   assert.equal(await balance.textContent(),'00:05:06')
   await page.evaluate(()=>window.fixtureDraw(true,false))
   await balance.waitFor({state:'detached'})
   assert.equal(await alert.count(),0)
   assert.equal(await page.locator('[data-action="break-stop"]').isEnabled(),true)
   assert.deepEqual(uncaught,[])
   await evidence?.finish(page)
   console.log(`Original break clock ${locale} ${mobile?'mobile':'desktop'}: precise five-minute warning and independent controls verified`)
  }finally{await page.close()}
 }
 evidence?.write()
}finally{await browser.close()}
