import {requestTimeoutMs} from './request-timeout-policy.ts'

const channelUuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
type Reply={data:unknown;error:unknown}
export type LoadPrivateChat=(signal:AbortSignal)=>PromiseLike<Reply>

/** Open only the confirmed channel. A late reply must not move this view. */
export async function resolvePrivateChatRequest(load:LoadPrivateChat,parent:AbortSignal,timeout=requestTimeoutMs('interactive')){
 const controller=new AbortController()
 const cancel=()=>controller.abort()
 if(parent.aborted)throw Error('Chat request stopped')
 parent.addEventListener('abort',cancel,{once:true})
 const timer=setTimeout(cancel,timeout)
 const stopped=new Promise<never>((_,reject)=>controller.signal.addEventListener('abort',()=>reject(Error('Chat request stopped')),{once:true}))
 try{
  const result=await Promise.race([
   Promise.resolve().then(()=>{if(controller.signal.aborted)throw Error('Chat request stopped');return load(controller.signal)}),
   stopped,
  ])
  if(controller.signal.aborted||result.error||typeof result.data!=='string'||!channelUuid.test(result.data))throw Error('Private chat unavailable')
  return result.data
 }finally{
  clearTimeout(timer)
  parent.removeEventListener('abort',cancel)
 }
}
