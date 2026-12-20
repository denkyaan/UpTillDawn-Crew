// Exact canonical Vite chat route using a signed-shaped loopback fixture; no real chat data.
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright'

const db='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,db,'DISPOSABLE_CI_DATABASE_REQUIRED')
const root=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)
const actorId='e14bc031-134c-4a81-a7b1-319cd46fbd37'
const actor={id:actorId,email:'qa@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const encode=o=>Buffer.from(JSON.stringify(o)).toString('base64url'), expires_at=Math.floor(Date.now()/1000)+3600
const session={access_token:encode({alg:'HS256'})+'.'+encode({sub:actorId,exp:expires_at,role:'authenticated',aal:'aal1'})+'.fixture',
 token_type:'bearer',refresh_token:'fixture-refresh',expires_at,expires_in:3600,user:actor}
const before=process.env.UPT_CHAT_SEND_BEFORE==='1'
const nilReceipt=process.env.UPT_CHAT_NIL_RECEIPT_ONLY==='1'
const photoDeadline=process.env.UPT_CHAT_PHOTO_DEADLINE_ONLY==='1'
const photoReceipt=photoDeadline||process.env.UPT_CHAT_PHOTO_RECEIPT_ONLY==='1'
const onlineDelivery=nilReceipt||process.env.UPT_CHAT_ONLINE_DELIVERY_ONLY==='1'
const overlap=process.env.UPT_CHAT_REPLAY_OVERLAP_ONLY==='1'
const blockedUpgrade=process.env.UPT_CHAT_BLOCKED_UPGRADE_ONLY==='1'
const locales=['nl','fr','en','de']
const sentStatus={nl:'Verzonden.',fr:'Envoyé.',en:'Sent.',de:'Gesendet.'}
const unavailableStatus={nl:'Bericht kon niet worden bewaard.',fr:'Le message n’a pas pu être enregistré.',en:'The message could not be saved.',de:'Die Nachricht konnte nicht gespeichert werden.'}
const queueStatus={nl:'Bericht staat in de wachtrij.',fr:'Le message est en file d’attente.',en:'Message is queued.',de:'Nachricht ist in der Warteschlange.'}
const channel={id:'f1800831-50e7-4af4-8e38-fe7e905b8ddb',kind:'organization',name:'Algemene chat evenementen',created_at:'2026-01-01T00:00:00Z'}
const promo={...channel,id:'f1800831-50e7-4af4-8e38-fe7e905b8ddd',name:'Algemene chat promotie'}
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
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const locale of locales){
  await Promise.all((before?[390]:[390,1280]).map(async width=>{
   const ctx=await browser.newContext({locale,serviceWorkers:'block',viewport:{width,height:844},isMobile:width===390,hasTouch:width===390})
   try{
    await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},
     {name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
    await ctx.routeWebSocket('**/*',ws=>ws.close())
    const writes=[],deliveries=[],uploads=[],photoChecks=[]
    let acceptDelivery=false
    const entered=Promise.withResolvers(),release=Promise.withResolvers()
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
    await ctx.route('**/*',async r=>{
     const loc=new URL(r.request().url()), method=r.request().method(), key=loc.pathname.split('/').at(-1)
     if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
     if(loc.origin!==db)return r.fulfill({status:404,json:{}})
     const respond=(status,json)=>r.fulfill({status,json,headers})
     if(method==='OPTIONS')return r.fulfill({status:204,headers})
     if(photoReceipt&&loc.pathname.startsWith('/storage/v1/object/chat-attachments/')){
      const path=loc.pathname.split('/object/')[1]
      uploads.push(path)
      if(photoDeadline&&uploads.length===1){entered.resolve();await release.promise;return respond(200,{Id:channel.id,Key:path})}
      return respond(200,acceptDelivery?{Id:channel.id,Key:path}:{Id:channel.id,Key:'chat-attachments/other.png'})
     }
     if(photoReceipt&&loc.pathname==='/storage/v1/object/list/chat-attachments')return respond(200,[])
     if(photoReceipt&&key==='upt_upload_scan_status'){
      photoChecks.push(r.request().postDataJSON())
      return respond(200,'missing')
     }
     if(photoReceipt&&key==='upt_send_chat_photo_message_operation_v2'){
      deliveries.push(r.request().postDataJSON())
      return respond(200,'98135eb5-4864-409f-90aa-1bb50c6c0451')
     }
     if((onlineDelivery||overlap)&&key==='upt_send_chat_message_operation_v2'){
      const input=r.request().postDataJSON()
      assert.equal(input.p_channel,channel.id)
      assert.match(input.p_operation,/^[a-f0-9-]{36}$/)
      deliveries.push([input.p_operation,input.p_body])
      if(overlap&&deliveries.length===1){entered.resolve();await release.promise}
      return acceptDelivery?respond(200,'98135eb5-4864-409f-90aa-1bb50c6c0451'):
       nilReceipt?respond(200,'00000000-0000-0000-0000-000000000000'):respond(503,{message:'fixture unavailable'})
     }
     if((method==='POST'&&!loc.pathname.includes('/rpc/'))||['PATCH','DELETE','PUT'].includes(method))writes.push(key)
     let json=key==='upt_current_session_context'?[profile]:
      loc.pathname==='/auth/v1/user'?actor:
      ['upt_is_admin','upt_current_is_owner','upt_can_manage_administration'].includes(key)?false:
      ['upt_chat_unread_total','upt_notification_badge_count'].includes(key)?0:
      key==='upt_my_portal_assignments'?[{portal:'promotion',role:'promoter',approved:true,revoked_at:null},{portal:'events',role:'event_responsible',approved:true,revoked_at:null}]:
      key==='upt_current_profile_completion'?[{required:true,completed:true}]:
      key==='upt_crew_directory'?[{id:actorId,full_name:profile.full_name,profile_photo_url:null}]:
      key==='chat_channels'?[channel,promo]:[]
     if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
     return respond(200,json)
    })
    const page=await ctx.newPage()
    page.setDefaultTimeout(15000)
    const target=origin+'/chat?channel='+channel.id
    if(!before)await page.addInitScript(()=>{
     const put=IDBObjectStore.prototype.put
     IDBObjectStore.prototype.put=function(...args){
      const response=put.apply(this,args)
      if(this.name==='operations'&&window.fixtureAbortChat){
       window.fixtureAbortChat=false
       queueMicrotask(()=>this.transaction.abort())
      }
      return response
     }
    })
    if(blockedUpgrade)await page.addInitScript(()=>{
     Object.defineProperty(navigator,'onLine',{configurable:true,value:false})
     window.fixtureQueueOldVersion=new Promise((resolve,reject)=>{
      const request=indexedDB.open('uptilldawn-operations',1)
      request.onerror=()=>reject(request.error)
      request.onupgradeneeded=()=>request.result.createObjectStore('operations',{keyPath:'id'})
      request.onsuccess=()=>{window.fixtureOldQueueHandle=request.result;resolve(true)}
     })
    })
    if(photoDeadline)await page.clock.install()
    await page.goto(target,{waitUntil:'domcontentloaded'})
    const compose=page.locator('section textarea[maxlength="4000"]')
    const message='Fixture queued harmless test message'
    await compose.waitFor()
    if(!before){
     await page.evaluate(()=>{
      const keys='uptilldawn-chat-draft:'
      const original=Storage.prototype
      for(const method of ['setItem','removeItem']){
       const stored=original[method]
       original[method]=function(key,...args){
        if(key.startsWith(keys))throw new DOMException('Fixture quota denied for chat drafts','QuotaExceededError')
        return stored.call(this,key,...args)
       }
      }
     })
    }
    await compose.fill(message)
    const switchChannel=async index=>{
     await page.locator('section > header button').first().click()
     await page.locator('section > header .z-40 button').filter({has:page.locator('span.truncate')}).nth(index).click()
    }
    if(!before){
     await switchChannel(1)
     assert.equal(await compose.inputValue(),'','another channel cannot see the previous draft')
     await compose.fill('Second channel draft')
     await switchChannel(0)
     assert.equal(await compose.inputValue(),message,'first channel keeps its own draft in this tab')
    }
    const read=(store='operations')=>page.evaluate(async store=>await new Promise((resolve,reject)=>{
     const request=indexedDB.open('uptilldawn-operations',2)
     request.onerror=()=>reject(request.error)
     request.onsuccess=()=>{
      const db=request.result
      if(!db.objectStoreNames.contains(store)){db.close();return resolve([])}
      const r=db.transaction(store).objectStore(store).getAll()
      r.onerror=()=>{db.close();reject(r.error)}
      r.onsuccess=()=>{db.close();resolve(r.result)}
     }
    }),store)
    if(photoReceipt){
     const send=page.locator('[data-action="chat-send"]')
     await page.locator('section input[type=file]').setInputFiles({name:'fixture.png',mimeType:'image/png',
      buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jf5sAAAAASUVORK5CYII=','base64')})
     await send.click()
     if(photoDeadline){
      let watchdog
      try{
       await Promise.race([entered.promise,new Promise((_,reject)=>{watchdog=setTimeout(()=>reject(Error('Fixture upload did not start')),12000)})])
       await page.clock.fastForward(13000)
       let retained
       for(let i=0;i<60&&!retained;i++){
        retained=(await read('uploads')).find(row=>row.attempts===1)
        if(!retained)await page.waitForTimeout(20)
       }
       assert.ok(retained,'timed-out upload must release the replay lock and remain queued')
       assert.equal(deliveries.length,0)
       const late=page.waitForResponse(response=>response.url().includes('/object/chat-attachments/'))
       release.resolve()
       await late
       await page.clock.fastForward(200)
       assert.equal(deliveries.length,0,'late storage success cannot send the message')
      }finally{clearTimeout(watchdog);release.resolve()}
     }
     await page.getByText(queueStatus[locale],{exact:true}).waitFor()
     const [pending]=await read('uploads')
     assert.ok(pending)
     assert.equal(await page.getByText(sentStatus[locale],{exact:true}).count(),0)
     assert.equal(deliveries.length,0)
     assert.deepEqual(uploads,['chat-attachments/'+pending.storagePath])
     assert.deepEqual(photoChecks,photoDeadline?[]:[{p_bucket:'chat-attachments',p_path:pending.storagePath}])
     acceptDelivery=true
     await page.evaluate(()=>window.dispatchEvent(new Event('online')))
     for(let i=0;i<120&&(await read('uploads')).length;i++)await page.waitForTimeout(25)
     assert.deepEqual(await read('uploads'),[])
     assert.deepEqual(uploads,Array(2).fill('chat-attachments/'+pending.storagePath))
     assert.deepEqual(deliveries.map(row=>[row.p_operation,row.p_channel,row.p_attachment_path]),[[pending.id,channel.id,pending.storagePath]])
     assert.deepEqual(writes,[])
     console.log(photoDeadline?'PASS timed-out photo preserves its operation and waits for explicit retry':'PASS photo receipt retry reuses the saved upload and never sends an unconfirmed file',locale,width)
     return
    }
    if(blockedUpgrade){
     assert.equal(await page.evaluate(()=>window.fixtureQueueOldVersion),true)
     const send=page.locator('[data-action="chat-send"]')
     await send.click()
     // These selectors measure actual behavior, not an exception timing:
     // the UI remains usable while the old IndexedDB handle is still open.
     await page.getByText(unavailableStatus[locale],{exact:true}).waitFor({timeout:5000})
     assert.equal(await compose.inputValue(),message)
     assert.equal(await page.getByText(queueStatus[locale],{exact:true}).count(),0)
     await page.evaluate(()=>window.fixtureOldQueueHandle.close())
     assert.deepEqual(await read(),[],'previous unconfirmed submission cannot replay when IndexedDB unblocks')
     await send.click()
     await page.getByText(queueStatus[locale],{exact:true}).waitFor()
     const [pending]=await read()
     assert.equal(pending.payload.body,message)
     assert.equal((await read()).length,1)
     assert.deepEqual(writes,[])
     console.log('PASS blocked offline storage keeps draft and only an explicit retry saves it',locale,width)
     return
    }
    if(overlap){
     const send=page.locator('[data-action="chat-send"]')
     await page.evaluate(()=>Object.defineProperty(navigator,'onLine',{configurable:true,value:false}))
     await send.click()
     await page.getByText(queueStatus[locale],{exact:true}).waitFor()
     const [pending]=await read()
     assert.equal(pending.payload.body,message)
     acceptDelivery=true
     await page.evaluate(()=>{Object.defineProperty(navigator,'onLine',{configurable:true,value:true});window.dispatchEvent(new Event('online'))})
     let clear
     try{await Promise.race([entered.promise,new Promise((_,reject)=>{clear=setTimeout(()=>reject(Error('RECONNECT_DID_NOT_DRAIN')),10000)})])}
     finally{clearTimeout(clear)}
     await compose.fill('Fixture stored during reconnect')
     try{
      await send.click()
      const queuedSecond=async()=>(await read()).some(op=>op.payload.body==='Fixture stored during reconnect')
      for(let i=0;i<80&&!(await queuedSecond());i++)await page.waitForTimeout(25)
      assert.equal(await queuedSecond(),true)
     }finally{release.resolve()}
     await page.getByText(sentStatus[locale],{exact:true}).waitFor()
     for(let i=0;i<40&&(await read()).length;i++)await page.waitForTimeout(25)
     assert.deepEqual(await read(),[])
     assert.equal(deliveries.length,2)
     assert.deepEqual(deliveries[0],[pending.id,message])
     assert.equal(deliveries[1][1],'Fixture stored during reconnect')
     assert.notEqual(deliveries[1][0],pending.id)
     assert.deepEqual(writes,[])
     console.log('PASS reconnect drains a second chat without refocus, replay or duplicate',locale,width)
     return
    }
    if(onlineDelivery){
     assert.equal(await page.evaluate(()=>navigator.onLine),true)
     const send=page.locator('[data-action="chat-send"]')
     await send.click()
     await page.getByText(queueStatus[locale],{exact:true}).waitFor()
     assert.equal(await page.getByText(sentStatus[locale],{exact:true}).count(),0)
     const [pending]=await read()
     assert.equal(pending.payload.body,message)
     assert.equal(await compose.inputValue(),'')
     assert.ok(deliveries.length>=1)
     assert.ok(deliveries.every(([id,body])=>id===pending.id&&body===message))
     acceptDelivery=true
     await compose.fill('Fixture subsequent message')
     await send.click()
     await page.getByText(sentStatus[locale],{exact:true}).waitFor()
     assert.ok(deliveries.filter(([,body])=>body===message).every(([id])=>id===pending.id))
     assert.ok(deliveries.some(([id,body])=>id!==pending.id&&body==='Fixture subsequent message'))
     assert.deepEqual(writes,[])
     console.log(nilReceipt?'PASS HTTP 200 without a usable chat receipt stays queued':
      'PASS online chat shows queued until confirmed, with stable operation ID',locale,width)
     return
    }
    await page.evaluate(()=>Object.defineProperty(navigator,'onLine',{configurable:true,value:false}))
    if(!before){
     await page.evaluate(()=>{window.fixtureAbortChat=true})
     const send=page.locator('[data-action="chat-send"]')
     await send.click()
     await page.waitForFunction(()=>window.fixtureAbortChat===false&&!document.querySelector('[data-action="chat-send"]').disabled)
     assert.equal(await compose.inputValue(),'Fixture queued harmless test message')
     assert.equal((await read()).length,0)
    }
    await compose.evaluate(el=>{el.form.requestSubmit();el.form.requestSubmit()})
    await compose.evaluate(async el=>{for(let i=0;i<60&&el.value;i++)await new Promise(r=>setTimeout(r,25))})
    assert.equal(await compose.inputValue(),'')
    const payloads=(await read()).filter(op=>op.type==='message'&&op.payload.body==='Fixture queued harmless test message')
    assert.equal(payloads.length,before?2:1)
    assert.equal(payloads[0].payload.channel_id,channel.id)
    if(!before){
     await page.getByText(queueStatus[locale],{exact:true}).waitFor()
     await switchChannel(1)
     assert.equal(await compose.inputValue(),'Second channel draft')
     await switchChannel(0)
     assert.equal(await compose.inputValue(),'','sent draft must not reappear after failed persistent removal')
    }
    if(!before){
     await page.evaluate(()=>{
      const marked=new WeakSet()
      const originalPut=IDBObjectStore.prototype.put
      IDBObjectStore.prototype.put=function(value,...args){
       if(window.fixtureHoldChat&&this.name==='operations'&&value?.type==='message')marked.add(this.transaction)
       return originalPut.call(this,value,...args)
      }
      const original=Object.getOwnPropertyDescriptor(IDBTransaction.prototype,'oncomplete')
      Object.defineProperty(IDBTransaction.prototype,'oncomplete',{...original,set(callback){
       return original.set.call(this,marked.has(this)?function(event){
        window.releaseFixtureSend=()=>{window.releaseFixtureSend=null;callback.call(this,event)}
       }:callback)
      }})
     })
     const delaySend=async body=>{
      await page.evaluate(()=>{window.fixtureHoldChat=true})
      await compose.fill(body)
      await page.locator('[data-action="chat-send"]').click()
      await page.waitForFunction(()=>typeof window.releaseFixtureSend==='function')
     }
     const release=async()=>{
      await page.evaluate(()=>{window.fixtureHoldChat=false;window.releaseFixtureSend()})
      await page.getByText(queueStatus[locale],{exact:true}).waitFor()
     }
     const sent='Earlier fixture message'
     const next='New draft while saving'
     await delaySend(sent)
     await compose.fill(next)
     const file=page.locator('section form input[type="file"]')
     await file.setInputFiles({name:'new-draft.txt',mimeType:'text/plain',buffer:Buffer.from('New unsent fixture attachment')})
     await release()
     assert.equal(await compose.inputValue(),next,'queue completion cannot erase new text')
     assert.equal(await page.getByText('new-draft.txt',{exact:true}).count(),1,'new attachment belongs to the next message')
     const fileChip=page.locator('div').filter({has:page.getByText('new-draft.txt',{exact:true})}).filter({has:page.locator('button[type="button"]')}).last()
     await fileChip.getByRole('button').click()
     assert.equal(await page.getByText('new-draft.txt',{exact:true}).count(),0)
     await delaySend(next)
     await compose.fill('Transient edit')
     await compose.fill(next)
     await release()
     assert.equal(await compose.inputValue(),next,'retyping exactly the previous text is still a new draft')
     assert.deepEqual((await read()).filter(op=>op.type==='message').map(op=>op.payload.body).sort(),[message,sent,next].sort())
    }
    assert.deepEqual(writes,[])
    console.log(before?'Reproduced synchronous double submission queueing the same chat message twice':'PASS chat queues one message on a synchronous double submission',locale,width)
   }finally{await ctx.close()}
  }))
  if(before)break
 }
}finally{await browser?.close();await new Promise(r=>server.close(r))}
