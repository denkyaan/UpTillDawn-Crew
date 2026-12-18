// Exact Vite inbox-to-chat routes using a loopback fixture; no real chat data.
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright'
import {observedBrowserBundleEvidence} from '../tooling/chromium-source-evidence.mjs'

const db='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,db,'DISPOSABLE_CI_DATABASE_REQUIRED')
const root=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)
const actorId='e14bc031-134c-4a81-a7b1-319cd46fbd37'
const actor={id:actorId,email:'qa@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const encode=o=>Buffer.from(JSON.stringify(o)).toString('base64url'), expires_at=Math.floor(Date.now()/1000)+3600
const session={access_token:encode({alg:'HS256'})+'.'+encode({sub:actorId,exp:expires_at,role:'authenticated',aal:'aal1'})+'.fixture',
 token_type:'bearer',refresh_token:'fixture-refresh',expires_at,expires_in:3600,user:actor}
const targetMessage='d99bcb15-3484-4fdb-9572-71bb24829182'
const channel={id:'f1800831-50e7-4af4-8e38-fe7e905b8ddb',kind:'organization',name:'Algemene chat promotie',created_at:'2026-01-01T00:00:00Z'}
const profile={id:actorId,full_name:'Fixture Operator',role:'responsible_lead',effective_role:'responsible_lead',approved:true,account_blocked:false,is_owner:false,verified_email:actor.email}
const missingChannel='915cfa08-16a3-4f85-9455-058d073dc997'
let origin
const server=createServer(async(req,res)=>{
 const {pathname}=new URL(req.url,origin), asset=pathname.startsWith('/assets/')||pathname.includes('.')?pathname:'/index.html'
 const types={js:'application/javascript',css:'text/css',html:'text/html',json:'application/json'}
 try{res.setHeader('content-type',types[asset.split('.').at(-1)]||'application/octet-stream');res.end(await readFile(join(root,asset)))}
 catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
origin='http://127.0.0.1:'+server.address().port

const evidence=observedBrowserBundleEvidence({root:resolve(import.meta.dirname,'../..'),dist:root,origin,fixture:'promotion-chat-message-target'})
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const administration of [false,true])for(const locale of ['nl','fr','en','de']){
  await Promise.all([390,1280].map(async width=>{
   const ctx=await browser.newContext({locale,serviceWorkers:'block',viewport:{width,height:844},isMobile:width===390,hasTouch:width===390})
   try{
    await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},
     {name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
    await ctx.routeWebSocket('**/*',ws=>ws.close())
    const focusReads=[]
    let focusMode='unavailable'
    const other={...channel,id:'0caa9bf5-f8d5-4db4-b6fc-1b9cc48c218d',name:'Algemene chat evenementen'}
    const currentProfile=administration?{...profile,role:'admin',effective_role:'admin'}:profile
    const chatPath=administration?'/portals/administration/chat':'/portals/promotion/chats'
    const inboxPath=administration?'/portals/administration/modules/notifications':'/portals/promotion/notifications'
    const query='?channel='+channel.id+'&message='+targetMessage
    const notification={id:'8bf9ce34-a2c7-4a1f-bfff-76b309e31be5',title:'Fixture chat notification',body:null,kind:'task',link:(administration?'/chat':chatPath)+query,read_at:null,created_at:'2026-03-08T10:00:00Z'}
    const writes=[]
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
    await ctx.route('**/*',async r=>{
     const loc=new URL(r.request().url()), method=r.request().method(), key=loc.pathname.split('/').at(-1)
     if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
     if(loc.origin!==db)return r.fulfill({status:404,json:{}})
     const respond=(status,json)=>r.fulfill({status,json,headers})
     if(method==='OPTIONS')return r.fulfill({status:204,headers})
     if(key==='messages'&&loc.searchParams.get('id')){
      focusReads.push(Object.fromEntries(loc.searchParams))
      if(focusMode==='unavailable')return respond(400,{code:'PGRST100',message:'fixture unavailable'})
      return respond(200,[{id:focusMode==='wrong-message'?actorId:targetMessage,channel_id:channel.id,body:focusMode==='malformed'?{text:'Invalid'}:'Fixture focus target',content:null,moderated_at:null,sender_id:actorId,created_at:'2026-12-10T08:00:00Z',mentioned_user_ids:[]}])
     }
     if((method==='POST'&&!loc.pathname.includes('/rpc/'))||['PATCH','DELETE','PUT'].includes(method))writes.push(key)
     let json=key==='upt_current_session_context'?[currentProfile]:
      loc.pathname==='/auth/v1/user'?actor:
      ['upt_is_admin','upt_can_manage_administration'].includes(key)?administration:
      ['upt_current_is_owner','upt_promotion_is_blocked'].includes(key)?false:
      ['upt_chat_unread_total','upt_notification_badge_count'].includes(key)?0:
      key==='upt_my_portal_assignments'?(administration?[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]:[{portal:'promotion',role:'promoter',approved:true,revoked_at:null},{portal:'events',role:'event_responsible',approved:true,revoked_at:null}]):
      key==='upt_current_profile_completion'?[{required:true,completed:true}]:
      key==='upt_crew_directory'?[{id:actorId,full_name:profile.full_name,profile_photo_url:null}]:
      key==='chat_channels'?[channel,other]:
      key==='crew_notifications'&&loc.searchParams.get('select')==='id,title,body,kind,link,read_at,created_at'?[notification]:[]
     if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
     return respond(200,json)
    })
    const page=await ctx.newPage()
    page.setDefaultTimeout(15000)
    await evidence?.start(page)
    const target=origin+chatPath+query
    await page.goto(origin+inboxPath,{waitUntil:'domcontentloaded'})
    const entry=page.locator('article').filter({has:page.getByRole('heading',{name:notification.title,exact:true})}).getByRole('link')
    await entry.waitFor()
    assert.equal(await entry.getAttribute('href'),chatPath+query)
    const tap=target=>width===390?target.tap():target.click()
    await tap(entry)
    await page.waitForURL(target)
    await page.locator('section textarea[maxlength="4000"]').waitFor()
    const retry=page.locator('[data-chat-focused-retry]').getByRole('button')
    await retry.waitFor()
    assert.equal(focusReads.length,1)
    focusMode='wrong-message'
    await tap(retry)
    await retry.waitFor()
    assert.equal(focusReads.length,2)
    assert.equal(await page.locator('[data-chat-focused-message]').count(),0)
    focusMode='malformed'
    await tap(retry)
    await retry.waitFor()
    assert.equal(focusReads.length,3)
    assert.equal(await page.locator('[data-chat-focused-message]').count(),0)
    focusMode='ready'
    await tap(retry)
    await page.locator('[data-chat-focused-message]').getByText('Fixture focus target',{exact:true}).waitFor()
    assert.equal(await retry.count(),0)
    assert.equal(page.url(),target)
    assert.equal(focusReads.length,4)
    assert.ok(focusReads.every(read=>read.channel_id==='eq.'+channel.id&&read.id==='eq.'+targetMessage))
    const hidden=origin+chatPath+'?channel='+(administration?missingChannel:other.id)+'&message='+targetMessage
    await page.goto(hidden,{waitUntil:'domcontentloaded'})
    await page.locator('section textarea[maxlength="4000"]').waitFor()
    assert.equal(await page.locator('[data-chat-focused-message]').count(),0)
    assert.equal(focusReads.length,4,'ineligible selection must not retarget a message to the default channel')
    assert.deepEqual(writes,[])
    await evidence?.finish(page)
    console.log('PASS same-portal inbox links, scoped recovery and ineligible fallback',chatPath,locale,width)
   }finally{await ctx.close()}
  }))
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
