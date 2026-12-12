// Real compiled pending-approval route, synthetic identity and read-only loopback responses.
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {chromium} from 'playwright'
import {builtBrowserChunkEvidence} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')
const dist=resolve(process.env.QA_OFFICE_STATIC_ROOT||resolve(root,'modern/dist'))
const db='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,db)
const id='41c1d478-d738-4648-8824-f9ccf21ca701'
const user={id,email:'fixture-only@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const encode=value=>Buffer.from(JSON.stringify(value)).toString('base64url')
const expires_at=Math.floor(Date.now()/1000)+3600
const session={access_token:encode({alg:'HS256'})+'.'+encode({sub:id,exp:expires_at,role:'authenticated',aal:'aal1'})+'.fixture',
 token_type:'bearer',refresh_token:'fixture-refresh',expires_at,expires_in:3600,user}
const labels={
 nl:['De goedkeuringsstatus kon niet worden gecontroleerd.','Controleer opnieuw','Account wacht op goedkeuring'],
 fr:['Le statut d’approbation n’a pas pu être vérifié.','Vérifier à nouveau','Compte en attente d’approbation'],
 en:['The approval status could not be checked.','Check again','Account awaiting approval'],
 de:['Der Freigabestatus konnte nicht geprüft werden.','Erneut prüfen','Konto wartet auf Freigabe'],
}
const mime={html:'text/html',css:'text/css',js:'application/javascript',json:'application/json'}
let origin,browser
const server=createServer(async(req,res)=>{
 const path=new URL(req.url,origin).pathname
 const asset=path.startsWith('/assets/')||path.includes('.')?path:'/index.html'
 try{
  res.setHeader('content-type',mime[asset.split('.').at(-1)]||'application/octet-stream')
  res.end(await readFile(resolve(dist,'.'+asset)))
 }catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
origin='http://127.0.0.1:'+server.address().port
const statusPath='/pending-approval'
try{
 const evidence=process.env.UPT_BROWSER_EVIDENCE_ALL==='1'?builtBrowserChunkEvidence({
  root,dist,fixture:'pending-approval-routed',origin,allSources:true,
 }):null
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [language,[unknown,retry,pending]] of Object.entries(labels))for(const mobile of [false,true]){
  const context=await browser.newContext({locale:language,serviceWorkers:'block',
   viewport:{width:mobile?390:1280,height:840},isMobile:mobile,hasTouch:mobile})
  try{
   await context.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},
    {name:'uptilldawn-language',value:language,url:origin},{name:'uptilldawn-language-source',value:'manual',url:origin}])
   await context.routeWebSocket('**/*',ws=>ws.close())
   let phase='profile-offline',writes=0
   await context.route('**/*',async r=>{
    const loc=new URL(r.request().url()),method=r.request().method(),key=loc.pathname.split('/').at(-1)
    if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
    if(loc.origin!==db)return r.abort('blockedbyclient')
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
    if(method==='OPTIONS')return r.fulfill({status:204,headers})
    if(loc.pathname==='/auth/v1/user'){
     if(phase==='auth-offline')return r.fulfill({status:503,json:{msg:'Fixture service unavailable'},headers})
     return r.fulfill({json:user,headers})
    }
    if(key!=='upt_current_session_context'){
     if(method!=='GET')writes++
     return r.fulfill({json:[],headers})
    }
    if(phase==='profile-offline')return r.fulfill({status:503,json:{code:'PGRST000',message:'Fixture service unavailable'},headers})
    const profile={id,role:'staff',effective_role:'staff',approved:phase==='approved',account_blocked:phase==='blocked',is_owner:false,full_name:'Fictieve medewerker'}
    return r.fulfill({json:phase==='profile-missing'?[]:[profile],headers})
   })
   const page=await context.newPage()
   page.setDefaultTimeout(7500)
   await evidence?.start(page)
   const status=()=>page.locator('[role="alert"]').filter({hasText:unknown})
   const checkUnknown=async()=>{
    await status().waitFor()
    assert.equal(new URL(page.url()).pathname,statusPath)
    assert.equal(await page.getByRole('heading',{name:pending,exact:true}).count(),0)
   }
   await page.goto(origin+statusPath)
   await checkUnknown()
   phase='profile-missing'
   await page.getByRole('link',{name:retry,exact:true}).click()
   await checkUnknown()
   phase='auth-offline'
   await page.getByRole('link',{name:retry,exact:true}).click()
   await checkUnknown()
   phase='pending'
   await page.getByRole('link',{name:retry,exact:true}).click()
   await page.getByRole('heading',{name:pending,exact:true}).waitFor()
   assert.equal(await status().count(),0)
   phase='blocked'
   await page.goto(origin+statusPath)
   await page.waitForURL(origin+'/disabled')
   phase='approved'
   await page.goto(origin+statusPath)
   await page.waitForURL(origin+'/')
   assert.equal(writes,0)
   await evidence?.finish(page)
   console.log('PASS pending approval: unknown, same-page retry, pending, blocked and approved',language,mobile?'mobile':'desktop')
  }finally{await context.close()}
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
