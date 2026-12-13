// Test the compiled Main shell: reject one normal app file on loopback.
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {chromium} from 'playwright'

const dist=process.env.QA_OFFICE_STATIC_ROOT||fileURLToPath(new URL('../dist',import.meta.url))
const manifest=JSON.parse(await readFile(resolve(dist,'.vite/manifest.json'),'utf8'))
const chooser='[data-portal-chooser]'
const email='input[type="email"]'
const stops={
 auth:['/login','src/screens/original-auth.tsx',chooser],
 app:['/events','src/screens/original-application.tsx',chooser,'/login'],
 signup:['/signup','../app/(auth)/signup/page.tsx',email],
 forgot:['/forgot-password','../components/auth/forgot-password-form.tsx',email],
 reset:['/auth/reset-password','../app/auth/reset-password/page.tsx','input[name="password"]'],
 verify:['/verify-email','../app/(auth)/verify-email/verify-email-client.tsx',email],
 approval:['/pending-approval','../app/(auth)/pending-approval/page.tsx',chooser,'/login'],
}
const languages={
 nl:['De app opent niet.','Opnieuw proberen'],
 fr:['L’application ne s’ouvre pas.','Réessayer'],
 en:['The app won’t open.','Try again'],
 de:['Die App startet nicht.','Erneut versuchen'],
}
const server=createServer(async(req,res)=>{
 const {pathname}=new URL(req.url,'http://127.0.0.1')
 const file=pathname.startsWith('/assets/')?'.'+pathname:'index.html'
 const mime={js:'application/javascript',css:'text/css',html:'text/html'}
 try{
  res.setHeader('content-type',mime[file.split('.').at(-1)]||'application/octet-stream')
  res.setHeader('cache-control','no-store')
  res.end(await readFile(resolve(dist,file)))
 }catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const origin='http://127.0.0.1:'+server.address().port
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [language,[heading,retry]] of Object.entries(languages))for(const mobile of [false,true])for(const [kind,[route,key,visible,redirect]] of Object.entries(stops)){
  const context=await browser.newContext({locale:language,serviceWorkers:'block',viewport:{width:mobile?390:1280,height:840},isMobile:mobile,hasTouch:mobile})
  try{
   const failedPath='/'+manifest[key].file
   const location=origin+route+'?fixture=startup#keep'
   let reads=0
   let requestsAtRetry=0
   await context.routeWebSocket('**/*',socket=>socket.close())
   await context.route('**/*',r=>{
    const loc=new URL(r.request().url())
    if(loc.origin!==origin)return r.abort('blockedbyclient')
    if(loc.pathname===failedPath&&++reads===1)return r.abort('failed')
    return r.continue()
   })
   const page=await context.newPage()
   page.setDefaultTimeout(7500)
   page.on('request',req=>{
    if(req.isNavigationRequest()&&reads===1)requestsAtRetry++
   })
   await page.goto(location)
   const recovery=page.locator('[data-startup-recovery]')
   await recovery.getByRole('heading',{name:heading,exact:true}).waitFor()
   assert.equal(await recovery.getAttribute('lang'),language)
   assert.equal(page.url(),location)
   assert.equal(reads,1)
   assert.equal(requestsAtRetry,0,'must not automatically reload')
   await Promise.all([
    page.waitForRequest(req=>req.isNavigationRequest()&&req.url()===location.split('#')[0]),
    recovery.getByRole('button',{name:retry,exact:true}).click(),
   ])
   // Auth recovery must not change the route's normal session checks.
   await page.locator(visible).first().waitFor()
   if(redirect)assert.equal(new URL(page.url()).pathname,redirect)
   else assert.equal(page.url(),location)
   assert.equal(reads,2)
   assert.equal(requestsAtRetry,1)
   await recovery.waitFor({state:'hidden'})
   console.log('PASS startup retry',kind,language,mobile?'mobile':'desktop')
  }finally{await context.close()}
 }
}finally{await browser?.close();await new Promise(r=>server.close(r))}
