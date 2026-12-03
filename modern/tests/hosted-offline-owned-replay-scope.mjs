import {MAIN_QA_DATABASE} from '../src/api/runtime-scope.ts'

const path='/rest/v1/rpc/upt_send_chat_message_operation_v2'
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const tokenPattern=/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/
const requiredKeys='p_body,p_channel,p_mention_ids,p_operation'
const explicitNullReplyKeys=requiredKeys+',p_reply_to'
export function hostedOfflineFixtureMarker(run,attempt){
 if(!/^\d{1,15}$/.test(run??'')||!/^\d{1,4}$/.test(attempt??''))throw Error('HOSTED_OFFLINE_FIXTURE_SCOPE')
 return 'Standalone offline Chat QA '+run+'-'+attempt
}
export function hostedOwnedOfflineReplayGuard({actor,peerId,channel,marker,token,lookupChannel}){
 if(!uuid.test(actor?.id??'')||actor.role!=='staff'||actor.owner!==false||!uuid.test(peerId??'')||
    peerId===actor.id||!uuid.test(channel??'')||
    !/^Standalone offline Chat QA \d{1,15}-\d{1,4}$/.test(marker??'')||
    typeof token!=='string'||token.length>8192||!tokenPattern.test(token)||
    typeof lookupChannel!=='function')throw Error('HOSTED_OFFLINE_FIXTURE_SCOPE')
 let observed=null
 const bindQueuedOperation=id=>{
  if(observed!==null||!uuid.test(id??''))throw Error('HOSTED_OFFLINE_OPERATION_SCOPE')
  observed=id
 }
 async function permits(request){
  const u=new URL(request.url)
  if(!observed||u.origin!==MAIN_QA_DATABASE||u.pathname!==path||u.search||u.hash||
     request.method!=='POST'||request.headers.get('authorization')!=='Bearer '+token||
     !/^application\/json(?:;|$)/i.test(request.headers.get('content-type')??''))return false
  let body
  try{
   const stream=request.clone().body?.getReader()
   if(!stream)return false
   const decoder=new TextDecoder('utf-8',{fatal:true})
   let value='',size=0
   try{
    for(;;){
     const result=await stream.read()
     if(result.done)break
     size+=result.value.byteLength
     if(size>768){void stream.cancel().catch(()=>{});return false}
     value+=decoder.decode(result.value,{stream:true})
    }
    value+=decoder.decode()
   }finally{stream.releaseLock()}
   body=JSON.parse(value)
   if(JSON.stringify(body)!==value)return false
  }catch{return false}
  // The actual queue sends undefined for no reply, which JSON omits.
  // PostgREST/SQL treat that exact absent key as the default NULL.
  if(!body||typeof body!=='object'||Array.isArray(body))return false
  const bodyKeys=Object.keys(body).sort().join(',')
  if((bodyKeys!==requiredKeys&&(bodyKeys!==explicitNullReplyKeys||body.p_reply_to!==null))||
    body.p_operation!==observed||body.p_channel!==channel||body.p_body!==marker||
    !Array.isArray(body.p_mention_ids)||body.p_mention_ids.length!==0)return false
  // Use a trusted runner-side exact channel+membership lookup. The browser
  // may submit only its own previously observed offline operation.
  const row=await lookupChannel(channel)
  return row?.id===channel&&row.kind==='private'&&row.name===null&&
    row.event_id===null&&row.workplace_id===null&&Array.isArray(row.members)&&
    row.members.length===2&&row.members.includes(actor.id)&&row.members.includes(peerId)
 }
 return Object.freeze({bindQueuedOperation,permits})
}
