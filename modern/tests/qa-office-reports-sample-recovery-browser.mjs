import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright'
import {administrationWorkspaceIntro} from '../../lib/administration/workspace-copy.ts'
import {observedBrowserBundleEvidence} from '../tooling/chromium-source-evidence.mjs'

const dbOrigin='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,dbOrigin,'DISPOSABLE_CI_DATABASE_REQUIRED')
const dist=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)
const actorId='8bf9ce34-a2c7-4a1f-bfff-76b309e31be4',event='77aa86bc-306a-4f69-be21-2fcff741642d'
const actor={id:actorId,email:'fixture@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const encode=x=>Buffer.from(JSON.stringify(x)).toString('base64url'),ex=Math.floor(Date.now()/1000)+3600
const session={access_token:encode({alg:'HS256'})+'.'+encode({sub:actorId,exp:ex,role:'authenticated',aal:'aal1'})+'.fixture',
 token_type:'bearer',refresh_token:'fixture-refresh',expires_at:ex,expires_in:3600,user:actor}
let site, evidence, writes=0
const server=createServer(async(req,res)=>{
 try{
  const path=new URL(req.url,site).pathname
  if(path==='/api/migration/actions'&&req.method==='POST'){writes++;res.statusCode=405;res.end();return}
  if(path==='/api/migration/view-data'&&req.method==='POST'){res.setHeader('content-type','application/json');res.end(JSON.stringify({value:[]}));return}
  if(path.startsWith('/api/')){res.statusCode=404;res.end();return}
  const asset=path.startsWith('/assets/')||path.includes('.')?path:'/index.html'
  const types={js:'application/javascript; charset=utf-8',html:'text/html; charset=utf-8',css:'text/css; charset=utf-8',json:'application/json'}
  res.setHeader('content-type',types[asset.split('.').at(-1)]||'application/octet-stream')
  res.end(await readFile(join(dist,asset)))
 }catch(error){res.statusCode=500;res.end(String(error))}
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
site='http://127.0.0.1:'+server.address().port
if(process.env.UPT_BROWSER_SOURCE_EVIDENCE_DIR)evidence=observedBrowserBundleEvidence({root:resolve(import.meta.dirname,'../..'),dist,origin:site,fixture:'office-report-route-scope',referenceDist:process.env.UPT_REFERENCE_BROWSER_ASSETS,outputDirectory:process.env.UPT_BROWSER_SOURCE_EVIDENCE_DIR})
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 const retryLabels={nl:'Opnieuw proberen',en:'Try again',fr:'Réessayer',de:'Erneut versuchen'}
 const before=process.env.UPT_REPORT_SAMPLE_BEFORE==='1'
 const paths=['/admin/management/reports','/portals/administration/modules/reports']
 for(const [locale,retry] of (before?Object.entries(retryLabels).slice(0,1):Object.entries(retryLabels)))
 for(const mobile of (before?[false]:[false,true]))for(const path of (before?paths.slice(0,1):paths)){
  const ctx=await browser.newContext({locale,viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'})
  try{
   writes=0
   let reads=0, mode=before?'duplicate':'error'
   const profile={id:actorId,role:'admin',effective_role:'admin',approved:true,real_is_admin:true,account_blocked:false,is_owner:false,full_name:'Fictieve beheerder',email:actor.email,verified_email:actor.email}
   await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:site},{name:'uptilldawn-language',value:locale,url:site},{name:'uptilldawn-language-source',value:'account',url:site}])
   await ctx.routeWebSocket('**/*',ws=>ws.close())
   await ctx.route('**/*',async r=>{
    const loc=new URL(r.request().url()), method=r.request().method(),key=loc.pathname.split('/').at(-1)
    if(loc.origin===site)return r.continue()
    if(loc.origin!==dbOrigin)return r.fulfill({status:404,json:{}})
    const headers={'access-control-allow-origin':site,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
    if(method==='OPTIONS')return r.fulfill({status:204,headers})
    if(key==='timesheets'&&loc.searchParams.get('select')==='id,status'){
     reads++
     if(!before)assert.equal(loc.searchParams.get('order'),'id.asc','the sample must be consistent across requests')
     assert.equal(loc.searchParams.get('limit'),'100')
     const fixture={id:event,status:'approved'}
     return r.fulfill({headers,json:mode==='error'?{partial:true}:mode==='empty'?[]:mode==='duplicate'?
      [fixture,{id:event.toUpperCase(),status:'locked'}]:mode==='unknown-status'?[{...fixture,status:'pending-database-response'}]:[fixture]})
    }
    assert.ok(method==='GET'||method==='HEAD'||loc.pathname.includes('/rpc/'),'no hosted write')
    let value=key==='upt_current_session_context'||key==='upt_current_profile'?[profile]:loc.pathname==='/auth/v1/user'?actor:
     ['upt_is_admin','upt_is_approved','upt_can_manage_administration'].includes(key)?true:
     key==='upt_current_effective_role'?'admin':key==='upt_my_portal_assignments'?[{portal:'administration',role:'admin',approved:true,revoked_at:null}]:
     key==='events'?[{id:event,name:'Fixture event',status:'published',start_at:'2034-01-01T10:00:00Z',end_at:'2034-01-01T12:00:00Z'}]:
     key==='upt_chat_unread_total'||key==='upt_notification_badge_count'?0:[]
    if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(value))value=value[0]??null
    return r.fulfill({json:value,headers})
   })
   const page=await ctx.newPage();page.setDefaultTimeout(16000)
   await evidence?.start(page)
   const target=site+path
   await page.goto(target,{waitUntil:'domcontentloaded'})
   await page.getByText(administrationWorkspaceIntro.reports[locale],{exact:true}).waitFor()
   assert.ok(reads>0)
   assert.equal(page.url(),target)
   const suffix={nl:'werkstaten in deze steekproef (maximaal 100)',fr:'feuilles dans cet échantillon (100 maximum)',en:'timesheets in this sample (up to 100)',de:'Arbeitszeitnachweise in dieser Stichprobe (maximal 100)'}[locale]
   const count=number=>page.getByText(number+' '+suffix,{exact:true})
   if(before){
    await count(2).waitFor()
    assert.equal(await page.getByRole('link',{name:retry,exact:true}).count(),0)
    console.log('REPRO report counted the same timesheet twice when the read was inconsistent')
    continue
   }
   assert.equal(await count(0).count(),0)
    const link=page.getByRole('link',{name:retry,exact:true})
    await link.waitFor()
    mode='ok'
    await evidence?.finish(page)
    await evidence?.start(page)
    if(mobile)await link.tap();else await link.click()
    await count(1).waitFor()
    assert.equal(page.url(),target)
    assert.equal(writes,0)
    await evidence?.finish(page)
    for(const inconsistent of ['duplicate','unknown-status']){
     mode=inconsistent
     await evidence?.start(page)
     await page.goto(target,{waitUntil:'domcontentloaded'})
     await link.waitFor()
     for(const number of [0,1,2])assert.equal(await count(number).count(),0)
     await evidence?.finish(page)
     await evidence?.start(page)
     mode='ok'
     if(mobile)await link.tap();else await link.click()
     await count(1).waitFor()
     assert.equal(page.url(),target)
     assert.equal(writes,0)
     await evidence?.finish(page)
    }
    await evidence?.start(page)
    mode='empty'
    await page.goto(target,{waitUntil:'domcontentloaded'})
    await count(0).waitFor()
    assert.equal(page.url(),target)
    assert.equal(writes,0)
    await evidence?.finish(page)
    console.log('PASS report distinguishes unavailable, populated and confirmed empty',path,locale,mobile?'mobile':'desktop')
  }finally{await ctx.close()}
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
