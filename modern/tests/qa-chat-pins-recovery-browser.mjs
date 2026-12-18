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
 nl:['Vastgepind','Vastpinnen','Bericht vastgepind.','Geen vastgepinde berichten.','Vastgepinde berichten konden niet worden geladen.','Pinwijziging niet bevestigd.','Opnieuw controleren','Pin verwijderen'],
 fr:['Épinglé','Épingler','Message épinglé.','Aucun message épinglé.','Impossible de charger les messages épinglés.','Modification de l’épinglage non confirmée.','Vérifier à nouveau','Désépingler'],
 en:['Pinned','Pin','Message pinned.','No pinned messages.','Pinned messages could not be loaded.','Pin change not confirmed.','Check again','Unpin'],
 de:['Angeheftet','Anheften','Nachricht angepinnt.','Keine angehefteten Nachrichten.','Angeheftete Nachrichten konnten nicht geladen werden.','Änderung der Anheftung nicht bestätigt.','Erneut prüfen','Lösen'],
}
const messageId='9373516b-b8ab-4d80-8c43-65d63575afe2'
const channel={id:'f1800831-50e7-4af4-8e38-fe7e905b8ddb',kind:'event',name:'Algemene chat evenementen',created_at:'2026-01-01T00:00:00Z'}
const otherChannel={...channel,id:'452c0727-2e60-4860-87a2-9448a924c588',name:'Fixture second channel'}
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
 root:resolve(import.meta.dirname,'../..'),dist:root,origin,fixture:'chat-pins-recovery',allSources:true,
}):null
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [locale,[pins,pin,success,empty,listError,actionError,recheck,remove]] of Object.entries(wording)){
  await Promise.all([390,1280].map(async width=>{
   const ctx=await browser.newContext({locale,serviceWorkers:'block',viewport:{width,height:844},isMobile:width===390,hasTouch:width===390})
   try{
    await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},
     {name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
    await ctx.routeWebSocket('**/*',ws=>ws.close())
    let pinReads=0, pinRead='failed'
    const query=[]
    const writes=[]
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
    await ctx.route('**/*',async r=>{
     const loc=new URL(r.request().url()), method=r.request().method(), key=loc.pathname.split('/').at(-1)
     if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
     if(loc.origin!==db)return r.fulfill({status:404,json:{}})
     const respond=(status,json)=>r.fulfill({status,json,headers})
     if(method==='OPTIONS')return r.fulfill({status:204,headers})
     if(key==='upt_chat_channel_summaries')return respond(200,[{channel_id:channel.id,unread_count:0,mention_count:0,mute_mode:'mentions',can_pin:true,pinned_count:0}])
     if(key==='messages')return respond(200,[{id:messageId,channel_id:channel.id,body:'Fixture pin target',sender_id:actorId,created_at:'2026-12-10T08:00:00Z',mentioned_user_ids:[]}])
     if(key==='upt_chat_pins'){
      pinReads++
      if(pinRead==='failed')return respond(503,{message:'fixture pins unavailable'})
      if(pinRead==='malformed')return respond(200,[{message_id:messageId,body:'Incomplete pin'}])
      return respond(200,pinRead==='empty'?[]:[{message_id:messageId,body:'Fixture pin target',pinned_at:'2026-12-10T08:01:00Z',pinned_by:actorId,sender_id:actorId,message_created_at:'2026-12-10T08:00:00Z'}])
     }
     if(key==='upt_toggle_chat_pin'){
      query.push(r.request().postDataJSON())
      return respond(200,null)
     }
     if((method==='POST'&&!loc.pathname.includes('/rpc/'))||['PATCH','DELETE','PUT'].includes(method))writes.push(key)
     let json=key==='upt_current_session_context'?[profile]:
      loc.pathname==='/auth/v1/user'?actor:
      ['upt_is_admin','upt_current_is_owner','upt_can_manage_administration'].includes(key)?false:
      ['upt_chat_unread_total','upt_notification_badge_count'].includes(key)?0:
      key==='upt_current_profile_completion'?[{required:true,completed:true}]:
      key==='upt_crew_directory'?[{id:actorId,full_name:profile.full_name}]:
      key==='chat_channels'?[channel,otherChannel]:[]
     if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
     return respond(200,json)
    })
    const page=await ctx.newPage()
    page.setDefaultTimeout(15000)
    await page.clock.install()
    const target=origin+'/chat?channel='+channel.id
    await evidence?.start(page)
    await page.goto(target,{waitUntil:'domcontentloaded'})
    const activate=element=>width===390?element.tap():element.click()
    const list=page.getByRole('button',{name:pins,exact:true})
    const action=page.getByRole('button',{name:pin,exact:true})
    const retry=page.getByRole('button',{name:recheck,exact:true})
    await action.waitFor()
    await activate(list)
    await page.getByText(listError,{exact:true}).waitFor()
    assert.equal(await page.getByText(empty,{exact:true}).count(),0)
    assert.equal(await action.isDisabled(),true)
    assert.ok(pinReads>0)
    pinRead='malformed'
    await activate(retry)
    await page.getByText(listError,{exact:true}).waitFor()
    assert.equal(await page.getByText(empty,{exact:true}).count(),0)
    pinRead='empty'
    await activate(retry)
    await page.getByText(empty,{exact:true}).waitFor()
    assert.equal(await action.isEnabled(),true)
    pinRead='failed'
    await activate(action)
    await page.getByText(actionError,{exact:true}).waitFor()
    assert.equal(await action.isDisabled(),true)
    assert.equal(await page.getByText(empty,{exact:true}).count(),0)
    assert.equal(await page.getByText(success,{exact:true}).count(),0)
    assert.deepEqual(query,[{p_message:messageId,p_pinned:true}])
    pinRead='confirmed'
    await activate(retry)
    await page.getByText(success,{exact:true}).waitFor()
    await page.getByRole('button',{name:remove,exact:true}).waitFor()
    assert.deepEqual(query,[{p_message:messageId,p_pinned:true}])
    assert.equal(page.url(),target)
    assert.deepEqual(writes,[])
    await evidence?.finish(page)
    console.log('PASS pin outage and exact confirmation without replay',locale,width)
   }finally{await ctx.close()}
  }))
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
