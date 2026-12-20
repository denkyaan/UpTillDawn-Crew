import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {resolve} from 'node:path'
import {browserEvidencePlan} from '../modern/tooling/chromium-source-evidence.mjs'
const root=resolve(import.meta.dirname,'..')
const port=39609,url='http://127.0.0.1:'+port
const plan=browserEvidencePlan({root,fixture:'original-ordinary-drawer-closeout',bundleUrl:url+'/fixture.js',
 tracked:['components/sales/ordinary-drawer-closeout.tsx','components/sales/ordinary-drawer-planner.tsx']})
const id=n=>'f0000000-0000-4000-8000-'+String(n).padStart(12,'0')
const scope={eventId:id(1),workplaceId:null}
const makeWindow=(n,station)=>({id:id(n),workplaceId:id(n+10),station,
 startsAt:'2026-10-25T02:05:00+02:00',endsAt:'2026-10-25T02:05:00+01:00'})
const windows=[makeWindow(2,'merch'),makeWindow(3,'tokens')]
const {outputFiles}=await build({outfile:'fixture.js',...plan.buildOptions,stdin:{sourcefile:'fixture.tsx',resolveDir:root,loader:'tsx',contents:`
 import React from 'react'
 import {createRoot} from 'react-dom/client'
 import {OrdinaryDrawerCloseout} from './components/sales/ordinary-drawer-closeout'
 async function rpc(name,args){
  const res=await fetch('/fixture',{method:'POST',body:JSON.stringify({name,args})})
  return res.json()
 }
 const page=new URL(location.href)
 createRoot(document.querySelector('main')).render(<OrdinaryDrawerCloseout scope={${JSON.stringify(scope)}}
   names={${JSON.stringify(Object.fromEntries(windows.map(w=>[w.workplaceId,'Desk '+w.station])))}} locale={page.searchParams.get('locale')} rpc={rpc}/>)
`},jsx:'automatic',bundle:true,write:false,platform:'browser',define:{'process.env.NODE_ENV':'"production"'}})
const evidence=plan.track(outputFiles)
const bundle=outputFiles.find(file=>file.path.endsWith('.js')).contents
const desks=windows.map(({workplaceId,station})=>({workplaceId,station}))
let mode='missing',saved=null,writes=[],planCalls=[],changeCalls=[],active=[]
let temporarilyFailList=false
const server=createServer(async(req,res)=>{
 if(req.url==='/fixture.js'){res.setHeader('content-type','text/javascript; charset=utf-8');return res.end(bundle)}
 if(req.method!=='POST'){res.setHeader('content-type','text/html; charset=utf-8');return res.end('<!doctype html><meta name="viewport" content="width=device-width"><main></main><script src="/fixture.js"></script>')}
 let body='';for await(const chunk of req)body+=chunk
 const {name,args}=JSON.parse(body)
 const output=(data,error=null)=>res.end(JSON.stringify({data,error}))
 assert.equal(args.p_event,scope.eventId)
 if(name==='upt_own_register_admin_drawer_windows'){
  assert.equal(args.p_workplace,null)
  if(temporarilyFailList){
   const failure=temporarilyFailList;temporarilyFailList=false
   if(failure==='stall'){const snapshot=[...active];setTimeout(()=>output({status:'listed',...scope,windows:snapshot,hasOrphans:true,desks}),2500);return}
   return output(null,{code:'transport'})
  }
  return output({status:'listed',...scope,windows:mode==='missing'?[]:active,hasOrphans:true,desks})
 }
 if(name==='upt_own_register_admin_plan_drawer'){
  assert.equal(args.p_workplace,desks[0].workplaceId);assert.equal(args.p_station,'merch')
  assert.equal(args.p_start,'2027-10-31T00:10:00.000Z');assert.equal(args.p_end,'2027-10-31T01:10:00.000Z')
  planCalls.push(args)
  if(planCalls.length===1)return output(null,{code:'23P01'})
  if(planCalls.length===2){setTimeout(()=>output(null,{code:'transport'}),2500);return}
  assert.deepEqual(args,planCalls[1])
  const next={id:args.p_window,workplaceId:args.p_workplace,station:args.p_station,startsAt:args.p_start,endsAt:args.p_end,canChange:true}
  active.push(next)
  return output({status:'planned',eventId:args.p_event,...next})
 }
 if(name==='upt_own_register_admin_change_drawer'){
  assert.equal(args.p_confirmed,true);assert.equal(args.p_workplace,desks[0].workplaceId);assert.equal(args.p_station,'merch')
  changeCalls.push(args)
  const n=changeCalls.length,correcting=n!==3
  const result={status:correcting?'corrected':'cancelled',eventId:args.p_event,workplaceId:args.p_workplace,station:args.p_station,
   originalId:args.p_window,changeId:args.p_change,startsAt:args.p_start,endsAt:args.p_end}
  if(n!==2){
   active=active.filter(row=>row.id!==args.p_window)
   if(correcting)active.push({id:args.p_change,workplaceId:args.p_workplace,station:args.p_station,startsAt:args.p_start,endsAt:args.p_end,canChange:true})
  }
  if(n===1){setTimeout(()=>output(result),2500);return}
  if(n===2){assert.deepEqual(args,changeCalls[0]);temporarilyFailList=true}
  if(n===3){assert.equal(args.p_start,null);assert.equal(args.p_end,null);temporarilyFailList='stall'}
  return output(result)
 }
 assert.equal(name,'upt_own_register_admin_drawer_count')
 const win=windows.find(w=>w.id===args.p_window)
 assert.equal(args.p_workplace,win.workplaceId);assert.equal(args.p_station,win.station)
 const match={...scope,workplaceId:win.workplaceId,drawerWindowId:win.id,station:win.station}
 if(args.p_command==='preview'){
  if(mode==='stalled'){setTimeout(()=>output({...match,status:'window-open'}),2500);return}
  if(saved&&saved.drawerWindowId===win.id)return output(saved)
  if(win.station==='tokens')return output({status:'window-open',...match})
  if(mode==='orphan')return output({status:'unattributed-history',...match})
  if(mode==='wrong')return output({...match,workplaceId:windows[1].workplaceId,status:'ready',fingerprint:'a'.repeat(64),receiptCount:1,bookedCents:400})
  return output({...match,status:'ready',fingerprint:'a'.repeat(64),receiptCount:1,bookedCents:400})
 }
 assert.equal(args.p_command,'confirm');assert.equal(args.p_confirmed,true);assert.equal(args.p_fingerprint,'a'.repeat(64))
 writes.push(args)
 saved={...match,status:'confirmed',requestId:args.p_request,confirmedAt:'2026-12-10T12:00:00Z',receiptCount:1,
  bookedCents:400,openingCents:args.p_opening,countedCents:args.p_counted,differenceCents:args.p_counted-args.p_opening-400}
 return output(null,{code:'transport'}) // Saved, but the client did not receive confirmation.
})
const labels={
 nl:['Kasvensters laden','Bekijk telling','Deze eigen kassa','Er is geen kasvenster','Dit kasvenster loopt nog','Telling opgeslagen','Telling definitief bevestigen'],
 en:['Load drawer periods','Review count','The own register','No drawer period','This drawer period is still open','Count saved','Confirm final count'],
 fr:['Charger les périodes de caisse','Vérifier le comptage','La caisse interne','Aucune période de caisse','Cette période de caisse est encore ouverte','Comptage enregistré','Confirmer le comptage définitif'],
 de:['Kassenzeiträume laden','Zählung prüfen','Die eigene Kasse','Für diese Auswahl ist kein Kassenzeitraum','Dieser Kassenzeitraum ist noch offen','Zählung gespeichert','Zählung endgültig bestätigen'],
}
const stations={nl:['Merch','Tokens'],en:['Merchandise','Tokens'],fr:['Produits dérivés','Jetons'],de:['Merch','Token']}
let browser
try{
 await new Promise(resolve=>server.listen(port,'127.0.0.1',resolve))
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [locale,[load,review,,missing,open,stored,confirm]] of Object.entries(labels))for(const mobile of [false,true]){
  const context=await browser.newContext({viewport:{width:mobile?390:1280,height:800},hasTouch:mobile,isMobile:mobile,serviceWorkers:'block'})
  try{
   await context.route('**/*',r=>new URL(r.request().url()).origin===url?r.continue():r.abort())
   const page=await context.newPage()
   await evidence?.start(page)
   await page.addInitScript(()=>{
    const schedule=window.setTimeout.bind(window)
    window.setTimeout=(fn,milliseconds,...args)=>schedule(fn,[7000,12000].includes(milliseconds)?500:milliseconds,...args)
   })
   mode='missing';saved=null;writes=[];planCalls=[];changeCalls=[];active=[...windows]
   const route=url+(mobile?'/portals/administration/sales':'/sales')+'?locale='+locale
   await page.goto(route)
   const list=page.getByRole('button',{name:load,exact:true}),check=page.getByRole('button',{name:review,exact:true})
   const submit=page.getByRole('button',{name:confirm,exact:true})
   const select=page.locator('select').filter({has:page.locator('option[value="'+windows[0].id+'"]')})
   await list.click();assert.match(await page.locator('[data-drawer-empty]').innerText(),new RegExp(missing))
   mode='orphan';await list.click()
   for(const [index,window] of windows.entries()){
    const option=select.locator('option[value="'+window.id+'"]')
    assert.equal((await option.innerText()).split(' · ')[1],stations[locale][index],'Show the actual station, not an adjacent translation')
   }
   await select.selectOption(windows[1].id);await check.click()
   await page.getByRole('status').filter({hasText:open}).waitFor()
   assert.equal(await submit.count(),0)
   await select.selectOption(windows[0].id);assert.match(await select.locator('option:checked').innerText(),/GMT\+2.*GMT\+1/);await check.click()
   await page.getByRole('alert').waitFor()
   assert.equal(await submit.count(),0)
   mode='wrong';await check.click();await page.getByRole('alert').waitFor()
   assert.equal(await submit.count(),0)
   mode='stalled';await check.click();await page.getByRole('alert').waitFor({timeout:1500})
   assert.equal(await check.isEnabled(),true,'A stalled preview must release the controls')
   assert.equal(writes.length,0,'Retrying a preview must never write')
   mode='ready';await check.click();await submit.waitFor()
   const fields=page.locator('input[inputmode=decimal]')
   await fields.nth(0).fill('5,00');await fields.nth(1).fill('09.333')
   assert.equal(await fields.nth(1).getAttribute('aria-invalid'),'true')
   await fields.nth(1).fill('9,50')
   assert.equal(await submit.isEnabled(),false)
   await page.getByRole('checkbox').check();await submit.click()
   await page.getByRole('alert').waitFor({timeout:1500});assert.equal(await submit.count(),0)
   await check.click()
   await page.getByRole('heading',{name:stored,exact:true}).waitFor()
   assert.deepEqual(writes.map(x=>[x.p_opening,x.p_counted]),[[500,950]])
   const planner=page.locator('[data-drawer-planner]'),date=planner.locator('input[type=datetime-local]')
   await planner.getByRole('combobox').selectOption(desks[0].workplaceId)
   await date.nth(0).fill('2027-03-28T02:10')
   await planner.locator('[data-drawer-time-gap=start]').waitFor()
   await date.nth(0).fill('2027-10-31T02:10');await date.nth(1).fill('2027-10-31T02:10')
   const plan=planner.getByRole('button')
   assert.equal(await plan.isEnabled(),false)
   await planner.getByRole('combobox').nth(1).selectOption('earlier')
   await planner.getByRole('combobox').nth(2).selectOption('later')
   await plan.click();await planner.getByRole('alert').waitFor()
   assert.equal(await date.nth(0).isEnabled(),true)
   await plan.click();await planner.getByRole('alert').waitFor({timeout:1500})
   assert.equal(await date.nth(0).isEnabled(),false)
   await plan.click();await planner.getByRole('status').waitFor()
   assert.equal(planCalls.length,3);assert.notEqual(planCalls[0].p_window,planCalls[1].p_window)
   assert.equal(await select.locator('option[value="'+planCalls[2].p_window+'"]').count(),1)
   await select.selectOption(planCalls[2].p_window)
   await page.locator('[data-drawer-change=replace]').click()
   await planner.locator('input[type=datetime-local]').nth(0).fill('2027-11-02T22:10')
   await planner.locator('input[type=datetime-local]').nth(1).fill('2027-11-03T02:10')
   const sendChange=planner.locator('button[type=submit]')
   assert.equal(await sendChange.isEnabled(),false)
   await planner.getByRole('checkbox').check();await sendChange.click()
   await planner.getByRole('alert').waitFor({timeout:1500})
   assert.equal(await planner.getByRole('checkbox').isEnabled(),false)
   await sendChange.click();await page.locator('[data-drawer-change-notice=corrected]').waitFor({timeout:2000})
   await page.getByRole('alert').waitFor()
   assert.equal(await sendChange.count(),0,'An acknowledged change is never offered again after a list read fails')
   assert.equal(await select.count(),0,'The stale drawer periods must not remain selectable')
   await list.click()
   assert.equal(changeCalls.length,2,'Reloading only reads the period list')
   assert.equal(await select.locator('option[value="'+planCalls[2].p_window+'"]').count(),0)
   await select.selectOption(changeCalls[1].p_change)
   await page.locator('[data-drawer-change=cancel]').click()
   assert.equal(await sendChange.isEnabled(),false)
   await planner.getByRole('checkbox').check();await sendChange.click()
   await page.locator('[data-drawer-change-notice=cancelled]').waitFor()
   await page.getByRole('alert').waitFor()
   assert.equal(await select.count(),0,'A pending refresh cannot put a cancelled period back on screen')
   assert.equal(await list.isEnabled(),true,'List refresh times out independently from an acknowledged cancellation')
   await list.click()
   assert.equal(changeCalls.length,3,'A timed-out read never resends an acknowledged change')
   assert.equal(await select.locator('option[value="'+changeCalls[1].p_change+'"]').count(),0)
   assert.equal(page.url(),route)
   await evidence?.finish(page)
   console.log('PASS ordinary drawer',locale,mobile?'mobile':'desktop')
  }finally{await context.close()}
 }
 evidence?.write()
 console.log('Ordinary drawer closeout browser: 8/8')
}finally{await browser?.close();await new Promise(r=>server.close(r))}
