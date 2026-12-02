// Built candidate + real standalone Hono login. The real Main origin is
// virtual in Chromium: not a single request goes to Main or hosted Supabase.
import assert from 'node:assert/strict'
import {spawn,execFileSync} from 'node:child_process'
import {mkdirSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {chromium} from 'playwright'
import app from '../src/api/worker.ts'
import {MAIN_ORIGIN,MAIN_QA_DATABASE} from '../src/api/runtime-scope.ts'

const db='http://127.0.0.1:54321',assets='http://127.0.0.1:4179'
const fake='sb_publishable_loopback_rehearsal_only'
const key=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY??'',password=process.env.BOT_TEST_PASSWORD??''
assert.equal(process.env.BOT_SUPABASE_URL,db)
assert.equal(process.env.BOT_DB_URL,'postgresql://postgres:postgres@127.0.0.1:54322/postgres')
assert.equal(process.env.NEXT_PUBLIC_SUPABASE_URL,db)
assert.equal(process.env.VITE_SUPABASE_URL,MAIN_QA_DATABASE)
assert.equal(process.env.VITE_SUPABASE_ANON_KEY,fake)
assert.equal(process.env.VITE_MIGRATION_ALLOW_WRITES,'false')
assert.equal(process.env.VITE_MIGRATION_SCANNING_ENABLED,'false')
assert.ok(key&&key!==process.env.BOT_SERVICE_ROLE_KEY&&password.length>=24)
const env={SUPABASE_URL:MAIN_QA_DATABASE,SUPABASE_ANON_KEY:fake,UPT_MIGRATION_RUNTIME_TARGET:'main-standalone',
 UPT_MIGRATION_NATIVE_AUTH_ENABLED:'true',UPT_MIGRATION_ALLOW_WRITES:'false'}
const cases=[
 ['admin','bot-01-admin-nl','admin'],['responsible','bot-02-responsible-fr','responsible'],
 ['staff','bot-03-staff-en','staff'],['administration','bot-04-staff-de','administration'],
 ['promotion','bot-05-staff-nl','promotion'],['left-hand','bot-06-staff-fr','administration'],
 ['right-hand','bot-07-staff-en','administration'],['maker','bot-16-maker','admin'],
]
const portCookie='sb-'+new URL(MAIN_QA_DATABASE).hostname.split('.')[0]+'-auth-token'
const root=resolve(import.meta.dirname,'../..')
const output=resolve(root,'test-results/phase-two-three-local-native')
const verdict={scope:'local-chromium-built-release-profile-with-disposable-supabase',
 validatedSha:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),
 runId:process.env.GITHUB_RUN_ID||null,runAttempt:process.env.GITHUB_RUN_ATTEMPT||null,
 roles:[],failures:[],externalRequestsSent:0,deployedWorkerVerified:false}
const originalFetch=globalThis.fetch
function toIsolation(request){
 const url=new URL(request.url),headers=new Headers(request.headers)
 // A preflight carries the list of requested headers, not the key itself.
 if(request.method!=='OPTIONS'){
  assert.equal(headers.get('apikey'),fake,'FIXTURE_KEY_REQUIRED')
  headers.set('apikey',key)
  if(headers.get('authorization')==='Bearer '+fake)headers.set('authorization','Bearer '+key)
 }
 headers.delete('host');headers.delete('content-length')
 return originalFetch(new Request(db+url.pathname+url.search,{method:request.method,
  body:request.body,duplex:'half',headers,redirect:'error',signal:AbortSignal.timeout(8000)}))
}
globalThis.fetch=(input,init)=>{
 const request=new Request(input,init)
 if(new URL(request.url).origin!==MAIN_QA_DATABASE)throw Error('WORKER_EXTERNAL_NETWORK_BLOCKED')
 return toIsolation(request)
}
const staticAsset=request=>{
 const url=new URL(request.url)
 return originalFetch(assets+url.pathname+url.search,{signal:AbortSignal.timeout(8000),redirect:'error',
  headers:{Accept:request.headers.get('accept')??'*/*'}})
}
const preview=spawn(process.execPath,[resolve(root,'modern/node_modules/vite/bin/vite.js'),'preview','--host','127.0.0.1','--port','4179','--strictPort'],{cwd:resolve(root,'modern'),stdio:'ignore'})
let browser
try {
 let up=false
 for(let attempt=0;attempt<30&&!up;attempt++){
  up=await staticAsset(new Request(MAIN_ORIGIN+'/login/staff',{headers:{Accept:'text/html'}})).then(r=>r.ok,()=>false)
  if(!up)await new Promise(r=>setTimeout(r,200))
 }
 assert.ok(up,'STANDALONE_ASSETS_MISSING')
 browser=await chromium.launch({headless:true,args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost']})
 for(const [role,id,portal] of cases){
  let context,stage='setup',authBackend=null,readCount=0,dispatchFailures=0
  try{
   context=await browser.newContext({locale:'nl-BE',serviceWorkers:'block'})
   context.setDefaultTimeout(7500)
   await context.routeWebSocket('**/*',socket=>socket.close())
   await context.route('**/*',async route=>{
    const incoming=route.request(),url=new URL(incoming.url())
    if(![MAIN_ORIGIN,MAIN_QA_DATABASE].includes(url.origin)){await route.abort('blockedbyclient').catch(()=>{});return}
    try{
     const req=new Request(incoming.url(),{method:incoming.method(),headers:await incoming.allHeaders(),
      body:incoming.postDataBuffer()??undefined})
     const useWorker=url.pathname.startsWith('/api/')||url.pathname==='/auth/callback'||
      url.pathname.startsWith('/portals/switch/')||url.pathname.startsWith('/portals/administration/modules/artists/')
     const response=url.origin===MAIN_QA_DATABASE?await toIsolation(req):
      useWorker?await app.request(req,{}, {...env,ASSETS:{fetch:staticAsset}}):await staticAsset(req)
     if(url.origin===MAIN_ORIGIN&&url.pathname==='/api/auth/portal-login')authBackend=response.headers.get('x-uptilldawn-auth-runtime')
     if(url.origin===MAIN_ORIGIN&&url.pathname==='/api/migration/view-data'&&response.ok)readCount++
     const headers=Object.fromEntries(response.headers)
     const cookieLines=response.headers.getSetCookie()
     if(cookieLines.length)headers['set-cookie']=cookieLines.join('\n')
     // Both local fetch and Chromium receive an already-decoded entity.
     delete headers['content-encoding'];delete headers['content-length']
     await route.fulfill({status:response.status,headers,body:Buffer.from(await response.arrayBuffer())})
    }catch{dispatchFailures++;await route.abort('failed').catch(()=>{})}
   })
   const page=await context.newPage()
   stage='open-form'
   assert.equal((await page.goto(MAIN_ORIGIN+'/login/'+portal,{waitUntil:'domcontentloaded',timeout:12000}))?.status(),200)
   await page.locator('form[data-login-hydrated="true"]').waitFor()
   await page.locator('input[name="email"]').fill(id+'@bots.uptilldawn.test')
   await page.locator('input[name="password"]').fill(password)
   stage='submit'
   const [login]=await Promise.all([
    page.waitForResponse(r=>r.url()===MAIN_ORIGIN+'/api/auth/portal-login'&&r.request().method()==='POST'),
    page.locator('form button[type="submit"]').click(),
   ])
   assert.equal(login.status(),200)
   assert.equal(authBackend,'native-original-source')
   await page.waitForURL(u=>u.origin===MAIN_ORIGIN&&!/^\/(login|pending-approval|disabled|unauthorized)(\/|$)/.test(u.pathname),{timeout:10000})
   const destination=new URL(page.url()).pathname
   assert.equal(destination==='/maker-mode',role==='maker')
   stage='render-signed-session'
   const jar=await context.cookies(MAIN_ORIGIN)
   assert.ok(jar.some(c=>(c.name===portCookie||c.name.startsWith(portCookie+'.'))&&c.value))
   await page.locator(role==='maker'?'main h1, h1':'[data-app-shell-ready="true"]').first().waitFor({state:'visible',timeout:12000})
   assert.equal(await page.locator('[data-app-error="true"]').count(),0)
   stage='persist-after-reopen'
   await page.reload({waitUntil:'domcontentloaded',timeout:12000})
   await page.locator(role==='maker'?'main h1, h1':'[data-app-shell-ready="true"]').first().waitFor({state:'visible',timeout:12000})
   assert.equal(new URL(page.url()).pathname,destination)
   stage='signed-original-view'
   const result=await page.evaluate(async()=>{
    const r=await fetch('/api/migration/view-data',{method:'POST',headers:{'Content-Type':'application/json'},
     body:JSON.stringify({id:'portal-preference',args:[]})})
    return {status:r.status,saved:r.ok&&Object.hasOwn((await r.json()).value,'lastPortal')}
   })
   assert.deepEqual(result,{status:200,saved:true})
   assert.ok(readCount>0)
   assert.equal(dispatchFailures,0)
   verdict.roles.push({role,destination,nativeAuth:true,signedRead:true,refreshPreserved:true})
   console.log('PASS isolated standalone browser login, refresh and role view '+role)
  }catch(error){
   verdict.failures.push({role,stage,reason:error.name,dispatchFailures})
   console.error('FAIL isolated standalone browser '+role+' '+stage+' '+error.name+' dispatchFailures='+dispatchFailures)
  }finally{await context?.close()}
 }
}finally{
 globalThis.fetch=originalFetch
 await browser?.close()
 preview.kill()
 mkdirSync(output,{recursive:true})
 writeFileSync(resolve(output,'standalone-browser.json'),JSON.stringify(verdict,null,2)+'\n')
 if(verdict.failures.length||verdict.roles.length!==cases.length)process.exitCode=1
}
