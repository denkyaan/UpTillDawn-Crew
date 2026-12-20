import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {resolve} from 'node:path'
import {browserEvidencePlan} from '../modern/tooling/chromium-source-evidence.mjs'
import {closeoutCopy} from '../lib/sales/own-shift-closeout-copy.ts'
const id=n=>'f0000000-0000-4000-8000-'+String(n).padStart(12,'0')
const scope={eventId:id(1),workplaceId:id(2),station:'merch',scheduledShiftId:id(3)}
const otherScope={eventId:id(4),workplaceId:id(5),station:'tokens',scheduledShiftId:id(6)}
const root=resolve(import.meta.dirname,'..')
let javascript
let recorded=null,booked=2235,fingerprint='a'.repeat(64),mode='stale',writes=[],requests=[],releaseRead=null
const server=createServer(async(req,res)=>{
 if(req.url==='/fixture.js'){res.setHeader('content-type','text/javascript; charset=utf-8');return res.end(javascript)}
 if(req.method!=='POST'){res.setHeader('content-type','text/html; charset=utf-8');return res.end('<!doctype html><meta name="viewport" content="width=device-width"><main></main><script src="/fixture.js"></script>')}
 let data='';for await(const chunk of req)data+=chunk
 const args=JSON.parse(data)
 const isOther=args.scope.station==='tokens'
 assert.deepEqual(args.scope,isOther?otherScope:scope)
 const command=req.url.split('/').pop()
 requests.push(command)
 if(isOther)assert.equal(command,'read','original scope requests must not be replayed as a new shift action')
 res.setHeader('content-type','application/json')
 if(command==='read'){
  if(isOther){res.statusCode=503;return res.end('{}')}
  if(mode==='late'){
   await new Promise(resolve=>{releaseRead=resolve})
   if(res.destroyed)return
  }
  if(mode==='read-fails'){res.statusCode=503;return res.end('{}')}
  return res.end(JSON.stringify(recorded))
 }
 if(command==='preview'){
  if(mode==='limit')return res.end(JSON.stringify({...scope,status:'limit-exceeded',attributedBookedCashCents:booked,attributedReceiptCount:1,fingerprint}))
  return res.end(JSON.stringify({...(mode==='wrong-shift'?otherScope:scope),status:mode==='unknown'?'unattributed-history':'confirmed',
   attributedBookedCashCents:booked,attributedReceiptCount:1,fingerprint}))
 }
 assert.equal(command,'confirm')
 writes.push(args.attempt)
 const {requestId,openingCents,countedCents,confirmed}=args.attempt
 assert.equal(confirmed,true)
 if(mode==='stale'){
  booked=2340;fingerprint='b'.repeat(64);res.statusCode=409;return res.end('{}')
 }
 assert.equal(args.attempt.fingerprint,fingerprint)
 recorded={...scope,status:'confirmed',requestId,openingCents,countedCents,bookedCashCents:booked,
  receiptCount:1,differenceCents:countedCents-openingCents-booked,confirmedAt:'2026-12-10T12:00:00Z'}
 res.statusCode=503
 res.end('{}') // Database stored the confirmation, but its response was lost.
})
const copy={
 nl:['Bonnen en telling controleren','Geteld startgeld','Getelde eindinhoud','Kastelling vastleggen','Kastelling bevestigd en opgeslagen'],
 en:['Check receipts and count','Counted opening cash','Counted closing cash','Save cash count','Cash count confirmed and saved'],
 fr:['Contrôler les reçus et le comptage','Fonds de caisse compté à l’ouverture','Espèces comptées à la clôture','Enregistrer le comptage','Comptage confirmé et enregistré'],
 de:['Belege und Zählung prüfen','Gezähltes Startgeld','Gezählter Kassenendbestand','Kassenzählung speichern','Kassenzählung bestätigt und gespeichert'],
}
let browser
try{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
 const url='http://127.0.0.1:'+server.address().port
 const plan=browserEvidencePlan({root,fixture:'physical-cash-closeout',bundleUrl:url+'/fixture.js',
  tracked:['components/sales/cash-closeout-candidate.tsx','components/sales/own-shift-closeout.tsx','lib/sales/own-shift-closeout.ts','lib/sales/own-cash-count.ts']})
 const bundle=await build({...plan.buildOptions,absWorkingDir:root,stdin:{sourcefile:'fixture.tsx',resolveDir:root,loader:'tsx',contents:`
  import React,{useState} from 'react'
  import {createRoot} from 'react-dom/client'
  import {CashCloseoutCandidate} from './components/sales/cash-closeout-candidate'
  const page=new URL(location.href)
  function Workspace(){
   const [scope,setScope]=useState(${JSON.stringify(scope)})
   return <><button onClick={()=>setScope(${JSON.stringify(otherScope)})}>Fixture Tokens</button>
    <CashCloseoutCandidate label={scope.station==='merch'?'Merch · QA':'Tokens · QA'} scope={scope}
     locale={page.searchParams.get('locale')}/></>
  }
  createRoot(document.querySelector('main')).render(<Workspace/>)
 `},jsx:'automatic',bundle:true,write:false,platform:'browser',define:{'process.env.NODE_ENV':'"production"'},
 plugins:[{name:'synthetic-signed-cash-boundary',setup(builder){
  builder.onResolve({filter:/^@\/lib\/supabase\/crew-client$/},()=>({path:'cash-rpc',namespace:'fixture'}))
  builder.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:`
   export function createClient(){
    const client={rpc(name,args){
     if(this!==client||name!=='upt_own_register_admin_closeout_candidate')throw Error('wrong receipt RPC')
     const command=args.p_command
     const scope={eventId:args.p_event,workplaceId:args.p_workplace,station:args.p_station,scheduledShiftId:args.p_shift}
     const attempt=command==='confirm'?{requestId:args.p_request,fingerprint:args.p_fingerprint,
      openingCents:args.p_opening,countedCents:args.p_counted,confirmed:args.p_confirmed}:undefined
     return {async abortSignal(signal){
      if(!(signal instanceof AbortSignal)||!['read','preview','confirm'].includes(command))throw Error('invalid fixture call')
      const res=await fetch('/fixture/'+command,{method:'POST',signal,body:JSON.stringify({scope,attempt})})
      return res.ok?{data:await res.json(),error:null}:{data:null,error:{code:'fixture-unconfirmed'}}
     }}
    }}
    return client
   }
  `}))
 }}]})
 javascript=bundle.outputFiles.find(file=>!file.path.endsWith('.map')).contents
 const evidence=plan.track(bundle.outputFiles)
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 let passed=0
 for(const [locale,[review,opening,counted,save,saved]] of Object.entries(copy))for(const mobile of [false,true]){
  const context=await browser.newContext({viewport:{width:mobile?390:1280,height:800},hasTouch:mobile,isMobile:mobile,serviceWorkers:'block'})
  try{
   await context.route('**/*',r=>new URL(r.request().url()).origin===url?r.continue():r.abort())
   const page=await context.newPage()
   page.setDefaultTimeout(5000)
   await evidence?.start(page)
   recorded=null;booked=2235;fingerprint='a'.repeat(64);mode='unknown';writes=[];requests=[]
   const route=url+'/?locale='+locale
   await page.goto(route)
   await page.getByRole('heading',{name:closeoutCopy[locale].title,exact:true}).waitFor()
   const tap=target=>mobile?target.tap():target.click()
   const check=page.getByRole('button',{name:review,exact:true}),submit=page.getByRole('button',{name:save,exact:true})
   const open=page.getByLabel(opening,{exact:true}),end=page.getByLabel(counted,{exact:true}),box=page.getByRole('checkbox')
   await tap(check)
   await page.getByRole('alert').waitFor()
   assert.equal(await submit.count(),0)
   mode='read-fails';await tap(check)
   await page.locator('[data-shift-closeout="unavailable"]').waitFor()
   assert.equal(await submit.count(),0)
   mode='wrong-shift';await tap(check)
   await page.locator('[data-shift-closeout="unavailable"]').waitFor()
   assert.equal(await submit.count(),0,'wrong-shift totals cannot be confirmed')
   mode='limit';await tap(check)
   await page.getByRole('alert').filter({hasText:closeoutCopy[locale].limit}).waitFor()
   assert.equal(await submit.count(),0,'a limited total cannot be confirmed')
   mode='stale';await tap(check)
   await open.fill('5,00');await end.fill('27.300')
   assert.equal(await end.getAttribute('aria-invalid'),'true')
   assert.equal(await submit.isEnabled(),false)
   await end.fill('27,30')
   assert.equal(await submit.isEnabled(),false)
   await box.check();await tap(submit)
   await page.locator('[data-shift-closeout="verify"]').waitFor()
   assert.equal(writes.length,1);assert.equal(await submit.count(),0)
   mode='lost'
   await tap(check)
   await submit.waitFor()
   assert.equal(await open.inputValue(),'5,00');assert.equal(await end.inputValue(),'27,30')
   assert.equal(await box.isChecked(),false);assert.equal(await submit.isEnabled(),false)
   await box.check();await tap(submit)
   await page.getByRole('status').filter({hasText:saved}).waitFor()
   assert.deepEqual(writes.map(x=>[x.openingCents,x.countedCents,x.fingerprint]),[[500,2730,'a'.repeat(64)],[500,2730,'b'.repeat(64)]])
   assert.equal(new Set(writes.map(x=>x.requestId)).size,2)
   assert.match(await page.locator('[data-shift-closeout-difference]').innerText(),/[-−][^0-9]*1[.,]10/)
   assert.equal(requests.at(-1),'read');assert.equal(page.url(),route)
   // Chromium hits from a discarded document may not survive a reload.
   // Preserve the exact script evidence on both sides of each reload.
   await evidence?.finish(page)
   await evidence?.start(page)
   await page.reload();await tap(check);await page.getByRole('status').filter({hasText:saved}).waitFor()
   assert.equal(writes.length,2,'reloading and rechecking does not submit again')
   await evidence?.finish(page)
   await evidence?.start(page)
   mode='late';releaseRead=null
   await page.reload();await tap(check)
   await page.locator('[data-shift-closeout="busy"]').waitFor()
   assert.equal(await check.isDisabled(),true)
   for(let i=0;!releaseRead&&i<40;i++)await new Promise(r=>setTimeout(r,25))
   assert.ok(releaseRead,'original shift fetch must be in flight')
   await tap(page.getByRole('button',{name:'Fixture Tokens',exact:true}))
   await page.locator('[data-shift-closeout="idle"]').waitFor()
   releaseRead()
   await tap(check)
   await page.locator('[data-shift-closeout="unavailable"]').waitFor()
   assert.equal(await page.getByText(saved,{exact:true}).count(),0)
   assert.equal(await open.count(),0)
   assert.equal(writes.length,2,'switching scope does not repeat either confirmation')
   await evidence?.finish(page)
   console.log('PASS physical closeout',locale,mobile?'mobile':'desktop');passed++
  }finally{await context.close()}
 }
 evidence?.write()
 console.log('Own shift cash closeout browser: '+passed+'/8')
}finally{releaseRead?.();await browser?.close();server.closeAllConnections();if(server.listening)await new Promise(r=>server.close(r))}
