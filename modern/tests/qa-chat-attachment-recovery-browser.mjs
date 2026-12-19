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
 root:resolve(import.meta.dirname,'../..'),dist:root,origin,fixture:'chat-private-attachment-recovery',allSources:true,
}):null
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const locale of ['nl','fr','en','de']){
  await Promise.all([390,1280].map(async width=>{
   const ctx=await browser.newContext({locale,serviceWorkers:'block',viewport:{width,height:844},isMobile:width===390,hasTouch:width===390})
   try{
    await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},
     {name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
    await ctx.routeWebSocket('**/*',ws=>ws.close())
    let signCount=0, releaseStorage, startedStorage
    const storageStarted=new Promise(resolve=>{startedStorage=resolve})
    let secondStorage
    const storageRetried=new Promise(resolve=>{secondStorage=resolve})
    const writes=[]
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
    await ctx.route('**/*',async r=>{
     const loc=new URL(r.request().url()), method=r.request().method(), key=loc.pathname.split('/').at(-1)
     if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
     if(loc.origin!==db)return r.fulfill({status:404,json:{}})
     const respond=(status,json)=>r.fulfill({status,json,headers})
     if(method==='OPTIONS')return r.fulfill({status:204,headers})
     if(loc.pathname==='/storage/v1/object/sign/chat-attachments'){
      signCount++
      assert.deepEqual(r.request().postDataJSON().paths,['fixture/private-attachment.png'])
      await new Promise(resolve=>{releaseStorage=resolve;if(signCount===1)startedStorage();else secondStorage()})
      return respond(200,[{path:'fixture/private-attachment.png',signedURL:'/object/sign/chat-attachments/fixture/private-attachment.png?token=fixture-only'}])
     }
     if(loc.pathname.startsWith('/storage/v1/object/sign/chat-attachments/')){
      return r.fulfill({status:200,body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg==','base64'),contentType:'image/png',headers})
     }
     if(key==='messages'&&loc.searchParams.get('channel_id')==='eq.'+channel.id)
      return respond(200,[{id:'39c8b6a2-467d-4c73-b18e-000000000001',body:'Chat message stays readable',created_at:'2026-12-11T08:00:00Z',channel_id:channel.id,sender_id:actorId,mentioned_user_ids:[]}])
     if(key==='message_attachments')return respond(200,[{message_id:'39c8b6a2-467d-4c73-b18e-000000000001',storage_path:'fixture/private-attachment.png',mime_type:'image/png'}])
     if((method==='POST'&&!loc.pathname.includes('/rpc/'))||['PATCH','DELETE','PUT'].includes(method))writes.push(key)
     let json=key==='upt_current_session_context'?[profile]:
      loc.pathname==='/auth/v1/user'?actor:
      ['upt_is_admin','upt_current_is_owner','upt_can_manage_administration'].includes(key)?false:
      ['upt_chat_unread_total','upt_notification_badge_count'].includes(key)?0:
      key==='upt_current_profile_completion'?[{required:true,completed:true}]:
      key==='upt_crew_directory'?[{id:actorId,full_name:profile.full_name,profile_photo_url:null}]:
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
    let timer
    try{
     await Promise.race([storageStarted,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('private attachment read not initiated')),14000)})])
     await page.getByText('Chat message stays readable',{exact:true}).waitFor({timeout:1800})
     assert.equal(await page.locator('img[src*="private-attachment.png"]').count(),0)
     assert.equal(page.url(),target)
     const image=page.locator('img[src*="private-attachment.png"]')
     if(width===390){
      await page.clock.fastForward(6600)
      const late=page.waitForResponse(response=>response.url().endsWith('/storage/v1/object/sign/chat-attachments'))
      releaseStorage()
      await late
      await page.clock.fastForward(100)
      assert.equal(await image.count(),0,'expired result cannot populate a late attachment')
      await page.clock.fastForward(9500)
      clearTimeout(timer)
      await Promise.race([storageRetried,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('ordinary refresh did not retry attachments')),12000)})])
     }
     releaseStorage()
     await image.waitFor()
     assert.equal(signCount,width===390?2:1)
     assert.deepEqual(writes,[])
     await evidence?.finish(page)
     console.log('PASS chat remains readable during stalled attachment read; same-channel attachment restored',locale,width)
    }finally{clearTimeout(timer);releaseStorage?.()}
   }finally{await ctx.close()}
  }))
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
