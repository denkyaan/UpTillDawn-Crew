import {setTimeout as delay} from 'node:timers/promises'
import {MAIN_ORIGIN,MAIN_QA_DATABASE} from '../src/api/runtime-scope.ts'
import {readOperationIds} from './qa-local-offline-chat-browser.mjs'
import {hostedOwnedOfflineReplayGuard} from './hosted-offline-owned-replay-scope.mjs'
import {inspectHostedOfflineChat,readHostedOfflineReplay} from './hosted-offline-chat-fixture.mjs'

const rpcPath='/rest/v1/rpc/upt_send_chat_message_operation_v2'
const neverReadExtras=new Set(['/rest/v1/rpc/upt_crew_directory','/rest/v1/rpc/upt_private_chat_peers',
 '/rest/v1/rpc/upt_chat_channel_summaries','/rest/v1/rpc/upt_chat_unread_total'])
const fixtureTables=new Map([['/rest/v1/chat_channels','id'],['/rest/v1/chat_members','channel_id'],['/rest/v1/messages','channel_id']])
const check=(condition,step)=>{if(!condition)throw Error('HOSTED_OFFLINE_BROWSER_'+step)}
const stages=new Set(['CHECK_FIXTURE','SIGNED_CHANNEL','ROUTE_SETUP','CHAT_NAVIGATION','CHAT_COMPOSER','GO_OFFLINE',
 'OFFLINE_SUBMIT','READ_QUEUE','CHECK_NOT_SENT','RECONNECT','CHECK_PERSISTED','RECONNECT_AGAIN','CHECK_NO_DUPLICATE'])
export async function hostedOfflineBrowserStage(stage,operation){
 check(stages.has(stage),'UNKNOWN_STAGE')
 try{return await operation()}
 catch(error){
  if(/^HOSTED_OFFLINE_(?:BROWSER|FIXTURE)_[A-Z_]{1,60}$/.test(error?.message??''))throw error
  throw Error('HOSTED_OFFLINE_BROWSER_'+stage)
 }
}
const diagnostic=async(page,counts)=>{
 const flags=await page.evaluate(()=>({
  path:location.pathname==='/chat'?'chat':location.pathname.startsWith('/login')?'login':'other',
  shell:Boolean(document.querySelector('[data-app-shell-ready="true"]')),
  composer:Boolean(document.querySelector('textarea[maxlength="4000"]')),
  send:Boolean(document.querySelector('[data-action="chat-send"]')),
  appError:Boolean(document.querySelector('[data-app-error="true"]')),
  featureHidden:Boolean(document.querySelector('[data-feature-hidden="true"]')),
  loadingChat:Boolean([...document.querySelectorAll('[role="status"]')].some(row=>
   /Gesprekken laden|Loading conversations|Chargement des conversations|Gespräche werden geladen/.test(row.textContent??''))),
  emptyChat:Boolean(document.body?.textContent?.includes('Er zijn momenteel geen beschikbare chats.')),
  chatReadError:Boolean(document.body?.textContent?.includes('Gesprekken konden niet worden geladen.')),
  online:navigator.onLine
 })).catch(()=>({unavailable:true}))
 console.log('MAIN_PRIVATE_RUNNER_OFFLINE_DIAGNOSTIC '+JSON.stringify({...flags,...counts}))
}

// Render the actual chat page without querying unrelated channels, message
// history or directory details. Empty supplemental data is deliberate: this
// evidence concerns the one recipient-free channel and its real write only.
export function offlineChatScopedRead(raw,method,fixture){
 const url=new URL(raw)
 if(url.origin!==MAIN_QA_DATABASE||url.username||url.password||url.hash)return {kind:'deny'}
 if(method==='POST'&&neverReadExtras.has(url.pathname))return {kind:'empty'}
 const key=fixtureTables.get(url.pathname)
 if(method==='GET'&&key){
  url.searchParams.set(key,'eq.'+fixture.channel)
  return {kind:'read',url:url.href}
 }
 return {kind:'normal'}
}

export async function deliverOwnedChatRead({url,method,headers,token,anonKey,fixture,fetchImpl=fetch}){
 const scope=offlineChatScopedRead(url,method,fixture)
 if(scope.kind!=='read'||headers.get('authorization')!=='Bearer '+token||
    headers.get('apikey')!==anonKey||headers.get('cookie')||headers.get('origin')!==MAIN_ORIGIN)return null
 // Preserve the actual authenticated REST result without rewriting a
 // signed cross-origin request in Chromium.
 const safe=new Headers({Authorization:'Bearer '+token,apikey:anonKey})
 for(const name of ['accept','accept-profile','range','range-unit']){
  if(headers.has(name))safe.set(name,headers.get(name))
 }
 const response=await fetchImpl(scope.url,{method:'GET',headers:safe,redirect:'error',signal:AbortSignal.timeout(6000)})
 const path=new URL(scope.url).pathname
 const body=await response.text()
 let exactChannel=false
 if(path==='/rest/v1/chat_channels'&&response.ok){
  const found=JSON.parse(body)
  check(Array.isArray(found)&&found.length<=1&&(found.length===0||found[0]?.id===fixture.channel),'CHANNEL_READ_SHAPE')
  exactChannel=found.length===1
 }
 return {status:response.status,body,headers:{'Access-Control-Allow-Origin':MAIN_ORIGIN,'Vary':'Origin',
  'Content-Type':response.headers.get('content-type')||'application/json','Cache-Control':'private, no-store'},
  isChannelRead:path==='/rest/v1/chat_channels',exactChannel}
}

export async function proveHostedOfflineChat({context,page,token,anonKey,service,fixture}){
 check(anonKey?.startsWith('sb_publishable_'),'SIGNED_CHANNEL_KEY')
 const {createClient}=await import('@supabase/supabase-js')
 const own=createClient(MAIN_QA_DATABASE,anonKey,{global:{headers:{Authorization:'Bearer '+token},
  fetch:(input,init)=>fetch(input,{...init,redirect:'error',signal:AbortSignal.timeout(6000)})},
  auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}})
 const [membership,channel]=await hostedOfflineBrowserStage('SIGNED_CHANNEL',()=>Promise.all([
  own.rpc('upt_can_read_channel',{p_channel:fixture.channel}),
  own.from('chat_channels').select('id,name,kind').eq('id',fixture.channel).maybeSingle()
 ]))
 check(!membership.error&&membership.data===true,'SIGNED_CHANNEL_POLICY')
 check(!channel.error&&channel.data?.id===fixture.channel&&channel.data.kind==='private'&&
  channel.data.name==='Up Till Dawn · persoonlijk','SIGNED_CHANNEL_ROW')
 console.log('MAIN_PRIVATE_RUNNER_OFFLINE_STAGE SIGNED_OWN_CHANNEL_READ')
 const phase=hostedOfflineBrowserStage
 const noTrafficStart=await phase('CHECK_FIXTURE',()=>readHostedOfflineReplay(service,fixture))
 check(!noTrafficStart.message&&!noTrafficStart.op,'FIXTURE_NOT_EMPTY')
 const guard=hostedOwnedOfflineReplayGuard({
  actor:{id:fixture.actorId,role:'staff',owner:false},channel:fixture.channel,marker:fixture.marker,token,
  lookupChannel:id=>inspectHostedOfflineChat(service,fixture,id)
 })
 let accepted=0,denied=0,scopedChatReads=0
 const isReplay=url=>url.origin===MAIN_QA_DATABASE&&url.pathname===rpcPath
 const replay=async route=>{
  try{
   const r=route.request()
   if(r.method()==='OPTIONS')return route.fallback()
   if(r.redirectedFrom())return route.abort('blockedbyclient')
   const headers=new Headers(await r.allHeaders())
   if(headers.get('cookie')||headers.get('origin')!==MAIN_ORIGIN)return route.abort('blockedbyclient')
   const req=new Request(r.url(),{method:r.method(),headers,body:r.postDataBuffer()??undefined})
   if(!await guard.permits(req)){denied++;return route.abort('blockedbyclient')}
   accepted++
   await route.continue()
  }catch{await route.abort('failed').catch(()=>{})}
 }
 const isChatRead=url=>url.origin===MAIN_QA_DATABASE&&(fixtureTables.has(url.pathname)||neverReadExtras.has(url.pathname))
 const chatReads=async route=>{
  try{
   const r=route.request()
   if(r.method()==='OPTIONS')return route.fallback()
   const headers=new Headers(await r.allHeaders())
   if(r.redirectedFrom()||headers.get('authorization')!=='Bearer '+token||
      headers.get('cookie')||headers.get('origin')!==MAIN_ORIGIN)return route.abort('blockedbyclient')
   const scoped=offlineChatScopedRead(r.url(),r.method(),fixture)
   if(scoped.kind==='empty')return route.fulfill({status:200,contentType:'application/json',
    headers:{'Access-Control-Allow-Origin':MAIN_ORIGIN,'Vary':'Origin'},body:'[]'})
   if(scoped.kind==='read'){
    const delivered=await deliverOwnedChatRead({url:r.url(),method:r.method(),headers,token,anonKey,fixture})
    if(!delivered)return route.abort('blockedbyclient')
    const {isChannelRead,exactChannel,...response}=delivered
    scopedChatReads++
    if(isChannelRead)console.log('MAIN_PRIVATE_RUNNER_OFFLINE_BROWSER_CHANNEL '+JSON.stringify({status:response.status,exactChannel}))
    return route.fulfill(response)
   }
   return route.abort('blockedbyclient')
  }catch{await route.abort('failed').catch(()=>{})}
 }
 let chatStatus=0,queuedCount=0
 try{
  await phase('ROUTE_SETUP',async()=>{await context.route(isReplay,replay);await context.route(isChatRead,chatReads)})
  const open=await phase('CHAT_NAVIGATION',()=>page.goto(MAIN_ORIGIN+'/chat?private=1&channel='+fixture.channel,{waitUntil:'domcontentloaded',timeout:15000}))
  chatStatus=open?.status()??0
  check(chatStatus===200&&new URL(page.url()).pathname==='/chat','OPEN_CHAT')
  const input=page.locator('textarea[maxlength="4000"]')
  await phase('CHAT_COMPOSER',async()=>{
   try{await input.waitFor({state:'visible',timeout:7500})}
   catch{
    const personal=page.getByRole('button',{name:'Up Till Dawn · persoonlijk',exact:true})
    if(await personal.count()===1&&await personal.isVisible()){
     await personal.click({timeout:4000})
     await input.waitFor({state:'visible',timeout:7500})
    }else throw Error('HOSTED_OFFLINE_BROWSER_CHAT_COMPOSER')
   }
  })
  console.log('MAIN_PRIVATE_RUNNER_OFFLINE_STAGE CHAT_OPEN')
  await phase('GO_OFFLINE',()=>context.setOffline(true))
  check(await page.evaluate(()=>navigator.onLine)===false,'EXPECTED_OFFLINE')
  await phase('OFFLINE_SUBMIT',async()=>{
   await input.fill(fixture.marker,{timeout:8000})
   await page.locator('[data-action="chat-send"]').click({timeout:8000})
  })
  let queued=[]
  await phase('READ_QUEUE',async()=>{
   for(let i=0;i<35&&!queued.length;i++){
    queued=await readOperationIds(page,fixture.marker,fixture.channel)
    if(!queued.length)await delay(100)
   }
  })
  queuedCount=queued.length
  check(queued.length===1,'EXPECTED_ONE_QUEUE_ITEM')
  guard.bindQueuedOperation(queued[0])
  const unsent=await phase('CHECK_NOT_SENT',()=>readHostedOfflineReplay(service,fixture))
  check(!unsent.message&&!unsent.op&&accepted===0,'WRITE_WHILE_OFFLINE')
  console.log('MAIN_PRIVATE_RUNNER_OFFLINE_STAGE QUEUE_CONFIRMED')
  await phase('RECONNECT',()=>context.setOffline(false))
  const deadline=Date.now()+14000
  let persisted=false
  await phase('CHECK_PERSISTED',async()=>{
   while(Date.now()<deadline&&!persisted){
    const {message,op}=await readHostedOfflineReplay(service,fixture)
    persisted=Boolean(message&&op?.id===queued[0]&&op.result.id===message.id&&
     (await readOperationIds(page,fixture.marker,fixture.channel)).length===0)
    if(!persisted)await delay(400)
   }
  })
  check(persisted&&accepted>=1,'NO_SIGNED_REPLAY')
  console.log('MAIN_PRIVATE_RUNNER_OFFLINE_STAGE REPLAY_CONFIRMED')
  await phase('RECONNECT_AGAIN',async()=>{await context.setOffline(true);await context.setOffline(false)})
  await delay(1100)
  await phase('CHECK_NO_DUPLICATE',async()=>{
   const after=await readHostedOfflineReplay(service,fixture)
   check(after.message&&after.op?.id===queued[0]&&after.op.result.id===after.message.id&&
    (await readOperationIds(page,fixture.marker,fixture.channel)).length===0,'SECOND_RECONNECT')
  })
  return true
 }catch(error){
  await diagnostic(page,{chatStatus,queuedCount,accepted,denied,scopedChatReads})
  throw error
 }finally{
  await context.setOffline(false).catch(()=>{})
  await context.unroute(isReplay,replay).catch(()=>{})
  await context.unroute(isChatRead,chatReads).catch(()=>{})
 }
}
