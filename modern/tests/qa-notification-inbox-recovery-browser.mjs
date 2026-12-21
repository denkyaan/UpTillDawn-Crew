import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright'
import {nativeWaveTwoActionResponse} from '../src/api/native-platform-actions.ts'
import {megaOperationsResponse} from '../src/api/native-mega-operations-actions.ts'
import {builtBrowserChunkEvidence} from '../tooling/chromium-source-evidence.mjs'

const verifyPayload=process.env.UPT_INBOX_INVALID_PAYLOADS_ONLY==='1'
const sampleConflict=process.env.UPT_INBOX_SAMPLE_CONFLICT
const verifyScopeRows=process.env.UPT_INBOX_SCOPE_ROWS_ONLY==='1'
const scopeRowsBefore=verifyScopeRows&&process.env.UPT_INBOX_SCOPE_ROWS_BEFORE==='1'
const legacyBookmark=process.env.UPT_INBOX_LEGACY_PAGE_ONLY==='1'
const legacyBefore=legacyBookmark&&process.env.UPT_INBOX_LEGACY_BEFORE==='1'
const verifyAdministration=legacyBookmark||process.env.UPT_INBOX_ADMINISTRATION==='1'
const verifySingleRead=process.env.UPT_INBOX_SINGLE_READ==='1'
const verifyBulkIncomplete=process.env.UPT_INBOX_BULK_INCOMPLETE==='1'
const verifyBulkCount=process.env.UPT_INBOX_BULK_COUNT_UNKNOWN==='1'
const verifyBulkTimeout=verifyBulkIncomplete||verifyBulkCount||process.env.UPT_INBOX_BULK_TIMEOUT==='1'
const verifySessionRecovery=process.env.UPT_INBOX_SESSION_RECOVERY==='1'
const verifyBadgeAgreement=process.env.UPT_INBOX_BADGE_AGREEMENT==='1'
const agreementBefore=process.env.UPT_INBOX_BADGE_AGREEMENT_BEFORE==='1'
const verifyBadgeFreshness=process.env.UPT_INBOX_BADGE_FRESHNESS==='1'
const verifyShellStorage=process.env.UPT_INBOX_SHELL_STORAGE==='1'
const verifyPromotionLinks=process.env.UPT_INBOX_PROMOTION_LINKS==='1'
const verifyStall=process.env.UPT_INBOX_STALLED_READS_ONLY==='1'
const reproduceStall=verifyStall&&process.env.UPT_INBOX_STALLED_READS_BEFORE==='1'
const port=legacyBookmark?(legacyBefore?55451:55450):verifyBadgeAgreement?(agreementBefore?55449:verifyAdministration?55448:55447):verifyBadgeFreshness?55446:verifyShellStorage?55445:verifyPromotionLinks?55444:verifyAdministration?55443:55441, origin='http://127.0.0.1:'+port, database='http://127.0.0.1:54321'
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
const singleAction='lib/actions/uptilldawn.ts#markNotificationRead'
const singleReadCopy={nl:'Markeer gelezen',fr:'Marquer comme lu',en:'Mark as read',de:'Als gelesen markieren'}
const bulkAction='lib/actions/uptilldawn.ts#markAllNotificationsRead'
const readAllCopy={nl:'Alles als gelezen (alle pagina’s)',fr:'Tout marquer comme lu (toutes les pages)',en:'Mark all as read (all pages)',de:'Alle als gelesen markieren (alle Seiten)'}
const confirmCopy={nl:'Verwijderen bevestigen',fr:'Confirmer la suppression',en:'Confirm removal',de:'Entfernen bestätigen'}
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
  if((before||scopeRowsBefore||agreementBefore||legacyBefore)&&(locale!=='nl'||mobile))continue
  const ctx=await browser.newContext({locale,serviceWorkers:'block',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
  try{
   await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
   if(verifyShellStorage)await ctx.addInitScript(()=>{
    const get=Storage.prototype.getItem, set=Storage.prototype.setItem
    const blocked=key=>/^uptilldawn-last-(incidents|tasks)-view:/.test(key)
    Storage.prototype.getItem=function(key){
     if(blocked(key))throw new DOMException('Fixture preference storage denied','SecurityError')
     return get.call(this,key)
    }
    Storage.prototype.setItem=function(key,value){
     if(blocked(key))throw new DOMException('Fixture preference storage denied','SecurityError')
     return set.call(this,key,value)
    }
   })
   await ctx.routeWebSocket('**/*',ws=>ws.close())
   const assignments=verifyAdministration?[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]:
    [{portal:'promotion',role:'promoter',approved:true,revoked_at:null},{portal:'events',role:'event_staff',approved:true,revoked_at:null}]
   let stage='list-error',listReads=0,samples=0,writes=0
   const legacyQueries=[]
   const pending=[], bulkRequests=[]
   let bulkReceipt=null, singleReceipt=null
   const singleRequests=[]
   const stall=r=>new Promise(resolve=>pending.push(async()=>{await r.abort().catch(()=>{});resolve()}))
   const row={id:'8bf9ce34-a2c7-4a1f-bfff-76b309e31be5',title:'Fixture inbox row',body:null,kind:'task',link:null,read_at:null,created_at:'2026-03-08T10:00:00Z'}
   const promotedRows=[
    {...row,title:'Other portal fixture',link:'/tasks'},
    {...row,id:'8bf9ce34-a2c7-4a1f-bfff-76b309e31be6',title:'Promotion task fixture',link:'/portals/promotion/tasks?status=open#today'},
    {...row,id:'8bf9ce34-a2c7-4a1f-bfff-76b309e31be7',title:'Inbox link fixture',link:'/notifications?view=all#today'},
    {...row,id:'8bf9ce34-a2c7-4a1f-bfff-76b309e31be8',title:'Obsolete destination fixture',link:'/portals/promotion/archive'},
   ]
   await ctx.route('**/*',async r=>{
    const loc=new URL(r.request().url()), method=r.request().method(), key=loc.pathname.split('/').at(-1)
    if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
    if(loc.origin===origin&&loc.pathname==='/api/migration/actions'&&stage.startsWith('single-')){
     assert.equal(method,'POST')
     const headers=await r.request().allHeaders()
     assert.equal(headers['x-uptilldawn-action-hint'],singleAction)
     const req=new Request(loc,{method,headers,body:r.request().postDataBuffer()})
     const reply=await nativeWaveTwoActionResponse(req,{
      auth:{getUser:async()=>({data:{user:actor},error:null})},
      rpc:async(name,intent)=>{
       if(name==='upt_is_approved')return {data:true,error:null}
       assert.equal(name,'upt_mark_notification_read')
       singleRequests.push(intent)
       if(singleReceipt===null)return {data:null,error:{code:'PGRST000'}}
       stage='single-empty'
       return {data:null,error:null}
      },
     },singleAction)
     assert.equal(reply.status,singleReceipt===null?409:200)
     return r.fulfill({status:reply.status,headers:Object.fromEntries(reply.headers),body:await reply.text()})
    }
    if(loc.origin===origin&&loc.pathname==='/api/migration/actions'&&stage.startsWith('bulk-')){
     assert.equal(method,'POST')
     const headers=await r.request().allHeaders()
     assert.equal(headers['x-uptilldawn-action-hint'],bulkAction)
     const req=new Request(loc,{method,headers,body:r.request().postDataBuffer()})
     const db={
      auth:{getUser:async()=>({data:{user:actor},error:null})},
      rpc:async(name,intent)=>{
       if(name==='upt_current_session_context')return {data:[profile],error:null}
       assert.equal(name,'upt_manage_own_notification_inbox')
       bulkRequests.push(intent)
       if(verifyBulkCount&&bulkReceipt===null)return {data:null,error:null}
       if(verifyBulkIncomplete&&bulkReceipt===null)return {data:1}
       if(verifyBulkTimeout&&bulkReceipt===null)return new Promise(()=>{})
       if(bulkReceipt===1)stage='bulk-empty'
       return {data:bulkReceipt,error:bulkReceipt===null?{code:'P0001',message:'fixture rejection'}:null}
      },
     }
     const timer=globalThis.setTimeout
     if(verifyBulkTimeout&&!verifyBulkIncomplete&&!verifyBulkCount)globalThis.setTimeout=(fn,ms,...args)=>timer(fn,ms===8000?20:ms,...args)
     let reply
     try{reply=await megaOperationsResponse(req,db,bulkAction)}
     finally{globalThis.setTimeout=timer}
     assert.equal(reply.status,bulkReceipt===1?200:verifyBulkTimeout?503:422)
     return r.fulfill({status:reply.status,headers:Object.fromEntries(reply.headers),body:await reply.text()})
    }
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
      if(stage==='freshness-ready')return r.fulfill({status:200,json:promotedRows.slice(1,3).map(({id,link,kind})=>({id,link,kind})),headers})
      if(stage==='freshness-invalid')return r.fulfill({status:200,json:null,headers})
      return r.fulfill({status:200,json:[],headers:{...headers,'content-range':'*/0','access-control-expose-headers':'Content-Range, Retry-After'}})
     }
     assert.equal(method,'GET')
     assert.equal(loc.searchParams.get('kind'),'neq.error_report')
     const sample=selection==='read_at'
     if(sample){
      samples++
      assert.equal(loc.searchParams.get('limit'),'1')
      if(stage==='sample-stall')return stall(r)
      if(stage==='bulk-empty')return r.fulfill({status:200,json:null,headers})
      if(stage==='sample-error')return r.fulfill({status:503,json:dbFailure,headers})
      if(stage==='sample-invalid')return r.fulfill({status:200,json:(r.request().headers().accept||'').includes('application/vnd.pgrst.object')?{}:[{}],headers})
      const row={read_at:stage==='sample-new'?null:'2026-03-08T10:00:00Z'}
      return r.fulfill({status:200,json:(r.request().headers().accept||'').includes('application/vnd.pgrst.object')?row:[row],headers})
     }
     listReads++
     assert.equal(loc.searchParams.get('limit'),'51')
     if(stage==='legacy-bookmark'){
      const read=loc.searchParams.get('read_at')
      legacyQueries.push({offset:Number(loc.searchParams.get('offset')),read})
      return r.fulfill({status:200,json:[{...row,read_at:read?null:'2026-03-08T10:01:00Z'}],headers})
     }
     assert.equal(loc.searchParams.get('read_at'),stage==='scope-all-confirmed'?null:'is.null')
     if(stage==='scope-stale-row'||stage==='scope-all-confirmed')
      return r.fulfill({status:200,json:[{...row,read_at:'2026-03-08T10:01:00Z'}],headers})
     if(stage==='scope-impossible-date')return r.fulfill({status:200,json:[{...row,created_at:'2026-02-31T10:00:00Z'}],headers})
     if(stage==='agreement-low'||stage==='agreement-ready')return r.fulfill({status:200,json:promotedRows.slice(0,2).map(item=>({...item,link:null})),headers})
     if(stage==='agreement-attendance')return r.fulfill({status:200,json:[{...row,kind:'check_ins'}],headers})
     if(stage==='scope-confirmed-row')return r.fulfill({status:200,json:[row],headers})
     if(stage==='shell-storage'||stage.startsWith('freshness-'))return r.fulfill({status:200,json:[],headers})
     if(stage==='promotion-targets')return r.fulfill({status:200,json:promotedRows,headers})
     if(stage==='list-missing')return r.fulfill({status:200,json:null,headers})
     if(stage==='list-invalid-row')return r.fulfill({status:200,json:[null],headers})
     if(stage==='list-error')return r.fulfill({status:503,json:dbFailure,headers})
     return r.fulfill({status:200,json:['badge-stall','bulk-row','badge-missing','single-row','sample-new-ready'].includes(stage)?[row]:[],headers})
    }
    if(loc.pathname==='/auth/v1/user'&&stage==='session-outage')return r.fulfill({status:503,json:dbFailure,headers})
    const json=key==='upt_current_session_context'?[profile]:loc.pathname==='/auth/v1/user'?actor:
     key==='upt_is_admin'?false:key==='upt_can_manage_administration'?verifyAdministration:key==='upt_my_portal_assignments'?assignments:
     key==='upt_notification_badge_count'&&stage==='badge-missing'?null:
     key==='upt_notification_badge_count'&&stage==='agreement-ready'?2:
     key==='upt_notification_badge_count'&&stage==='promotion-targets'?promotedRows.length:
     key==='upt_notification_badge_count'&&['bulk-row','single-row','sample-new-ready','scope-confirmed-row'].includes(stage)?1:
     key==='upt_chat_unread_total'||key==='upt_notification_badge_count'?0:[]
    return r.fulfill({status:200,json,headers})
   })
   const page=await ctx.newPage();page.setDefaultTimeout(7500)
   const inbox=page.locator('main').last()
   const retry=inbox.getByRole('link',{name:retryLabel,exact:true})
   const remove=inbox.getByRole('button',{name:removeLabel,exact:true})
   if(legacyBookmark){
    stage='legacy-bookmark'
    const path='/portals/administration/modules/notifications'
    await page.goto(origin+path+'?notificationPage=3',{waitUntil:'domcontentloaded'})
    await inbox.getByRole('heading',{name:row.title,exact:true}).waitFor()
    if(legacyBefore){
     assert.deepEqual(legacyQueries.at(-1),{offset:0,read:'is.null'})
     console.log('REPRO: the Administration bookmark ignored its requested page and switched to unread')
     continue
    }
    assert.deepEqual(legacyQueries.at(-1),{offset:100,read:null})
    assert.equal(new URL(page.url()).pathname,path)
    await inbox.locator('a[href^="'+path+'?page=2&view=all"]').waitFor()
    await page.goto(origin+path+'?notificationPage=3&page=2&view=unread',{waitUntil:'domcontentloaded'})
    await inbox.getByRole('heading',{name:row.title,exact:true}).waitFor()
    assert.deepEqual(legacyQueries.at(-1),{offset:50,read:'is.null'})
    assert.equal(new URL(page.url()).pathname,path)
    await inbox.locator('a[href^="'+path+'?page=1&view=unread"]').waitFor()
    assert.equal(writes,0)
    console.log(locale, mobile?'mobile':'desktop','legacy and explicit Administration inbox pages verified')
    continue
   }
   if(verifyBadgeAgreement){
    const path=(verifyAdministration?'/portals/administration/modules/notifications':mobile?'/notifications':'/portals/promotion/notifications')+'?view=unread'
    stage='agreement-low'
    await page.goto(origin+path,{waitUntil:'domcontentloaded'})
    await inbox.getByRole('heading',{name:promotedRows[0].title,exact:true}).waitFor()
    if(agreementBefore){
     assert.match(await inbox.locator('nav [aria-current=page]').innerText(),/\(0\)/)
     assert.equal(await inbox.getByText(summaryErrorCopy[locale],{exact:true}).count(),0)
     console.log('REPRO: the inbox announces zero unread while showing newly confirmed rows')
     continue
    }
    await inbox.getByText(summaryErrorCopy[locale],{exact:true}).waitFor()
    assert.doesNotMatch(await inbox.locator('nav [aria-current=page]').innerText(),/\(0\)/)
    await inbox.getByRole('button',{name:readAllCopy[locale],exact:true}).waitFor()
    await remove.waitFor()
    stage='agreement-ready'
    await (mobile?retry.tap():retry.click())
    await inbox.locator('nav [aria-current=page]').getByText(/\(2\)/).waitFor()
    assert.equal(await inbox.getByText(summaryErrorCopy[locale],{exact:true}).count(),0)
    stage='agreement-attendance'
    await page.reload({waitUntil:'domcontentloaded'})
    await inbox.getByRole('heading',{name:row.title,exact:true}).waitFor()
    await inbox.locator('nav [aria-current=page]').getByText(/\(0\)/).waitFor()
    assert.equal(await inbox.getByText(summaryErrorCopy[locale],{exact:true}).count(),0)
    await inbox.getByRole('button',{name:readAllCopy[locale],exact:true}).waitFor()
    assert.equal(page.url(),origin+path)
    assert.equal(writes,0)
    console.log('PASS inconsistent badge is not displayed while inbox actions stay available',locale,mobile?'mobile':'desktop',path)
    continue
   }
   if(sampleConflict){
    const path=(mobile?'/notifications':'/portals/promotion/notifications')+'?view=unread'
    stage='sample-new'
    await page.goto(origin+path,{waitUntil:'domcontentloaded'})
    if(sampleConflict==='before'){
     await inbox.getByText(emptyLabel,{exact:true}).waitFor()
     assert.equal(await inbox.getByRole('button',{name:readAllCopy[locale],exact:true}).count(),1)
     console.log('RED inbox claims empty but observes an unread notification',locale,mobile?'mobile':'desktop')
    }else{
     await inbox.getByText(summaryErrorCopy[locale],{exact:true}).waitFor()
     assert.equal(await inbox.getByText(emptyLabel,{exact:true}).count(),0)
     assert.equal(await inbox.getByRole('button',{name:readAllCopy[locale],exact:true}).count(),1)
     stage='sample-new-ready'
     await retry.click()
     await inbox.getByText(row.title,{exact:true}).waitFor()
     assert.equal(page.url(),origin+path)
     assert.equal(await retry.count(),0)
     stage='sample-new-empty'
     await page.reload({waitUntil:'domcontentloaded'})
     await inbox.getByText(emptyLabel,{exact:true}).waitFor()
     assert.equal(await retry.count(),0)
     console.log('PASS matching sample keeps inbox retryable; confirmed empty remains distinct',locale,mobile?'mobile':'desktop')
    }
    assert.equal(writes,0)
    continue
   }
   if(verifyBadgeFreshness){
    stage='freshness-ready'
    const path=(mobile?'/notifications':'/portals/promotion/notifications')+'?view=unread'
    await page.goto(origin+path,{waitUntil:'domcontentloaded'})
    const bell=page.locator('header a').filter({has:page.locator('span[id]')}).first()
    await bell.getByText('2',{exact:true}).waitFor()
    const badgeTitle={nl:'Meldingen',fr:'Notifications',en:'Notifications',de:'Benachrichtigungen'}[locale]
    const notificationLink=page.locator('header').getByRole('link',{name:badgeTitle,exact:true}).first()
    const refresh=async()=>{
     const completed=page.waitForResponse(resp=>{
      const url=new URL(resp.url())
      return url.pathname==='/rest/v1/crew_notifications'&&url.searchParams.get('select')==='id,link,kind'
     })
     const trigger=()=>page.evaluate(()=>window.dispatchEvent(new Event('uptilldawn-chat-read')))
     // The ordinary portal can still be finishing independent task/incident reads.
     // Request the next refresh after the in-flight guard releases.
     const retry=setInterval(()=>void trigger().catch(()=>{}),150)
     try{
      await trigger()
      const response=await completed
      assert.equal(response.status(),200)
     }finally{clearInterval(retry)}
     // Let the late result commit; a count disappearing is the regression.
     await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))))
    }
    stage='freshness-invalid'
    await refresh()
    assert.equal(await notificationLink.getByText('2',{exact:true}).count(),1,'Unknown counts must not dismiss confirmed unread items')
    stage='freshness-empty'
    await refresh()
    await notificationLink.getByText('2',{exact:true}).waitFor({state:'detached'})
    assert.equal(writes,0)
    console.log('PASS shell retains unread badge until an authoritative empty refresh',locale,mobile?'mobile':'desktop')
    continue
   }
   if(verifyShellStorage){
    stage='shell-storage'
    const shellBadge=page.waitForRequest(req=>{
     const url=new URL(req.url())
     return url.pathname==='/rest/v1/crew_notifications'&&url.searchParams.get('select')==='id,link,kind'
    },{timeout:10000})
    const chatBadge=page.waitForRequest(req=>new URL(req.url()).pathname==='/rest/v1/rpc/upt_chat_unread_total',{timeout:10000})
    await Promise.all([shellBadge,chatBadge,page.goto(origin+((mobile?'/notifications':'/portals/promotion/notifications')+'?view=unread'),{waitUntil:'domcontentloaded'})])
    await inbox.getByText(emptyLabel,{exact:true}).waitFor()
    assert.equal(writes,0)
    console.log('PASS shell badges still load without preference storage',locale,mobile?'mobile':'desktop')
    continue
   }
   if(verifyPromotionLinks){
    stage='promotion-targets'
    const path='/portals/promotion/notifications'
    await page.goto(origin+path+'?view=unread',{waitUntil:'domcontentloaded'})
    const article=title=>inbox.locator('article').filter({has:page.getByRole('heading',{name:title,exact:true})})
    await article('Other portal fixture').waitFor()
    for(const title of ['Other portal fixture','Obsolete destination fixture']){
     const row=article(title)
     await row.waitFor()
     assert.equal(await row.getByRole('link').count(),0,title+' must not leave the current portal or dead-end')
    }
    const valid=article('Promotion task fixture').getByRole('link')
    assert.equal(await valid.getAttribute('href'),'/portals/promotion/tasks?status=open#today')
    assert.equal(await article('Inbox link fixture').getByRole('link').getAttribute('href'),path+'?view=all#today')
    await (mobile?valid.tap():valid.click())
    await page.waitForURL(url=>url.pathname==='/portals/promotion/tasks'&&url.search==='?status=open'&&url.hash==='#today')
    assert.equal(writes,0)
    console.log('PASS promotion inbox opens known destinations in the same portal',locale,mobile?'mobile':'desktop')
    continue
   }
   const paths=verifyAdministration?['/portals/administration/modules/notifications']:['/notifications','/portals/promotion/notifications']
   for(const path of (scopeRowsBefore?paths.slice(0,1):paths)){
    const url=origin+path+'?view=unread'+(verifyBulkTimeout?'&page=2':'')
    if(verifyScopeRows){
     const title=inbox.getByRole('heading',{name:row.title,exact:true})
     const firstWrites=writes
     for(const invalid of (scopeRowsBefore?['scope-stale-row']:['scope-stale-row','scope-impossible-date'])){
      stage=invalid
      await evidence?.start(page)
      await page.goto(url,{waitUntil:'domcontentloaded'})
      if(scopeRowsBefore){
       await title.waitFor()
       assert.equal(await retry.count(),0)
       assert.equal(await inbox.getByRole('button',{name:singleReadCopy[locale],exact:true}).count(),0)
       console.log('REPRO stale read row appears under Unread without a recovery action')
       break
      }
      await retry.waitFor()
      assert.equal(await title.count(),0)
      assert.equal(await inbox.getByText(emptyLabel,{exact:true}).count(),0)
      assert.equal(await remove.count(),0)
      assert.equal(await retry.getAttribute('href'),'')
      stage='scope-confirmed-row'
      await (mobile?retry.tap():retry.click())
      await title.waitFor()
      assert.equal(page.url(),url)
      assert.equal(await retry.count(),0)
      await inbox.getByRole('button',{name:singleReadCopy[locale],exact:true}).waitFor()
      await evidence?.finish(page)
     }
     if(!scopeRowsBefore){
      stage='scope-all-confirmed'
      await page.goto(origin+path+'?view=all',{waitUntil:'domcontentloaded'})
      await title.waitFor()
      assert.equal(await retry.count(),0)
      assert.equal(await inbox.getByRole('button',{name:singleReadCopy[locale],exact:true}).count(),0)
      assert.equal(writes,firstWrites)
      console.log('PASS unread inbox rejects stale read state and impossible dates, then retries in the same scope',path,locale,mobile?'mobile':'desktop')
     }
     continue
    }
    if(verifySingleRead){
     stage='single-row';singleReceipt=null
     const click=locator=>mobile?locator.tap():locator.click()
     const address=url+'&page=2'
     const responses=()=>page.waitForResponse(resp=>resp.url()===origin+'/api/migration/actions')
     const title=inbox.getByRole('heading',{name:row.title,exact:true})
     const button=inbox.getByRole('button',{name:singleReadCopy[locale],exact:true})
     const reads=()=>singleRequests.length
     const count=reads()
     await page.goto(address,{waitUntil:'domcontentloaded'})
     await title.waitFor()
     let result=responses()
     await click(button)
     assert.equal((await result).status(),409)
     await retry.waitFor()
     assert.equal(await button.isDisabled(),true)
     assert.equal(await retry.evaluate(link=>link===document.activeElement),true)
     await click(retry)
     await title.waitFor()
     assert.equal(page.url(),address)
     assert.equal(reads(),count+1)
     singleReceipt=true
     result=responses()
     await click(button)
     assert.equal((await result).status(),200)
     await title.waitFor({state:'hidden'})
     assert.equal(page.url(),address)
     assert.deepEqual(singleRequests.slice(count),[{p_notification:row.id},{p_notification:row.id}])
     console.log('PASS single notification confirmation and same-inbox refresh',path,locale,mobile?'mobile':'desktop')
     continue
    }
    if(verifyBulkTimeout){
     for(const action of ['read_all','dismiss_all']){
      stage='bulk-row';bulkReceipt=null
      await page.goto(url,{waitUntil:'domcontentloaded'})
      const click=locator=>mobile?locator.tap():locator.click()
      const title=inbox.getByRole('heading',{name:row.title,exact:true})
      await title.waitFor()
      const readsBefore=listReads, requestsBefore=bulkRequests.length
      const result=page.waitForResponse(resp=>resp.url()===origin+'/api/migration/actions')
      const writeButton=inbox.getByRole('button',{name:action==='read_all'?readAllCopy[locale]:confirmCopy[locale],exact:true})
      if(action==='read_all')await click(writeButton)
      else{
       await click(remove)
       await click(writeButton)
      }
      const response=await result
      assert.equal(response.status(),503)
      assert.equal((await response.json()).code,'notification_inbox_write_unconfirmed')
      const safeRetry=inbox.getByRole('link',{name:retryLabel,exact:true})
      await safeRetry.waitFor({timeout:2000})
      await title.waitFor()
      assert.equal(await page.locator('[data-app-error]').count(),0)
      assert.equal(await safeRetry.getAttribute('href'),'')
      assert.equal(await writeButton.isDisabled(),true)
      assert.equal(await safeRetry.evaluate(link=>link===document.activeElement),true)
      assert.equal(await inbox.getByRole('alert').count(),1)
      assert.equal(listReads,readsBefore)
      assert.deepEqual(bulkRequests.slice(requestsBefore),[{p_action:action}])
      const reread=page.waitForResponse(resp=>{
       const target=new URL(resp.url())
       return target.pathname==='/rest/v1/crew_notifications'&&target.searchParams.get('select')==='id,title,body,kind,link,read_at,created_at'
      })
      await click(safeRetry)
      await reread
      await title.waitFor()
      assert.ok(listReads>readsBefore)
      assert.deepEqual(bulkRequests.slice(requestsBefore),[{p_action:action}])
      assert.equal(page.url(),url)
     }
     console.log('PASS unconfirmed inbox actions recover without replay',path,locale,mobile?'mobile':'desktop')
     continue
    }
    if(verifySessionRecovery){
     const firstRead=listReads,firstWrite=writes
     stage='session-outage'
     await evidence?.start(page)
     await page.goto(url,{waitUntil:'domcontentloaded'})
     await retry.waitFor()
     assert.equal(await inbox.getByRole('alert').count(),1)
     assert.equal(await inbox.getByText(emptyLabel,{exact:true}).count(),0)
     assert.equal(await remove.count(),0)
     assert.equal(listReads,firstRead)
     stage='ok'
     await (mobile?retry.tap():retry.click())
     await inbox.getByText(emptyLabel,{exact:true}).waitFor()
     assert.equal(page.url(),url)
     assert.equal(writes,firstWrite)
     await evidence?.finish(page)
     console.log('PASS inbox recovers locally after identity outage',path,locale,mobile?'mobile':'desktop')
     continue
    }
    if(verifyPayload){
     await evidence?.start(page)
     stage='badge-missing'
     await page.goto(url,{waitUntil:'domcontentloaded'})
     await inbox.getByRole('alert').filter({hasText:summaryErrorCopy[locale]}).waitFor().catch(async cause=>{
      throw new Error(JSON.stringify({url:page.url(),body:(await page.locator('body').innerText()).slice(0,600),listReads,samples}),{cause})
     })
     await inbox.getByRole('heading',{name:row.title,exact:true}).waitFor()
     assert.equal(await inbox.locator('a[aria-current="page"]').getByText(/\(0\)/).count(),0)
     stage='ok'
     await (mobile?retry.tap():retry.click())
     await remove.waitFor()
     assert.match(await inbox.locator('a[aria-current="page"]').textContent(),/\(0\)/)
     assert.equal(await retry.count(),0)
     stage='list-missing'
     await page.reload({waitUntil:'domcontentloaded'})
     await retry.waitFor()
     assert.equal(await inbox.getByText(emptyLabel,{exact:true}).count(),0)
     assert.equal(await remove.count(),0)
     stage='ok'
     await (mobile?retry.tap():retry.click())
     await inbox.getByText(emptyLabel,{exact:true}).waitFor()
     assert.equal(page.url(),url)
     stage='list-invalid-row'
     await page.goto(url+'&page=2',{waitUntil:'domcontentloaded'})
     await retry.waitFor()
     const previous=inbox.locator('a[href*="page=1"]')
     await previous.waitFor()
     assert.equal(await remove.count(),0)
     stage='sample-invalid'
     await (mobile?previous.tap():previous.click())
     await inbox.getByRole('alert').filter({hasText:summaryErrorCopy[locale]}).waitFor().catch(async cause=>{
      throw new Error(JSON.stringify({url:page.url(),body:(await page.locator('body').innerText()).slice(0,600),listReads,samples}),{cause})
     })
     const previousLocation=new URL(page.url())
     assert.equal(previousLocation.pathname,path)
     assert.equal(previousLocation.searchParams.get('view'),'unread')
     assert.equal(previousLocation.searchParams.get('page'),'1')
     assert.equal(await remove.count(),0)
     stage='ok'
     await (mobile?retry.tap():retry.click())
     await remove.waitFor()
     assert.equal(writes,0)
     await evidence?.finish(page)
     console.log('PASS invalid inbox payload recovery',path,locale,mobile?'mobile':'desktop')
     continue
    }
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
    for(const action of ['read_all','dismiss_all']){
     stage='bulk-row';bulkReceipt=null
     await page.reload({waitUntil:'domcontentloaded'})
     const click=locator=>mobile?locator.tap():locator.click()
     const title=inbox.getByRole('heading',{name:row.title,exact:true})
     const readAll=inbox.getByRole('button',{name:readAllCopy[locale],exact:true})
     const confirm=inbox.getByRole('button',{name:confirmCopy[locale],exact:true})
     const submit=async()=>{
      if(action==='read_all')return click(readAll)
      await click(remove)
      return click(confirm)
     }
     await title.waitFor()
     const calls=bulkRequests.length, readsBefore=listReads
     const failed=page.waitForResponse(r=>r.url()===origin+'/api/migration/actions')
     await submit()
     assert.equal((await failed).status(),422)
     const retryAction=inbox.getByRole('link',{name:retryLabel,exact:true})
     await retryAction.waitFor()
     await title.waitFor()
     assert.equal(await page.locator('[data-app-error]').count(),0)
     assert.equal(listReads,readsBefore,'Unconfirmed update must not refresh as success')
     assert.deepEqual(bulkRequests.slice(calls),[{p_action:action}])
     await click(retryAction)
     await title.waitFor()
     assert.deepEqual(bulkRequests.slice(calls),[{p_action:action}],'Recovery only rereads the inbox')
     assert.equal(page.url(),url)
     bulkReceipt=1
     const confirmed=page.waitForResponse(r=>r.url()===origin+'/api/migration/actions')
     await submit()
     assert.equal((await confirmed).status(),200)
     await inbox.getByText(emptyLabel,{exact:true}).waitFor()
     assert.deepEqual(bulkRequests.slice(calls),[{p_action:action},{p_action:action}])
     assert.equal(page.url(),url)
    }
   }
   if(verifyScopeRows){assert.ok(listReads>0);assert.equal(writes,0);continue}
   if(verifyBulkTimeout){assert.ok(listReads>0);assert.equal(bulkRequests.length,paths.length*2)}
   else assert.ok(listReads>0&&samples>0)
   assert.equal(writes,0)
   if(!before)console.log('PASS Actual notification inbox, scoped outages and removal visibility',locale,mobile?'mobile':'desktop')
  }finally{await ctx.close()}
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
