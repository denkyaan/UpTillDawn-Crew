import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'
import {shiftPlanUnknown} from '../../lib/crew/shift-plan-copy.ts'

const root=resolve(import.meta.dirname,'../..')
const origin='http://127.0.0.1:39594',bundleUrl=origin+'/bundle.js'
const plan=browserEvidencePlan({root,fixture:'localized-shift-planner-receipts',
 tracked:['components/crew/workplace-shift-planner.tsx','components/crew/shift-request-form.tsx'],bundleUrl})
const actions=['assignAvailableCrewShift','cancelShift','confirmShift','declineShift','reassignShift','updateShift',
 'cancelShiftChange','claimOpenShift','decideShiftChange','requestShiftReplacement','requestShiftSwap','respondShiftChange']
const stubs=actions.map(name=>`export function ${name}(fd){window.sent.push([${JSON.stringify(name)},Object.fromEntries(fd)]);return new Promise((ok,fail)=>window.receipts[fd.get('shift_id')]={ok,fail})}`).join('\n')
const {outputFiles}=await build({...plan.buildOptions,bundle:true,write:false,absWorkingDir:root,jsx:'automatic',
 stdin:{resolveDir:root,loader:'tsx',contents:`
 import {createRoot} from 'react-dom/client'
 import {WorkplaceShiftPlanner} from './components/crew/workplace-shift-planner'
 const locale=document.documentElement.lang
 const ids=['a','b','c','d'],people=['crew','replacement'].map(id=>({id,fullName:id,eventAvailable:true,setupAvailable:false,breakdownAvailable:false}))
 const base={userId:'crew',workplaceId:'post',roleName:'Fixture',shiftKind:'event',status:'scheduled',
 responseStatus:'pending',scheduledStart:'2026-12-19T20:30:00Z',scheduledEnd:'2026-12-19T23:30:00Z',overlapAllowed:false}
 window.sent=[];window.receipts={}
 createRoot(document.querySelector('main')).render(<WorkplaceShiftPlanner workplaceId="post" eventId="event" isAdmin
 currentUserId="crew" workplaceName="Fixture post" locale={locale} people={people} shifts={ids.map(id=>({...base,id}))}
 replacementCandidatesByShift={new Map()} swapCandidatesByShift={new Map()} openRequestShiftIds={[]}/>)
 `},
 define:{'process.env.NODE_ENV':'"production"'},
 plugins:[{name:'synthetic-roster-actions',setup(plugin){
  plugin.onResolve({filter:/^@\/lib\/actions\/uptilldawn$/},()=>({path:'actions',namespace:'fixture'}))
  plugin.onResolve({filter:/^@\/components\/crew\/driver-transport-form$/},()=>({path:'driver',namespace:'fixture'}))
  plugin.onLoad({filter:/.*/,namespace:'fixture'},({path})=>({contents:path==='driver'?'export const DriverTransportForm=()=>null':stubs}))
 }}],
})
const bundle=outputFiles.find(file=>!file.path.endsWith('.map')),evidence=plan.track(outputFiles)
const labels={nl:['Status vernieuwen','Wijziging bevestigd.'],fr:['Actualiser le statut','Modification confirmée.'],
 en:['Refresh status','Change confirmed.'],de:['Status aktualisieren','Änderung bestätigt.']}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 for(const [locale,[refresh,success]] of Object.entries(labels))for(const mobile of [false,true]){
  const page=await browser.newPage({locale,viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
  try{
   page.setDefaultTimeout(4500)
   await page.route('**/*',route=>{
    const url=route.request().url()
    if(url===bundleUrl)return route.fulfill({contentType:'text/javascript',body:Buffer.from(bundle.contents)})
    if(url===origin+'/workplaces')return route.fulfill({contentType:'text/html',body:'<!doctype html><html lang="'+locale+'"><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script src="/bundle.js"></script></html>'})
    return route.abort()
   })
   await evidence?.start(page)
   await page.goto(origin+'/workplaces')
   const click=control=>mobile?control.tap():control.click()
   for(const [index,name,id,label,reason] of [
    [0,'declineShift','a','DIENST WEIGEREN','Fixture decline reason'],
    [1,'confirmShift','b','SHIFT BEVESTIGEN',null],
    [2,'reassignShift','c','HERPLAN DIENST','Fixture reassign reason'],
    [3,'cancelShift','d','DIENST ANNULEREN','Fixture cancel reason'],
   ]){
    const row=page.locator('article').nth(index)
    const control=row.getByRole('button',{name:label,exact:true})
    if(index===0)await click(row.getByText('Ik kan deze dienst niet uitvoeren',{exact:true}))
    if(index>=2)await click(row.getByText('Dienst bewerken',{exact:true}))
    const form=row.locator('form').filter({has:page.getByRole('button',{name:label,exact:true})})
    if(index===2)await form.locator('select[name="user_id"]').selectOption('replacement')
    if(reason)await form.locator('[name="reason"]').fill(reason)
    await click(control)
    await page.waitForFunction(key=>Boolean(window.receipts[key]),id)
    assert.equal(await control.isDisabled(),true)
    const sibling=row.getByRole('button',{name:index?'DIENST WEIGEREN':'SHIFT BEVESTIGEN',exact:true,includeHidden:true})
    assert.equal(await sibling.isDisabled(),true)
    if(index===1){
     await page.evaluate(key=>window.receipts[key].ok(),id)
     await form.getByRole('status').filter({hasText:success}).waitFor()
    }else{
     await page.evaluate(key=>window.receipts[key].fail(Error('Uncertain fixture result')),id)
     await form.getByRole('alert').filter({hasText:shiftPlanUnknown[locale]}).waitFor()
     if(reason)assert.equal(await form.locator('[name="reason"]').inputValue(),reason)
    }
    assert.equal(await form.getByRole('button',{name:refresh,exact:true}).isEnabled(),true)
    assert.equal(await control.isDisabled(),true)
    assert.equal(page.url(),origin+'/workplaces')
    const sent=await page.evaluate(key=>window.sent.filter(([,fields])=>fields.shift_id===key),id)
    assert.deepEqual(sent,[[name,{shift_id:id,...(index===2?{user_id:'replacement'}:{}),...(reason?{reason}:{})}]])
   }
   await evidence?.finish(page)
   console.log('PASS shift planner receipts',locale,mobile?'mobile':'desktop')
  }finally{await page.close()}
 }
 evidence?.write()
}finally{await browser.close()}
