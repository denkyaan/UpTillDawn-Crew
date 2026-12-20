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
const before=process.env.UPT_CHAT_READERS_BEFORE==='1'
const wording={
 nl:['Gelezen door','Leesbevestigingen konden niet worden geladen.','Opnieuw proberen'],
 fr:['Lu par','Impossible de charger les confirmations de lecture.','Réessayer'],
 en:['Read by','Could not load read receipts.','Try again'],
 de:['Gelesen von','Lesebestätigungen konnten nicht geladen werden.','Erneut versuchen'],
}
const channel={id:'f1800831-50e7-4af4-8e38-fe7e905b8ddb',kind:'organization',name:'Algemene chat evenementen',created_at:'2026-01-01T00:00:00Z'}
const id='7e08b53f-5af8-4c65-99e9-ac89eff6780d', reader='Synthetic reader Alpha'
const readerId='7e08b53f-5af8-4c65-99e9-ac89eff6780f'
const second='7e08b53f-5af8-4c65-99e9-ac89eff6780e', newerReader='Synthetic reader Bravo'
const promo={...channel,id:'f1800831-50e7-4af4-8e38-fe7e905b8ddd',name:'Algemene chat promotie'}
const chatMessage={id,channel_id:channel.id,body:'My synthetic chat message',sender_id:actorId,created_at:'2026-01-03T00:00:00Z',mentioned_user_ids:[]}
const profile={id:actorId,full_name:'Fixture Responsible',role:'responsible_lead',effective_role:'responsible_lead',approved:true,account_blocked:false,is_owner:false,verified_email:actor.email}
let origin
const server=createServer(async(req,res)=>{
 const {pathname}=new URL(req.url,origin), asset=pathname.startsWith('/assets/')||pathname.includes('.')?pathname:'/index.html'
 const types={js:'application/javascript; charset=utf-8',css:'text/css; charset=utf-8',html:'text/html; charset=utf-8',json:'application/json'}
 try{res.setHeader('content-type',types[asset.split('.').at(-1)]||'application/octet-stream');res.end(await readFile(join(root,asset)))}
 catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
origin='http://127.0.0.1:'+server.address().port
const evidence=process.env.UPT_LOCAL_ROUTE_SOURCE_MAP==='1'?builtBrowserChunkEvidence({
 root:resolve(import.meta.dirname,'../..'),dist:root,origin,fixture:'chat-read-receipts-routed',
 tracked:['components/crew/chat-client.tsx'],
}):null
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [locale,[label,error,retry]] of Object.entries(wording)){
  await Promise.all((before?[390]:[390,1280]).map(async width=>{
   const ctx=await browser.newContext({locale,serviceWorkers:'block',viewport:{width,height:844},isMobile:width===390,hasTouch:width===390})
   if(width===390)await ctx.addInitScript(()=>{
    Object.defineProperty(AbortSignal,'any',{configurable:true,value:undefined})
   })
   try{
    await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},
     {name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
    await ctx.routeWebSocket('**/*',ws=>ws.close())
    let failed=true, malformed=false, attempts=0, slow=false
     let releaseFirst,firstStarted
    const writes=[]
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
    await ctx.route('**/*',async r=>{
     const loc=new URL(r.request().url()), method=r.request().method(), key=loc.pathname.split('/').at(-1)
     if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
     if(loc.origin!==db)return r.fulfill({status:404,json:{}})
     const respond=(status,json)=>r.fulfill({status,json,headers})
     if(method==='OPTIONS')return r.fulfill({status:204,headers})
     if(key==='upt_chat_message_readers'){
      attempts++
      const message=r.request().postDataJSON().p_message
      assert.ok([id,second].includes(message))
      if(slow&&message===id){
       firstStarted?.()
       await new Promise(resolve=>{releaseFirst=resolve})
      }
      if(failed)return r.fulfill({status:503,json:{code:'PGRST000',message:'PRIVATE diagnostic'},headers:{...headers,'retry-after':'0','access-control-expose-headers':'Retry-After'}})
      return respond(200,[{user_id:readerId,full_name:message===id?reader:newerReader,read_at:malformed?'2026-02-29T00:00:00Z':'2026-01-04T00:00:00.123456+00:00'}]).catch(()=>{})
     }
     if((method==='POST'&&!loc.pathname.includes('/rpc/'))||['PATCH','DELETE','PUT'].includes(method))writes.push(key)
     let json=key==='upt_current_session_context'?[profile]:
      loc.pathname==='/auth/v1/user'?actor:
      ['upt_is_admin','upt_current_is_owner','upt_can_manage_administration'].includes(key)?false:
      ['upt_chat_unread_total','upt_notification_badge_count'].includes(key)?0:
      key==='upt_my_portal_assignments'?[{portal:'promotion',role:'promoter',approved:true,revoked_at:null},{portal:'events',role:'event_responsible',approved:true,revoked_at:null}]:
      key==='upt_current_profile_completion'?[{required:true,completed:true}]:
      key==='upt_crew_directory'?[{id:actorId,full_name:profile.full_name,profile_photo_url:null}]:
      key==='chat_channels'?[channel,promo]:key==='messages'?[chatMessage,{...chatMessage,id:second,body:'My second synthetic chat message'}].map(msg=>({...msg,channel_id:loc.searchParams.get('channel_id')==='eq.'+promo.id?promo.id:channel.id})):[]
     if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
     return respond(200,json)
    })
    const page=await ctx.newPage()
    page.setDefaultTimeout(15000)
    const activate=target=>width===390?target.tap():target.click()
    const own=page.locator('[data-message-id="'+id+'"]')
    const secondMessage=page.locator('[data-message-id="'+second+'"]')
    const dialog=page.getByRole('dialog',{name:label,exact:true})
    for(const [path,room] of before?[['/chat',channel]]:[['/chat',channel],['/portals/promotion/chats',promo]]){
     const target=origin+path+'?channel='+room.id
     await evidence?.start(page)
     await page.goto(target,{waitUntil:'domcontentloaded'})
     failed=true
     await activate(own.getByRole('button',{name:label,exact:true}))
     if(before){
      await dialog.getByText('Nog niet gelezen',{exact:true}).waitFor()
      assert.ok(attempts>0)
      console.log('Reproduced HTTP 503 for read receipts rendered as not read')
      return
     }
     await dialog.getByText(error,{exact:true}).waitFor()
     assert.doesNotMatch(await dialog.textContent(),/PRIVATE/)
     const trigger=own.getByRole('button',{name:label,exact:true})
     const close=dialog.getByRole('button').first()
     assert.equal(await close.evaluate(el=>document.activeElement===el),true,'read dialog must receive keyboard focus')
     await page.keyboard.press('Tab')
     assert.equal(await dialog.getByRole('button',{name:retry,exact:true}).evaluate(el=>document.activeElement===el),true)
     await page.keyboard.press('Escape')
     await dialog.waitFor({state:'detached'})
     assert.equal(await trigger.evaluate(el=>document.activeElement===el),true,'Escape must restore the exact message button')
     await activate(trigger)
     await dialog.getByText(error,{exact:true}).waitFor()
     failed=false
     malformed=true
     await activate(dialog.getByRole('button',{name:retry,exact:true}))
     await dialog.getByText(error,{exact:true}).waitFor()
     assert.equal(await dialog.getByText(reader,{exact:true}).count(),0)
     malformed=false
     await activate(dialog.getByRole('button',{name:retry,exact:true}))
     await dialog.getByText(reader,{exact:true}).waitFor()
     await activate(dialog.getByRole('button').first())
     await dialog.waitFor({state:'detached'})
     slow=true
     const started=new Promise(resolve=>{firstStarted=resolve})
     await activate(own.getByRole('button',{name:label,exact:true}))
     await started
     await dialog.getByRole('status').waitFor()
     await activate(dialog.getByRole('button').first())
     slow=false
     await activate(secondMessage.getByRole('button',{name:label,exact:true}))
     await dialog.getByText(newerReader,{exact:true}).waitFor()
     releaseFirst?.()
     assert.equal(await dialog.getByText(reader,{exact:true}).count(),0)
     assert.equal(page.url(),target)
     await evidence?.finish(page)
     console.log('PASS chat receipt recovery and stale response isolation',path,locale,width)
    }
    assert.deepEqual(writes,[])
   }finally{await ctx.close()}
  }))
  if(before)break
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
