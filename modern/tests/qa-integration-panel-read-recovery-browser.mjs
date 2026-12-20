import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {chromium} from 'playwright'
import {observedBrowserBundleEvidence} from '../tooling/chromium-source-evidence.mjs'

const database='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,database,'DISPOSABLE_CI_DATABASE_REQUIRED')
const root=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)
const actorId='8bf9ce34-a2c7-4a1f-bfff-76b309e31be4',eventId='77aa86bc-306a-4f69-be21-2fcff741642d'
const previousEventId='79aa86bc-306a-4f69-be21-2fcff741642d'
const actor={id:actorId,email:'admin@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const profile={id:actorId,role:'admin',effective_role:'admin',approved:true,account_blocked:false,is_owner:false,full_name:'Fictieve beheerder',email:actor.email,verified_email:actor.email}
const event={id:eventId,name:'Fictief evenement',status:'draft',venue:'Fictieve zaal',created_by:actorId,start_at:'2035-01-01T10:00:00Z',end_at:'2035-01-01T12:00:00Z'}
const encode=o=>Buffer.from(JSON.stringify(o)).toString('base64url')
const expires_at=Math.floor(Date.now()/1000)+3600
const session={access_token:encode({alg:'HS256'})+'.'+encode({sub:actorId,exp:expires_at,role:'authenticated',aal:'aal1'})+'.fixture',token_type:'bearer',refresh_token:'fixture-refresh',expires_at,expires_in:3600,user:actor}
const server=createServer(async(req,res)=>{
 const {pathname}=new URL(req.url,'http://127.0.0.1')
 const asset=pathname.startsWith('/assets/')||pathname.includes('.')?pathname:'/index.html'
 const types={js:'application/javascript',css:'text/css',html:'text/html',json:'application/json'}
 try{res.setHeader('content-type',types[asset.split('.').at(-1)]||'application/octet-stream');res.end(await readFile(resolve(root,'.'+asset)))}
 catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const origin='http://127.0.0.1:'+server.address().port
const bankingTitle={nl:'Bank en betalingen',fr:'Banque et paiements',en:'Bank & payments',de:'Bank und Zahlungen'}
const copies={
 nl:['Verbindingsstatus kan momenteel niet worden geladen. Probeer later opnieuw.','Opnieuw proberen'],
 fr:['Impossible de charger l’état des connexions. Réessayez plus tard.','Réessayer'],
 en:['Connection status is temporarily unavailable. Please retry later.','Try again'],
 de:['Verbindungsstatus momentan nicht verfügbar. Bitte später erneut versuchen.','Erneut versuchen'],
}
const connected={access:{ok:false},lookup:{available:false,rows:[]},events:null,oauthStorageReady:false,weeztixReady:false,oauthReady:{sumup:false,peppol:false}}
const evidence=process.env.UPT_BROWSER_SOURCE_EVIDENCE_DIR?observedBrowserBundleEvidence({
 root:resolve(import.meta.dirname,'../..'),dist:root,fixture:'integration-panel-read-recovery',origin
}):null
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 const locales=process.env.UPT_INTEGRATION_TEST_LOCALE?[process.env.UPT_INTEGRATION_TEST_LOCALE]:Object.keys(copies)
 for(const locale of locales)await Promise.all([false,true].map(async mobile=>{
  const [unavailable,retry]=copies[locale]
  const ctx=await browser.newContext({locale,viewport:{width:mobile?390:1280,height:844},serviceWorkers:'block',isMobile:mobile,hasTouch:mobile})
  const page=await ctx.newPage()
  let mode='failed',attempts=0,writes=0
  try{
   await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
   await ctx.routeWebSocket('**/*',ws=>ws.close())
   await ctx.route('**/*',async r=>{
    const loc=new URL(r.request().url()),method=r.request().method(),key=loc.pathname.split('/').at(-1)
    if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
    if(loc.origin===origin&&method==='POST'&&loc.pathname==='/api/migration/view-data'){
     const key=r.request().postDataJSON().id
     if(key==='external-services')return r.fulfill({json:{value:[{id:'banking',state:'needs_setup'}]}})
     if(key==='external-services-view'){
      attempts++
      if(mode==='failed')return r.fulfill({status:503,json:{}})
      return r.fulfill({json:{value:mode==='partial'?{access:{ok:true},lookup:null}:connected}})
     }
     return r.fulfill({json:{value:[]}})
    }
    if(loc.origin===origin&&method==='POST')writes++
    if(loc.origin===origin)return r.fulfill({json:{mappings:[],bankStatements:[],transactions:[],settlements:[],report:null}})
    if(loc.origin!==database){writes++;return r.abort()}
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
    if(method==='OPTIONS')return r.fulfill({status:204,headers})
    if(method==='PATCH'||method==='DELETE'||method==='PUT'||method==='POST'&&!loc.pathname.startsWith('/rest/v1/rpc/'))writes++
    let json=key==='upt_current_session_context'?[profile]:loc.pathname==='/auth/v1/user'?actor:
     key==='upt_is_admin'||key==='upt_can_manage_administration'?true:
     key==='upt_chat_unread_total'||key==='upt_notification_badge_count'?0:key==='events'?[event]:[]
    if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
    return r.fulfill({status:200,json,headers})
   })
   for(const path of ['/admin/management/banking','/portals/administration/modules/banking'])for(const failureMode of ['failed','partial']){
    mode=failureMode
    const target=origin+path+'?fixture=finance'
    const before=attempts
    await evidence?.start(page)
    await page.goto(target,{waitUntil:'domcontentloaded'})
    const message=page.getByText(unavailable,{exact:true})
    await message.waitFor({timeout:7500}).catch(async error=>{
     console.error('integration fixture',path,locale,mobile,{attempts,mode,url:page.url(),status:(await page.locator('body').innerText()).slice(0,2000)})
     throw error
    })
    assert.equal(page.url(),target)
    const panel=message.locator('xpath=ancestor::section[1]')
    assert.equal(await panel.locator('[data-integration-workspace]').count(),0)
    await page.getByRole('heading',{name:bankingTitle[locale],exact:true}).waitFor()
    const expectedReads=failureMode==='failed'?2:1
    assert.equal(attempts,before+expectedReads)
    mode='ready'
    const control=panel.getByRole('link',{name:retry,exact:true})
    await (mobile?control.tap():control.click())
    await page.locator('[data-integration-workspace="banking"]').waitFor({timeout:7500})
    assert.equal(page.url(),target)
    assert.equal(await message.count(),0)
    assert.equal(attempts,before+expectedReads+1)
    assert.equal(writes,0)
    await evidence?.finish(page)
    console.log('PASS integration panel recovers without portal or provider change',path,failureMode,locale,mobile?'mobile':'desktop')
   }
  }finally{await ctx.close()}
 }))
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
