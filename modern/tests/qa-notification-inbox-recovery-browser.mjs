import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright'
import {builtBrowserChunkEvidence} from '../tooling/chromium-source-evidence.mjs'

const verifyStall=process.env.UPT_INBOX_STALLED_READS_ONLY==='1'
const reproduceStall=verifyStall&&process.env.UPT_INBOX_STALLED_READS_BEFORE==='1'
const port=55441, origin='http://127.0.0.1:'+port, database='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,database,'DISPOSABLE_CI_DATABASE_REQUIRED')
const root=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)
const evidence=process.env.UPT_LOCAL_ROUTE_SOURCE_MAP==='1'?builtBrowserChunkEvidence({
 root:resolve(import.meta.dirname,'../..'),dist:root,origin,fixture:'notification-inbox-routed',
 tracked:['app/(app)/notifications/page.tsx'],
}):null
const actorId='8bf9ce34-a2c7-4a1f-bfff-76b309e31be4'
const actor={id:actorId,email:'office@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const profile={id:actorId,role:'staff',effective_role:'staff',approved:true,account_blocked:false,is_owner:false,full_name:'Fictieve medewerker',email:actor.email,verified_email:actor.email}
const encode=o=>Buffer.from(JSON.stringify(o)).toString('base64url')
const expires_at=Math.floor(Date.now()/1000)+3600
const session={access_token:encode({alg:'HS256'})+'.'+encode({sub:actorId,exp:expires_at,role:'authenticated',aal:'aal1'})+'.fixture',token_type:'bearer',refresh_token:'fixture-refresh',expires_at,expires_in:3600,user:actor}
const server=createServer(async(req,res)=>{
 const {pathname}=new URL(req.url,origin)
 const asset=pathname.startsWith('/assets/')||pathname.includes('.')?pathname:'/index.html'
 const types={js:'application/javascript; charset=utf-8',css:'text/css; charset=utf-8',html:'text/html; charset=utf-8',json:'application/json'}
 try{res.setHeader('content-type',types[asset.split('.').at(-1)]||'application/octet-stream');res.end(await readFile(join(root,asset)))}
 catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(port,'127.0.0.1',r))
const copies={
 nl:['Opnieuw proberen','Geen ongelezen meldingen.','Alle meldingen verwijderen'],
 fr:['Réessayer','Aucune notification non lue.','Supprimer toutes les notifications'],
 en:['Try again','No unread notifications.','Remove all notifications'],
 de:['Erneut versuchen','Keine ungelesenen Mitteilungen.','Alle Mitteilungen entfernen'],
}
const cancelCopy={nl:'Annuleren',fr:'Annuler',en:'Cancel',de:'Abbrechen'}
const summaryErrorCopy={
 nl:'De status van je volledige inbox kon niet worden gecontroleerd.',
 fr:'Impossible de vérifier l’état complet de votre boîte de réception.',
 en:'Could not check the status of your entire inbox.',
 de:'Der Status deines gesamten Posteingangs konnte nicht geprüft werden.',
}
const before=process.env.UPT_INBOX_RECOVERY_BEFORE==='1', dbFailure={code:'PGRST000',message:'PRIVATE diagnostic'}
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [locale,[retryLabel,emptyLabel,removeLabel]] of Object.entries(copies))for(const mobile of [false,true]){
  if(before&&(locale!=='nl'||mobile))continue
  const ctx=await browser.newContext({locale,serviceWorkers:'block',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
  try{
   await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
   await ctx.routeWebSocket('**/*',ws=>ws.close())
   let stage='list-error',listReads=0,samples=0,writes=0
   const pending=[]
   const stall=r=>new Promise(resolve=>pending.push(async()=>{await r.abort().catch(()=>{});resolve()}))
   const row={id:'8bf9ce34-a2c7-4a1f-bfff-76b309e31be5',title:'Fixture inbox row',body:null,kind:'task',link:null,read_at:null,created_at:'2026-03-08T10:00:00Z'}
   await ctx.route('**/*',async r=>{
    const loc=new URL(r.request().url()), method=r.request().method(), key=loc.pathname.split('/').at(-1)
    if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
    if(loc.origin===database&&method==='OPTIONS')return r.fulfill({status:204,headers:{'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}})
    if(!['GET','HEAD'].includes(method)&&(loc.origin===origin||!loc.pathname.includes('/rpc/')||key==='upt_mark_notification_read'||key==='upt_manage_own_notification_inbox'))writes++
    if(loc.origin!==database)return r.fulfill({status:404,json:{}})
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-expose-headers':'Retry-After','retry-after':'0'}
    if(key==='upt_notification_badge_count'&&stage==='badge-stall')return stall(r)
    if(key==='crew_notifications'){
     const selection=loc.searchParams.get('select')
     assert.equal(loc.searchParams.get('user_id'),'eq.'+actorId)
     // The shared layout may separately fetch user-scoped badge data.
     if(selection!=='read_at'&&selection!=='id,title,body,kind,link,read_at,created_at'){
      assert.ok(method==='GET'||method==='HEAD',method)
      return r.fulfill({status:200,json:[],headers:{...headers,'content-range':'*/0','access-control-expose-headers':'Content-Range, Retry-After'}})
     }
     assert.equal(method,'GET')
     assert.equal(loc.searchParams.get('kind'),'neq.error_report')
     const sample=selection==='read_at'
     if(sample){
      samples++
      assert.equal(loc.searchParams.get('limit'),'1')
      if(stage==='sample-stall')return stall(r)
      if(stage==='sample-error')return r.fulfill({status:503,json:dbFailure,headers})
      const row={read_at:'2026-03-08T10:00:00Z'}
      return r.fulfill({status:200,json:(r.request().headers().accept||'').includes('application/vnd.pgrst.object')?row:[row],headers})
     }
     listReads++
     assert.equal(loc.searchParams.get('limit'),'51')
     assert.equal(loc.searchParams.get('read_at'),'is.null')
     if(stage==='list-error')return r.fulfill({status:503,json:dbFailure,headers})
     return r.fulfill({status:200,json:stage==='badge-stall'?[row]:[],headers})
    }
    const json=key==='upt_current_session_context'?[profile]:loc.pathname==='/auth/v1/user'?actor:
     key==='upt_is_admin'?false:key==='upt_my_portal_assignments'?[{portal:'promotion',role:'promoter',approved:true,revoked_at:null},{portal:'events',role:'event_staff',approved:true,revoked_at:null}]:
     key==='upt_chat_unread_total'||key==='upt_notification_badge_count'?0:[]
    return r.fulfill({status:200,json,headers})
   })
   const page=await ctx.newPage();page.setDefaultTimeout(7500)
   const inbox=page.locator('main').last()
   const retry=inbox.getByRole('link',{name:retryLabel,exact:true})
   const remove=inbox.getByRole('button',{name:removeLabel,exact:true})
   for(const path of ['/notifications','/portals/promotion/notifications']){
    const url=origin+path+'?view=unread'
    if(verifyStall){
     for(const kind of ['badge-stall','sample-stall']){
      stage=kind
      await evidence?.start(page)
      await page.goto(url,{waitUntil:'domcontentloaded'})
      for(let attempt=0;!pending.length&&attempt<120;attempt++)await new Promise(r=>setTimeout(r,25))
      assert.ok(pending.length)
      if(reproduceStall){
       await assert.rejects(retry.waitFor({timeout:4200}),{name:'TimeoutError'})
       assert.equal(await inbox.getByRole('heading',{name:row.title,exact:true}).count(),0)
       assert.equal(await inbox.getByText(emptyLabel,{exact:true}).count(),0)
      }else{
       await inbox.getByRole('alert').getByText(summaryErrorCopy[locale],{exact:true}).waitFor({timeout:5000})
       if(kind==='badge-stall'){
        await inbox.getByRole('heading',{name:row.title,exact:true}).waitFor()
        await remove.waitFor()
       }else{
        await inbox.getByText(emptyLabel,{exact:true}).waitFor()
        assert.equal(await remove.count(),0)
       }
       stage='ok'
       await (mobile?retry.tap():retry.click())
       await remove.waitFor()
       assert.equal(await retry.count(),0)
       assert.equal(page.url(),url)
      }
      await evidence?.finish(page)
      await Promise.all(pending.splice(0).map(stop=>stop()))
      assert.equal(writes,0)
      console.log(reproduceStall?'REPRO secondary inbox read blocks page':'PASS inbox recovers without treating an unknown count as zero',kind,path,locale,mobile?'mobile':'desktop')
     }
     continue
    }
    stage='list-error'
    await evidence?.start(page)
    await page.goto(url,{waitUntil:'domcontentloaded'})
    await inbox.getByRole('alert').waitFor()
    if(before){
     assert.equal(await retry.count(),0)
     stage='sample-error'
     await page.reload({waitUntil:'domcontentloaded'})
     await inbox.getByText(emptyLabel,{exact:true}).waitFor()
     assert.equal(await retry.count(),0)
     assert.equal(await remove.count(),0)
     console.log('REPRO: missing reload for inbox read and missing sample hides bulk removal',path)
     continue
    }
    await retry.waitFor()
    assert.equal(await remove.count(),0)
    assert.equal(await inbox.getByText(emptyLabel,{exact:true}).count(),0)
    stage='sample-error'
    await evidence?.finish(page)
    await evidence?.start(page)
    await (mobile?retry.tap():retry.click())
    await retry.waitFor()
    assert.equal(await remove.count(),0)
    await inbox.getByRole('alert').getByText(summaryErrorCopy[locale],{exact:true}).waitFor()
    assert.equal(await inbox.getByText(emptyLabel,{exact:true}).count(),1)
    stage='ok'
    await evidence?.finish(page)
    await evidence?.start(page)
    await (mobile?retry.tap():retry.click())
    await remove.waitFor()
    assert.equal(await retry.count(),0)
    await (mobile?remove.tap():remove.click())
    const cancel=inbox.getByRole('button',{name:cancelCopy[locale],exact:true})
    await cancel.waitFor()
    assert.equal(await inbox.locator('input[name="notification_action"]').inputValue(),'dismiss_all')
    await (mobile?cancel.tap():cancel.click())
    await remove.waitFor()
    assert.equal(page.url(),url)
    assert.equal(await inbox.getByText('PRIVATE diagnostic',{exact:false}).count(),0)
    await evidence?.finish(page)
   }
   assert.ok(listReads>0&&samples>0)
   assert.equal(writes,0)
   if(!before)console.log('PASS Actual notification inbox, scoped outages and removal visibility',locale,mobile?'mobile':'desktop')
  }finally{await ctx.close()}
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
