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

export async function proveHostedOfflineChat({context,page,token,service,fixture}){
 const noTrafficStart=await readHostedOfflineReplay(service,fixture)
 check(!noTrafficStart.message&&!noTrafficStart.op,'FIXTURE_NOT_EMPTY')
 const guard=hostedOwnedOfflineReplayGuard({
  actor:{id:fixture.actorId,role:'staff',owner:false},channel:fixture.channel,marker:fixture.marker,token,
  lookupChannel:id=>inspectHostedOfflineChat(service,fixture,id)
 })
 let accepted=0
 const isReplay=url=>url.origin===MAIN_QA_DATABASE&&url.pathname===rpcPath
 const replay=async route=>{
  try{
   const r=route.request()
   if(r.method()==='OPTIONS')return route.fallback()
   if(r.redirectedFrom())return route.abort('blockedbyclient')
   const headers=new Headers(await r.allHeaders())
   if(headers.get('cookie')||headers.get('origin')!==MAIN_ORIGIN)return route.abort('blockedbyclient')
   const req=new Request(r.url(),{method:r.method(),headers,body:r.postDataBuffer()??undefined})
   if(!await guard.permits(req))return route.abort('blockedbyclient')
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
   if(scoped.kind==='read')return route.continue({url:scoped.url})
   return route.abort('blockedbyclient')
  }catch{await route.abort('failed').catch(()=>{})}
 }
 await context.route(isReplay,replay)
 await context.route(isChatRead,chatReads)
 try{
  const open=await page.goto(MAIN_ORIGIN+'/chat?channel='+fixture.channel,{waitUntil:'domcontentloaded',timeout:15000})
  check(open?.status()===200&&new URL(page.url()).pathname==='/chat','OPEN_CHAT')
  const input=page.locator('textarea[maxlength="4000"]')
  await input.waitFor({state:'visible',timeout:15000})
  await context.setOffline(true)
  check(await page.evaluate(()=>navigator.onLine)===false,'EXPECTED_OFFLINE')
  await input.fill(fixture.marker)
  await page.locator('[data-action="chat-send"]').click()
  let queued=[]
  for(let i=0;i<35&&!queued.length;i++){
   queued=await readOperationIds(page,fixture.marker,fixture.channel)
   if(!queued.length)await delay(100)
  }
  check(queued.length===1,'EXPECTED_ONE_QUEUE_ITEM')
  guard.bindQueuedOperation(queued[0])
  const unsent=await readHostedOfflineReplay(service,fixture)
  check(!unsent.message&&!unsent.op&&accepted===0,'WRITE_WHILE_OFFLINE')
  await context.setOffline(false)
  const deadline=Date.now()+14000
  let persisted=false
  while(Date.now()<deadline&&!persisted){
   const {message,op}=await readHostedOfflineReplay(service,fixture)
   persisted=Boolean(message&&op?.id===queued[0]&&op.result.id===message.id&&
    (await readOperationIds(page,fixture.marker,fixture.channel)).length===0)
   if(!persisted)await delay(400)
  }
  check(persisted&&accepted>=1,'NO_SIGNED_REPLAY')
  await context.setOffline(true)
  await context.setOffline(false)
  await delay(1100)
  const after=await readHostedOfflineReplay(service,fixture)
  check(after.message&&after.op?.id===queued[0]&&after.op.result.id===after.message.id&&
   (await readOperationIds(page,fixture.marker,fixture.channel)).length===0,'SECOND_RECONNECT')
  return true
 }finally{
  await context.setOffline(false)
  await context.unroute(isReplay,replay)
  await context.unroute(isChatRead,chatReads)
 }
}
