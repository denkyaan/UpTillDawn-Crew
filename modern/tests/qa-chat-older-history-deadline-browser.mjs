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
const historyCopy={
 nl:['Oudere berichten laden','Oudere berichten laden…','Oudere berichten konden niet worden geladen.'],
 fr:['Charger les anciens messages','Chargement des anciens messages…','Les anciens messages n’ont pas pu être chargés.'],
 en:['Load older messages','Loading older messages…','Older messages could not be loaded.'],
 de:['Ältere Nachrichten laden','Ältere Nachrichten werden geladen…','Ältere Nachrichten konnten nicht geladen werden.'],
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
 root:resolve(import.meta.dirname,'../..'),dist:root,origin,fixture:'chat-older-history-deadline',allSources:true,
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
    let phase='healthy', attempts=0, signing=0,olderReads=0,holdHistory=true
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
     if(key==='messages'&&loc.searchParams.get('channel_id')==='eq.'+channel.id){
      if(loc.searchParams.has('or')){
       olderReads++
       if(holdHistory)return
       return respond(200,[{id:'4ac8b6a2-467d-4c73-b18e-000000000001',body:'Older restored fixture',created_at:'2026-12-10T08:00:00Z',
        channel_id:channel.id,sender_id:actorId,mentioned_user_ids:[]}])
      }
      return respond(200,Array.from({length:100},(_,i)=>({id:'39c8b6a2-467d-4c73-b18e-'+String(i).padStart(12,'0'),
       body:'Historic fixture row '+i,created_at:'2026-12-11T08:00:00.000800+00:00',channel_id:channel.id,sender_id:actorId,mentioned_user_ids:[]})))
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
    await page.clock.install()
    const target=origin+'/chat?channel='+channel.id
    await evidence?.start(page)
    await page.goto(target,{waitUntil:'domcontentloaded'})
    await page.getByText('Historic fixture row 99',{exact:true}).waitFor()
    const [older,loading,missing]=historyCopy[locale]
    const button=page.getByRole('button',{name:older,exact:true})
    const activate=()=>width===390?button.tap():button.click()
    await activate()
    await page.getByRole('button',{name:loading,exact:true}).waitFor()
    for(let i=0;i<80&&olderReads===0;i++)await new Promise(r=>setTimeout(r,100))
    assert.equal(olderReads,1)
    await page.clock.fastForward(9000)
    const error=page.locator('[data-chat-older-error]')
    await error.getByText(missing,{exact:true}).waitFor()
    await button.waitFor()
    assert.equal(await button.isEnabled(),true)
    const scrolling=page.locator('[data-chat-history-channel="'+channel.id+'"]')
    await scrolling.evaluate(node=>{node.scrollTop=0;node.dispatchEvent(new Event('scroll'))})
    await page.clock.fastForward(1000)
    assert.equal(olderReads,1,'scroll may not automatically restart a failed history request')
    assert.equal(await page.getByText('Historic fixture row 99',{exact:true}).count(),1)
    holdHistory=false
    await activate()
    await page.getByText('Older restored fixture',{exact:true}).waitFor()
    assert.equal(olderReads,2)
    assert.equal(await error.count(),0)
    assert.equal(await page.getByText('Historic fixture row 99',{exact:true}).count(),1)
    assert.equal(page.url(),target)
    assert.deepEqual(writes,[])
    await evidence?.finish(page)
    console.log('PASS older chat history timeout, no scroll loop, same channel retry',locale,width)
   }finally{await ctx.close()}
  }))
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
