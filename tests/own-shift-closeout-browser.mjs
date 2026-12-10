import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {closeoutCopy} from '../lib/sales/own-shift-closeout-copy.ts'
const id=n=>'f0000000-0000-4000-8000-'+String(n).padStart(12,'0')
const scope={eventId:id(1),workplaceId:id(2),station:'merch',scheduledShiftId:id(3)}
const bundle=await build({stdin:{sourcefile:'fixture.tsx',resolveDir:process.cwd(),loader:'tsx',contents:`
 import React from 'react'
 import {createRoot} from 'react-dom/client'
 import {OwnShiftCloseout} from './components/sales/own-shift-closeout'
 async function send(command,scope,signal,attempt){
  const res=await fetch('/fixture/'+command,{method:'POST',signal,body:JSON.stringify({scope,attempt})})
  if(!res.ok)throw Error('fixture not confirmed')
  return res.json()
 }
 const page=new URL(location.href)
 createRoot(document.querySelector('main')).render(<OwnShiftCloseout label="Merch · QA" scope={${JSON.stringify(scope)}}
   locale={page.searchParams.get('locale')} transport={{
    read:(scope,signal)=>send('read',scope,signal),preview:(scope,signal)=>send('preview',scope,signal),
    confirm:(scope,attempt,signal)=>send('confirm',scope,signal,attempt)
   }}/>)
`},jsx:'automatic',bundle:true,write:false,platform:'browser',define:{'process.env.NODE_ENV':'"production"'}})
let recorded=null,booked=2235,fingerprint='a'.repeat(64),mode='stale',writes=[],requests=[]
const server=createServer(async(req,res)=>{
 if(req.url==='/fixture.js'){res.setHeader('content-type','text/javascript');return res.end(bundle.outputFiles[0].contents)}
 if(req.method!=='POST'){res.setHeader('content-type','text/html');return res.end('<!doctype html><meta name="viewport" content="width=device-width"><main></main><script src="/fixture.js"></script>')}
 let data='';for await(const chunk of req)data+=chunk
 const args=JSON.parse(data)
 assert.deepEqual(args.scope,scope)
 const command=req.url.split('/').pop()
 requests.push(command)
 res.setHeader('content-type','application/json')
 if(command==='read'){
  if(mode==='read-fails'){res.statusCode=503;return res.end('{}')}
  return res.end(JSON.stringify(recorded))
 }
 if(command==='preview')return res.end(JSON.stringify({...scope,status:mode==='unknown'?'unattributed-history':'confirmed',
  attributedBookedCashCents:booked,attributedReceiptCount:1,fingerprint}))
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
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 let passed=0
 for(const [locale,[review,opening,counted,save,saved]] of Object.entries(copy))for(const mobile of [false,true]){
  const context=await browser.newContext({viewport:{width:mobile?390:1280,height:800},hasTouch:mobile,isMobile:mobile,serviceWorkers:'block'})
  try{
   await context.route('**/*',r=>new URL(r.request().url()).origin===url?r.continue():r.abort())
   const page=await context.newPage()
   recorded=null;booked=2235;fingerprint='a'.repeat(64);mode='unknown';writes=[];requests=[]
   const route=url+'/?locale='+locale
   await page.goto(route)
   await page.getByRole('heading',{name:closeoutCopy[locale].title,exact:true}).waitFor()
   const check=page.getByRole('button',{name:review,exact:true}),submit=page.getByRole('button',{name:save,exact:true})
   const open=page.getByLabel(opening,{exact:true}),end=page.getByLabel(counted,{exact:true}),box=page.getByRole('checkbox')
   await check.click()
   await page.getByRole('alert').waitFor()
   assert.equal(await submit.count(),0)
   mode='read-fails';await check.click()
   await page.locator('[data-shift-closeout="unavailable"]').waitFor()
   assert.equal(await submit.count(),0)
   mode='stale';await check.click()
   await open.fill('5,00');await end.fill('27.300')
   assert.equal(await end.getAttribute('aria-invalid'),'true')
   assert.equal(await submit.isEnabled(),false)
   await end.fill('27,30')
   assert.equal(await submit.isEnabled(),false)
   await box.check();await submit.click()
   await page.locator('[data-shift-closeout="verify"]').waitFor()
   assert.equal(writes.length,1);assert.equal(await submit.count(),0)
   mode='lost'
   await check.click()
   await submit.waitFor()
   assert.equal(await open.inputValue(),'5,00');assert.equal(await end.inputValue(),'27,30')
   assert.equal(await box.isChecked(),false);assert.equal(await submit.isEnabled(),false)
   await box.check();await submit.click()
   await page.getByRole('status').filter({hasText:saved}).waitFor()
   assert.deepEqual(writes.map(x=>[x.openingCents,x.countedCents,x.fingerprint]),[[500,2730,'a'.repeat(64)],[500,2730,'b'.repeat(64)]])
   assert.equal(new Set(writes.map(x=>x.requestId)).size,2)
   assert.match(await page.locator('[data-shift-closeout-difference]').innerText(),/[-−][^0-9]*1[.,]10/)
   assert.equal(requests.at(-1),'read');assert.equal(page.url(),route)
   await page.reload();await check.click();await page.getByRole('status').filter({hasText:saved}).waitFor()
   assert.equal(writes.length,2,'reloading and rechecking does not submit again')
   console.log('PASS physical closeout',locale,mobile?'mobile':'desktop');passed++
  }finally{await context.close()}
 }
 console.log('Own shift cash closeout browser: '+passed+'/8')
}finally{await browser?.close();await new Promise(r=>server.close(r))}
