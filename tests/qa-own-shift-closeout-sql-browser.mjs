// Disposable-only bridge: exact loopback, ephemeral signed identities, real
// fixture SQL callbacks. This is not a production route or app auth adapter.
import assert from 'node:assert/strict'
import {createHmac,randomBytes,timingSafeEqual} from 'node:crypto'
import {createServer} from 'node:http'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {closeoutCopy} from '../lib/sales/own-shift-closeout-copy.ts'

export async function proveOwnShiftCloseoutInBrowser({scope,manager,staff,runSql,inspect}){
 const {outputFiles}=await build({stdin:{sourcefile:'fixture.tsx',resolveDir:process.cwd(),loader:'tsx',contents:`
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
 const key=randomBytes(32),allowed=new Set([manager,staff]),seen=[]
 const digest=actor=>createHmac('sha256',key).update(actor).digest()
 const sign=actor=>actor+'.'+digest(actor).toString('hex')
 const commands=new Set(['read','preview','confirm'])
 let origin='',pending=Promise.resolve()
 const server=createServer((req,res)=>{
  async function handle(){
   res.setHeader('Cache-Control','no-store')
   if(req.headers.host!==new URL(origin).host){res.statusCode=404;return res.end()}
   if(req.method==='GET'&&req.url==='/fixture.js'){
    res.setHeader('content-type','text/javascript')
    return res.end(outputFiles[0].contents)
   }
   if(req.method==='GET'&&new URL(req.url,origin).pathname==='/'){
    res.setHeader('content-type','text/html')
    return res.end('<!doctype html><meta name="viewport" content="width=device-width"><main></main><script src="/fixture.js"></script>')
   }
   if(req.method!=='POST'||req.headers.origin!==origin||!req.url.startsWith('/fixture/')){
    res.statusCode=404;return res.end()
   }
   const cookie=req.headers.cookie?.split('; ').find(x=>x.startsWith('fixture-session='))?.slice(16)??''
   const parts=cookie.split('.')
   const [actor,mac]=parts
   if(parts.length!==2||!allowed.has(actor)||!/^[a-f0-9]{64}$/.test(mac)||!timingSafeEqual(Buffer.from(mac,'hex'),digest(actor))){
    res.statusCode=401;return res.end()
   }
   const name=req.url.slice(9)
   if(!commands.has(name)){res.statusCode=404;return res.end()}
   let raw=''
   for await(const chunk of req){raw+=chunk;if(raw.length>4096){res.statusCode=413;return res.end()}}
   let args
   try{args=JSON.parse(raw)}catch{res.statusCode=400;return res.end()}
   if(JSON.stringify(args?.scope)!==JSON.stringify(scope)){res.statusCode=400;return res.end()}
   let result
   try{result=await runSql(actor,name,args.attempt)}catch(error){
    if(error.code==='42501'){res.statusCode=403;return res.end()}
    throw error
   }
   seen.push({actor,name,requestId:args.attempt?.requestId??null})
   res.setHeader('content-type','application/json')
   if(name==='confirm'){res.statusCode=503;return res.end('{}')} // Commit succeeded; discard its response.
   res.end(JSON.stringify(result))
  }
  // Serialize each set_config + query on the disposable single connection.
  pending=pending.then(handle).catch(error=>{console.error(error);res.statusCode=500;res.end()})
 })
 let browser
 try{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  origin='http://127.0.0.1:'+server.address().port
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
  const admin=await browser.newContext({viewport:{width:1280,height:800},serviceWorkers:'block'})
  const personnel=await browser.newContext({viewport:{width:390,height:800},isMobile:true,hasTouch:true,serviceWorkers:'block'})
  for(const [context,actor] of [[admin,manager],[personnel,staff]]){
   await context.addCookies([{name:'fixture-session',value:sign(actor),url:origin,httpOnly:true,sameSite:'Strict'}])
   await context.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort())
  }
  const headers={origin}
  assert.equal((await admin.request.post(origin+'/fixture/read',{headers,data:{scope:{...scope,scheduledShiftId:scope.eventId}}})).status(),400)
  for(const name of ['read','preview','confirm']){
   const response=await personnel.request.post(origin+'/fixture/'+name,{headers,data:{scope,attempt:{requestId:scope.eventId,fingerprint:'a'.repeat(64),openingCents:500,countedCents:1740,confirmed:true}}})
   assert.equal(response.status(),403)
  }
  assert.equal(await inspect(),0)
  const page=await admin.newPage(),word=closeoutCopy.nl
  await page.goto(origin+'/?locale=nl')
  const verify=page.getByRole('button',{name:word.verify,exact:true})
  const save=page.getByRole('button',{name:word.save,exact:true})
  await verify.click()
  await page.getByLabel(word.opening,{exact:true}).fill('5,00')
  await page.getByLabel(word.end,{exact:true}).fill('17,40')
  await page.getByRole('checkbox').check()
  await save.click()
  await page.getByRole('status').filter({hasText:word.stored}).waitFor()
  assert.match(await page.locator('[data-shift-closeout-difference]').innerText(),/0[.,]00/)
  assert.equal(await inspect(),1)
  await page.reload()
  await verify.click()
  await page.getByRole('status').filter({hasText:word.stored}).waitFor()
  assert.equal(await save.count(),0)
  assert.equal(await inspect(),1)
  assert.equal(seen.filter(x=>x.name==='confirm').length,1)
  const mobile=await browser.newContext({viewport:{width:390,height:800},isMobile:true,hasTouch:true,serviceWorkers:'block'})
  await mobile.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort())
  await mobile.addCookies([{name:'fixture-session',value:sign(manager),url:origin,httpOnly:true,sameSite:'Strict'}])
  const reopened=await mobile.newPage()
  await reopened.goto(origin+'/?locale=fr')
  await reopened.getByRole('button',{name:closeoutCopy.fr.verify,exact:true}).tap()
  await reopened.getByRole('status').filter({hasText:closeoutCopy.fr.stored}).waitFor()
  assert.equal(await inspect(),1)
  assert.equal(seen.filter(x=>x.name==='confirm').length,1)
  assert.ok(seen.every(x=>x.actor===manager))
  console.log('SIGNED_CASH_CLOSEOUT_BROWSER '+JSON.stringify({adminDesktop:true,adminMobileReadback:true,
   personnelDenied:3,wrongShiftDenied:true,persistedCount:1,lostResponseRecovered:true,duplicateBooking:false,externalRequestsSent:0}))
 }finally{
  await browser?.close()
  await pending
  await new Promise(resolve=>server.close(resolve))
 }
}
