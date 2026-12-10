import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {build} from 'esbuild'
import {chromium} from 'playwright'
const id=n=>'f0000000-0000-4000-8000-'+String(n).padStart(12,'0')
const scope={eventId:id(1),workplaceId:null}
const makeWindow=(n,station)=>({id:id(n),workplaceId:id(n+10),station,
 startsAt:'2026-10-25T02:05:00+02:00',endsAt:'2026-10-25T02:05:00+01:00'})
const windows=[makeWindow(2,'merch'),makeWindow(3,'tokens')]
const bundle=await build({stdin:{sourcefile:'fixture.tsx',resolveDir:process.cwd(),loader:'tsx',contents:`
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
let mode='missing',saved=null,writes=[]
const server=createServer(async(req,res)=>{
 if(req.url==='/fixture.js'){res.setHeader('content-type','text/javascript');return res.end(bundle.outputFiles[0].contents)}
 if(req.method!=='POST'){res.setHeader('content-type','text/html');return res.end('<!doctype html><meta name="viewport" content="width=device-width"><main></main><script src="/fixture.js"></script>')}
 let body='';for await(const chunk of req)body+=chunk
 const {name,args}=JSON.parse(body)
 const output=(data,error=null)=>res.end(JSON.stringify({data,error}))
 assert.equal(args.p_event,scope.eventId)
 if(name==='upt_own_register_admin_drawer_windows'){
  assert.equal(args.p_workplace,null)
  return output({status:'listed',...scope,windows:mode==='missing'?[]:windows,hasOrphans:true})
 }
 assert.equal(name,'upt_own_register_admin_drawer_count')
 const win=windows.find(w=>w.id===args.p_window)
 assert.equal(args.p_workplace,win.workplaceId);assert.equal(args.p_station,win.station)
 const match={...scope,workplaceId:win.workplaceId,drawerWindowId:win.id,station:win.station}
 if(args.p_command==='preview'){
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
let browser
try{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
 const url='http://127.0.0.1:'+server.address().port
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [locale,[load,review,,missing,open,stored,confirm]] of Object.entries(labels))for(const mobile of [false,true]){
  const context=await browser.newContext({viewport:{width:mobile?390:1280,height:800},hasTouch:mobile,isMobile:mobile,serviceWorkers:'block'})
  try{
   await context.route('**/*',r=>new URL(r.request().url()).origin===url?r.continue():r.abort())
   const page=await context.newPage()
   mode='missing';saved=null;writes=[]
   const route=url+(mobile?'/portals/administration/sales':'/sales')+'?locale='+locale
   await page.goto(route)
   const list=page.getByRole('button',{name:load,exact:true}),check=page.getByRole('button',{name:review,exact:true})
   const submit=page.getByRole('button',{name:confirm,exact:true}),select=page.getByRole('combobox')
   await list.click();assert.match(await page.locator('[data-drawer-empty]').innerText(),new RegExp(missing))
   mode='orphan';await list.click()
   await select.selectOption(windows[1].id);await check.click()
   await page.getByRole('status').filter({hasText:open}).waitFor()
   assert.equal(await submit.count(),0)
   await select.selectOption(windows[0].id);assert.match(await select.locator('option:checked').innerText(),/GMT\+2.*GMT\+1/);await check.click()
   await page.getByRole('alert').waitFor()
   assert.equal(await submit.count(),0)
   mode='wrong';await check.click();await page.getByRole('alert').waitFor()
   assert.equal(await submit.count(),0)
   mode='ready';await check.click();await submit.waitFor()
   const fields=page.getByRole('textbox')
   await fields.nth(0).fill('5,00');await fields.nth(1).fill('09.333')
   assert.equal(await fields.nth(1).getAttribute('aria-invalid'),'true')
   await fields.nth(1).fill('9,50')
   assert.equal(await submit.isEnabled(),false)
   await page.getByRole('checkbox').check();await submit.click()
   await page.getByRole('alert').waitFor();assert.equal(await submit.count(),0)
   await check.click()
   await page.getByRole('heading',{name:stored,exact:true}).waitFor()
   assert.deepEqual(writes.map(x=>[x.p_opening,x.p_counted]),[[500,950]])
   assert.equal(page.url(),route)
   console.log('PASS ordinary drawer',locale,mobile?'mobile':'desktop')
  }finally{await context.close()}
 }
 console.log('Ordinary drawer closeout browser: 8/8')
}finally{await browser?.close();await new Promise(r=>server.close(r))}
