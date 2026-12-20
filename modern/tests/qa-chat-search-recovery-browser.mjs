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
 nl:['Zoeken in chat','Zoek','Zoeken…','Zoek in chat…','Zoeken mislukt.','Geen zoekresultaten.'],
 fr:['Rechercher dans le chat','Rechercher','Recherche…','Rechercher dans le chat…','La recherche a échoué.','Aucun résultat.'],
 en:['Search chat','Search','Searching…','Search in chat…','Search failed.','No search results.'],
 de:['Chat durchsuchen','Suchen','Suche…','Im Chat suchen…','Suche fehlgeschlagen.','Keine Suchergebnisse.'],
}
const pinCopy={nl:'Vastgepind',fr:'Épinglé',en:'Pinned',de:'Angeheftet'}
const switchCopy={nl:'Tik om van chat te wisselen',fr:'Touchez pour changer de conversation',en:'Tap to switch chat',de:'Tippen, um den Chat zu wechseln'}
const channelCopy={nl:"Algemene chat evenementen",fr:"Chat général événements",en:"General events chat",de:"Allgemeiner Event-Chat"}
const channel={id:'f1800831-50e7-4af4-8e38-fe7e905b8ddb',kind:'organization',name:'Algemene chat evenementen',created_at:'2026-01-01T00:00:00Z'}
const foundId='4ac8b6a2-467d-4c73-b18e-000000000001'
const found={id:foundId,channel_id:channel.id,body:'Recovered search fixture',created_at:'2026-12-10T08:00:00Z',sender_id:actorId,content:{},moderated_at:null}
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
 root:resolve(import.meta.dirname,'../..'),dist:root,origin,fixture:'chat-search-recovery',allSources:true,
}):null
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [locale,[open,search,loading,placeholder,failed,empty]] of Object.entries(wording)){
  await Promise.all([390,1280].map(async width=>{
   const ctx=await browser.newContext({locale,serviceWorkers:'block',viewport:{width,height:844},isMobile:width===390,hasTouch:width===390})
   try{
    await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},
     {name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
    await ctx.routeWebSocket('**/*',ws=>ws.close())
    let reads=0, response='stalled'
    const query=[]
    const writes=[]
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
    await ctx.route('**/*',async r=>{
     const loc=new URL(r.request().url()), method=r.request().method(), key=loc.pathname.split('/').at(-1)
     if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
     if(loc.origin!==db)return r.fulfill({status:404,json:{}})
     const respond=(status,json)=>r.fulfill({status,json,headers})
     if(method==='OPTIONS')return r.fulfill({status:204,headers})
     if(key==='upt_search_chat_messages'){
      reads++
      query.push(r.request().postDataJSON())
      if(response==='stalled')return
      if(response==='unavailable')return respond(503,{message:'fixture private error details'})
      if(response==='malformed')return respond(200,{items:[]})
      if(response==='incomplete')return respond(200,[{id:'incomplete',body:'Not a confirmed result'}])
      if(response==='empty')return respond(200,[])
      return respond(200,[found])
     }
     if(key==='upt_chat_pins')return respond(200,[{message_id:foundId,body:found.body,pinned_at:found.created_at,
      pinned_by:actorId,sender_id:actorId,message_created_at:found.created_at}])
     if((method==='POST'&&!loc.pathname.includes('/rpc/'))||['PATCH','DELETE','PUT'].includes(method))writes.push(key)
     let json=key==='upt_current_session_context'?[profile]:
      loc.pathname==='/auth/v1/user'?actor:
      ['upt_is_admin','upt_current_is_owner','upt_can_manage_administration'].includes(key)?false:
      ['upt_chat_unread_total','upt_notification_badge_count'].includes(key)?0:
      key==='upt_current_profile_completion'?[{required:true,completed:true}]:
      key==='upt_crew_directory'?[{id:actorId,full_name:profile.full_name}]:
      key==='chat_channels'?[channel,otherChannel]:
      key==='messages'&&loc.searchParams.get('id')==='eq.'+foundId&&loc.searchParams.get('channel_id')==='eq.'+channel.id?[{...found,content:null,moderated_at:null}]:[]
     if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
     return respond(200,json)
    })
    const page=await ctx.newPage()
    page.setDefaultTimeout(15000)
    await page.clock.install()
    const target=origin+'/chat?channel='+channel.id
    await evidence?.start(page)
    await page.goto(target,{waitUntil:'domcontentloaded'})
    const toggle=page.getByRole('button',{name:open,exact:true})
    const button=page.getByRole('button',{name:search,exact:true})
    const input=page.getByPlaceholder(placeholder,{exact:true})
    const activate=element=>width===390?element.tap():element.click()
    const assertReads=async expected=>{
     for(let i=0;i<80&&reads<expected;i++)await new Promise(r=>setTimeout(r,50))
     assert.equal(reads,expected)
    }
    await activate(toggle)
    assert.equal(await page.getByText(empty,{exact:true}).count(),0)
    await input.fill('fixture kept')
    await activate(button)
    await page.getByRole('button',{name:loading,exact:true}).waitFor()
    await assertReads(1)
    await page.clock.fastForward(9000)
    const error=page.getByText(failed,{exact:true})
    await error.waitFor()
    assert.equal(await button.isEnabled(),true)
    assert.equal(await input.inputValue(),'fixture kept')
    assert.equal(await page.getByText(empty,{exact:true}).count(),0)
    assert.equal(reads,1)
    for(const unsuccessful of ['unavailable','malformed','incomplete']){
     response=unsuccessful
     await activate(button)
     await error.waitFor()
     assert.equal(await page.getByText(empty,{exact:true}).count(),0)
    }
    response='healthy'
    await activate(button)
    await page.getByRole('button',{name:/Recovered search fixture/}).waitFor()
    await assertReads(5)
    assert.equal(await error.count(),0)
    await input.fill('nothing here')
    assert.equal(await page.getByRole('button',{name:/Recovered search fixture/}).count(),0)
    response='empty'
    await activate(button)
    await page.getByText(empty,{exact:true}).waitFor()
    await assertReads(6)
    response='stalled'
    await activate(button)
    await assertReads(7)
    await activate(toggle)
    await activate(toggle)
    assert.equal(await button.isEnabled(),true)
    await page.clock.fastForward(9000)
    assert.equal(await error.count(),0,'closed search cannot reappear as an asynchronous error')
    await activate(button)
    await assertReads(8)
    await activate(page.getByRole('button',{name:new RegExp(switchCopy[locale])}))
    await activate(page.getByRole('button',{name:new RegExp(otherChannel.name)}))
    await activate(toggle)
    assert.equal(await button.isEnabled(),true)
    await page.clock.fastForward(9000)
    assert.equal(await error.count(),0,'previous channel cannot report a stale error')
    response='empty'
    await activate(button)
    await page.getByText(empty,{exact:true}).waitFor()
    await assertReads(9)
    await activate(page.getByRole('button',{name:new RegExp(switchCopy[locale])}))
    await activate(page.getByRole('button',{name:new RegExp(channelCopy[locale])}))
    await activate(toggle)
    await input.fill('open a result')
    response='healthy'
    await activate(button)
    const result=page.getByRole('button',{name:/Recovered search fixture/})
    await result.waitFor()
    if(width===390)await result.tap()
    else{await result.focus();await page.keyboard.press('Enter')}
    const focused=page.locator('[data-chat-focused-message]')
    await focused.waitFor()
    await page.waitForFunction(()=>document.querySelector('[data-chat-focused-message]')===document.activeElement)
    assert.match(await focused.textContent(),/Recovered search fixture/)
    await activate(focused.getByRole('button'))
    await focused.waitFor({state:'detached'})
    assert.equal(await toggle.evaluate(el=>el===document.activeElement),true,'closing a result returns focus to the search control')
    const pins=page.getByRole('button',{name:pinCopy[locale],exact:true})
    await activate(pins)
    await activate(result)
    await focused.waitFor()
    await activate(focused.getByRole('button'))
    await focused.waitFor({state:'detached'})
    assert.equal(await pins.evaluate(el=>el===document.activeElement),true,'closing a pinned message returns focus to the pins control')
    await assertReads(10)
    assert.deepEqual(query.map(row=>[row.p_channel,row.p_query]),Array.from({length:10},(_,i)=>[i===8?otherChannel.id:channel.id,i<5?'fixture kept':i===9?'open a result':'nothing here']))
    assert.equal(page.url(),target)
    assert.deepEqual(writes,[])
    await evidence?.finish(page)
    console.log('PASS chat search stays scoped and retryable; only confirmed empty says no results',locale,width)
   }finally{await ctx.close()}
  }))
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
