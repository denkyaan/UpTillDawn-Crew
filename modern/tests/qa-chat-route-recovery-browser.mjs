// Exact canonical Vite chat route using a signed-shaped loopback fixture; no real chat data.
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright'
import {builtBrowserChunkEvidence} from '../tooling/chromium-source-evidence.mjs'

const db='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,db,'DISPOSABLE_CI_DATABASE_REQUIRED')
const root=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)
const actorId='e14bc031-134c-4a81-a7b1-319cd46fbd37'
const actor={id:actorId,email:'qa@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const encode=o=>Buffer.from(JSON.stringify(o)).toString('base64url'), expires_at=Math.floor(Date.now()/1000)+3600
const session={access_token:encode({alg:'HS256'})+'.'+encode({sub:actorId,exp:expires_at,role:'authenticated',aal:'aal1'})+'.fixture',
 token_type:'bearer',refresh_token:'fixture-refresh',expires_at,expires_in:3600,user:actor}
const wording={
 nl:['Gesprekken konden niet worden geladen.','Opnieuw proberen'],
 fr:['Les conversations n’ont pas pu être chargées.','Réessayer'],
 en:['Chats could not be loaded.','Try again'],
 de:['Chats konnten nicht geladen werden.','Erneut versuchen'],
}
const channel={id:'f1800831-50e7-4af4-8e38-fe7e905b8ddb',kind:'organization',name:'Algemene chat evenementen',created_at:'2026-01-01T00:00:00Z'}
const profile={id:actorId,full_name:'Fixture Responsible',role:'responsible_lead',effective_role:'responsible_lead',approved:true,account_blocked:false,is_owner:false,verified_email:actor.email}
let origin
const server=createServer(async(req,res)=>{
 const {pathname}=new URL(req.url,origin), asset=pathname.startsWith('/assets/')||pathname.includes('.')?pathname:'/index.html'
 const types={js:'application/javascript',css:'text/css',html:'text/html',json:'application/json'}
 try{res.setHeader('content-type',types[asset.split('.').at(-1)]||'application/octet-stream');res.end(await readFile(join(root,asset)))}
 catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
origin='http://127.0.0.1:'+server.address().port
const evidence=process.env.UPT_BROWSER_EVIDENCE_ALL==='1'?builtBrowserChunkEvidence({
 root:resolve(import.meta.dirname,'../..'),dist:root,origin,fixture:'chat-route-recovery',allSources:true,
}):null
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [locale,[message,retry]] of Object.entries(wording)){
  await Promise.all([390,1280].map(async width=>{
   const ctx=await browser.newContext({locale,serviceWorkers:'block',viewport:{width,height:844},isMobile:width===390,hasTouch:width===390})
   try{
    await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},
     {name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
    await ctx.routeWebSocket('**/*',ws=>ws.close())
    let phase='unavailable', attempts=0, signing=0
    const writes=[]
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
    await ctx.route('**/*',async r=>{
     const loc=new URL(r.request().url()), method=r.request().method(), key=loc.pathname.split('/').at(-1)
     if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
     if(loc.origin!==db)return r.fulfill({status:404,json:{}})
     const respond=(status,json)=>r.fulfill({status,json,headers})
     if(method==='OPTIONS')return r.fulfill({status:204,headers})
     if(loc.pathname==='/storage/v1/object/sign/profile-photos'){
      signing++
      // Never resolve before the assertion, like a stalled private storage read.
      return
     }
     if(key==='chat_channels'){
      attempts++
      if(phase==='unavailable')return respond(503,{code:'PGRST000',message:'fixture private error details'})
      if(phase==='stalled')return
     }
     if((method==='POST'&&!loc.pathname.includes('/rpc/'))||['PATCH','DELETE','PUT'].includes(method))writes.push(key)
     let json=key==='upt_current_session_context'?[profile]:
      loc.pathname==='/auth/v1/user'?actor:
      ['upt_is_admin','upt_current_is_owner','upt_can_manage_administration'].includes(key)?false:
      ['upt_chat_unread_total','upt_notification_badge_count'].includes(key)?0:
      key==='upt_current_profile_completion'?[{required:true,completed:true}]:
      key==='upt_crew_directory'?[{id:actorId,full_name:profile.full_name,profile_photo_url:'fixture/avatar.png'}]:
      key==='chat_channels'?[channel]:[]
     if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
     return respond(200,json)
    })
    const page=await ctx.newPage()
    page.setDefaultTimeout(15000)
    await page.addInitScript(()=>{
     const schedule=window.setTimeout.bind(window)
     window.setTimeout=(fn,ms,...args)=>schedule(fn,ms===8500&&sessionStorage.getItem("fixture-chat-stalled")==="1"?700:ms,...args)
    })
    await evidence?.start(page)
    const target=origin+'/chat?channel='+channel.id
    await page.goto(target,{waitUntil:'domcontentloaded'})
    const recovery=page.locator('[data-chat-read-error="true"]')
    await recovery.getByRole('alert').filter({hasText:message}).waitFor()
    assert.equal(await recovery.getByRole('alert').textContent(),message)
    assert.equal(signing,0,'mandatory read failure must not wait on avatars')
    const previous=attempts
    const button=recovery.getByRole('button',{name:retry,exact:true})
    const activate=()=>width===390?button.tap():button.click()
    phase='stalled'
    await page.evaluate(()=>sessionStorage.setItem('fixture-chat-stalled','1'))
    await page.goto(target,{waitUntil:'domcontentloaded'})
    await recovery.getByRole('alert').filter({hasText:message}).waitFor({timeout:4000})
    assert.equal(signing,0,'stalled mandatory data must not start a later read')
    phase='healthy'
    await page.evaluate(()=>sessionStorage.removeItem('fixture-chat-stalled'))
    await activate()
    await page.locator('section textarea[maxlength="4000"]').waitFor({state:'visible'})
    assert.equal(await recovery.count(),0)
    assert.equal(page.url(),target,'same route, channel and portal')
    assert.ok(attempts>previous,'retry re-reads the existing channel state')
    assert.equal(signing,1,'workspace opens even when its private avatar read stalls')
    assert.deepEqual(writes,[])
    await evidence?.finish(page)
    console.log('PASS chat route recovery '+locale+' '+width)
   }finally{await ctx.close()}
  }))
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
