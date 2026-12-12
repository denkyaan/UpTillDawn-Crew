// Exact built Main routes, synthetic signed profile, and loopback transport only.
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
import {chromium} from 'playwright'
import {builtBrowserChunkEvidence} from '../tooling/chromium-source-evidence.mjs'
let origin='http://127.0.0.1'
const database=process.env.UPT_UI_FIXTURE_DB_ORIGIN||'http://127.0.0.1:55351'
assert.ok(['http://127.0.0.1:55351','http://127.0.0.1:54321'].includes(database),'ISOLATED_UI_FIXTURE_DATABASE_ONLY')
if(database.endsWith(':54321'))assert.equal(process.env.BOT_SUPABASE_URL,database,'DISPOSABLE_CI_DATABASE_REQUIRED')
const dist=process.env.QA_OFFICE_STATIC_ROOT||fileURLToPath(new URL('../dist',import.meta.url))
const server=createServer(async(req,res)=>{
 const {pathname}=new URL(req.url,origin)
 const file=pathname.startsWith('/assets/')||pathname.includes('.')?pathname:'/index.html'
 const mime={js:'application/javascript',css:'text/css',html:'text/html',json:'application/json'}
 try{
  res.setHeader('content-type',mime[file.split('.').at(-1)]||'application/octet-stream')
  res.end(await readFile(dist+file))
 }catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
origin='http://127.0.0.1:'+server.address().port
const id='41c1d478-d738-4648-8824-f9ccf21ca701'
const signedUser={id,email:'fixture@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const encode=value=>Buffer.from(JSON.stringify(value)).toString('base64url')
const expires_at=Math.floor(Date.now()/1000)+3600
const session={access_token:encode({alg:'HS256'})+'.'+encode({sub:id,exp:expires_at,role:'authenticated',aal:'aal1'})+'.fixture',token_type:'bearer',refresh_token:'fixture-refresh',expires_at,expires_in:3600,user:signedUser}
const labels={
 nl:['Opnieuw proberen','Deze pagina is niet gevonden.','Terug naar het overzicht'],
 fr:['Réessayer','Cette page est introuvable.','Revenir à l’accueil'],
 en:['Try again','This page could not be found.','Back to the overview'],
 de:['Erneut versuchen','Diese Seite wurde nicht gefunden.','Zurück zur Übersicht'],
}
const evidence=process.env.UPT_BROWSER_EVIDENCE_ALL==='1'?builtBrowserChunkEvidence({
 root:resolve(import.meta.dirname,'../..'),dist,origin,fixture:'main-route-recovery',allSources:true,
}):null
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 const manifestRoot=evidence?process.env.UPT_REFERENCE_BROWSER_ASSETS:dist
 const manifest=JSON.parse(await readFile(resolve(manifestRoot,'./.vite/manifest.json'),'utf8'))
 const target=origin+'/'+manifest['main-source/app/(app)/events/page.tsx'].file
 for(const [language,[retryText,missingText,backText]] of Object.entries(labels))for(const mobile of [false,true]){
  const context=await browser.newContext({locale:language,serviceWorkers:'block',viewport:{width:mobile?390:1280,height:840},isMobile:mobile,hasTouch:mobile})
  try{
   await context.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},
    {name:'uptilldawn-language',value:language,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
   await context.routeWebSocket('**/*',socket=>socket.close())
   const profile={id,role:'staff',effective_role:'staff',full_name:'Fictieve medewerker',approved:true,account_blocked:false,is_owner:false}
   let payloadReads=0,errorPosts=0
   await context.route('**/*',async r=>{
    const loc=new URL(r.request().url()),method=r.request().method()
    if(loc.origin===origin){
     if(loc.pathname==='/api/error-reports'&&method==='POST')errorPosts++
     return loc.pathname.startsWith('/api')?r.fulfill({status:404,json:{}}):r.continue()
    }
    if(loc.origin!==database)return r.abort('blockedbyclient')
    const key=loc.pathname.split('/').at(-1)
    let json=key==='upt_current_session_context'?[profile]:loc.pathname==='/auth/v1/user'?signedUser:
     key==='upt_chat_unread_total'||key==='upt_notification_badge_count'?0:[]
    if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
    return r.fulfill({status:200,json,headers:{'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS','content-range':'0-0/0'}})
   })
   const page=await context.newPage()
   await evidence?.start(page)
   page.setDefaultTimeout(7500)
   await page.route(target,async r=>{
    payloadReads++
    if(payloadReads===1)return r.abort('failed')
    return r.continue()
   })
   const routeFailure=page.locator('[data-app-error]')
   const match=where=>url=>url.pathname===where
   await page.goto(origin+'/events?fixture=retry#keep')
   await routeFailure.getByRole('button',{name:retryText,exact:true}).waitFor()
   assert.equal(payloadReads,1)
   await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded'}),routeFailure.getByRole('button',{name:retryText,exact:true}).click()])
   await page.locator('[data-app-shell-ready]').waitFor()
   assert.equal(page.url(),origin+'/events?fixture=retry#keep')
   await routeFailure.waitFor({state:'hidden'})
   assert.equal(payloadReads,2)
   assert.equal(errorPosts,0)
   const scope=mobile?'/portals/promotion':'/portals/administration'
   await page.goto(origin+scope+'/fictional-missing-route-for-test')
   const missing=page.locator('.upt-original-not-found')
   await missing.getByRole('heading',{name:missingText,exact:true}).waitFor()
   assert.equal(await page.title(),'404: '+missingText)
   assert.equal(await missing.getByRole('link',{name:backText,exact:true}).getAttribute('href'),scope)
   await page.goto(origin+'/events/fictional-missing-route-for-test')
   await missing.getByRole('heading',{name:missingText,exact:true}).waitFor()
   await missing.getByRole('link',{name:backText,exact:true}).click()
   await page.waitForURL(match('/events'))
   await missing.waitFor({state:'hidden'})
   assert.equal(errorPosts,0)
   await evidence?.finish(page)
   console.log('PASS routed retry and same-portal 404 recovery',language,mobile?'mobile':'desktop')
  }finally{await context.close()}
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
