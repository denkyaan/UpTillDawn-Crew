import {createHash} from 'node:crypto'
import {MAIN_QA_DATABASE} from '../src/api/runtime-scope.ts'
import {hostedOfflineFixtureMarker} from './hosted-offline-owned-replay-scope.mjs'
import {hostedStaffFixture} from './hosted-native-staff-fixture.mjs'

const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const check=(condition,step)=>{if(!condition)throw Error('HOSTED_OFFLINE_FIXTURE_'+step)}
export function hostedOfflineChatFixture({actor,peer,database,createdAt}){
 const canonical=hostedStaffFixture(actor?.run,actor?.attempt,actor?.sha,'staff')
 check(database===MAIN_QA_DATABASE&&actor?.portal==='staff'&&canonical.id===actor.id&&canonical.tag===actor.tag,'SCOPE')
 const canonicalPeer=hostedStaffFixture(actor.run,actor.attempt,actor.sha,'staff','offline-peer')
 check(peer?.purpose==='offline-peer'&&canonicalPeer.id===peer.id&&canonicalPeer.tag===peer.tag&&
  canonicalPeer.email===peer.email&&actor.id!==peer.id,'PEER_SCOPE')
 const date=new Date(createdAt)
 check(Number.isFinite(date.getTime())&&date.toISOString()===createdAt,'TIME')
 const bytes=createHash('sha256').update('upt-offline-channel:'+actor.tag).digest().subarray(0,16)
 bytes[6]=(bytes[6]&15)|64
 bytes[8]=(bytes[8]&63)|128
 const hex=bytes.toString('hex')
 const channel=[hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-')
 return Object.freeze({channel,actorId:actor.id,peerId:peer.id,marker:hostedOfflineFixtureMarker(actor.run,actor.attempt),createdAt})
}
const columns='id,kind,name,event_id,workplace_id,created_at'
const owned=(row,f)=>row?.id===f.channel&&row.kind==='private'&&row.name===null&&
 row.event_id===null&&row.workplace_id===null&&Date.parse(row.created_at)===Date.parse(f.createdAt)
const selectRows=async(query,step)=>{
 const {data,error}=await query
 check(!error&&Array.isArray(data),step)
 return data
}
const ownedMembers=(rows,f)=>new Set(rows.map(row=>row.user_id)).size===rows.length&&
 rows.length<=2&&rows.every(row=>row.user_id===f.actorId||row.user_id===f.peerId)
const readChannel=(service,f)=>selectRows(service.from('chat_channels').select(columns).eq('id',f.channel).limit(2),'CHANNEL_READ')
const readMembers=(service,f)=>selectRows(service.from('chat_members').select('user_id').eq('channel_id',f.channel).limit(3),'MEMBERS_READ')
export async function assertHostedOfflineChatAbsent(service,f){
 check((await readChannel(service,f)).length===0&&(await readMembers(service,f)).length===0,'CHANNEL_COLLISION')
}
export async function createHostedOfflineChat(service,f){
 // Caller independently proves absence before writing its cleanup receipt.
 await assertHostedOfflineChatAbsent(service,f)
 const channels=await selectRows(service.from('chat_channels').insert({
  id:f.channel,kind:'private',name:null,event_id:null,workplace_id:null,created_at:f.createdAt
 }).select(columns),'FIXTURE_CREATE')
 check(channels.length===1&&owned(channels[0],f),'FIXTURE_OWNERSHIP')
 const members=await selectRows(service.from('chat_members').insert([f.actorId,f.peerId].map(user_id=>({channel_id:f.channel,user_id}))).select('user_id'),'MEMBER_CREATE')
 check(members.length===2&&ownedMembers(members,f),'MEMBER_OWNERSHIP')
}
export async function inspectHostedOfflineChat(service,f,id){
 check(id===f.channel,'CHANNEL_SCOPE')
 const [channels,members]=await Promise.all([readChannel(service,f),readMembers(service,f)])
 check(channels.length===1&&owned(channels[0],f),'FIXTURE_OWNERSHIP')
 check(members.length===2&&ownedMembers(members,f),'MEMBER_OWNERSHIP')
 return {...channels[0],members:members.map(x=>x.user_id)}
}
const readMessages=(service,f)=>selectRows(service.from('messages')
 .select('id,user_id,sender_id,body,reply_to_message_id,mentioned_user_ids')
 .eq('channel_id',f.channel).limit(2),'MESSAGES_READ')
const readOps=(service,f)=>selectRows(service.from('offline_operation_records')
 .select('id,user_id,operation_type,status,payload,result')
 .eq('user_id',f.actorId).limit(2),'OPERATIONS_READ')
export async function readHostedOfflineReplay(service,f){
 const [messages,operations]=await Promise.all([readMessages(service,f),readOps(service,f)])
 check(messages.length<=1&&operations.length<=1,'UNEXPECTED_ROWS')
 const message=messages[0]??null,op=operations[0]??null
 if(message)check(uuid.test(message.id)&&message.user_id===f.actorId&&message.sender_id===f.actorId&&
  message.body===f.marker&&message.reply_to_message_id===null&&Array.isArray(message.mentioned_user_ids)&&
  message.mentioned_user_ids.length===0,'MESSAGE_OWNERSHIP')
 if(op)check(uuid.test(op.id)&&op.user_id===f.actorId&&op.operation_type==='chat_message_v2'&&
  op.status==='synced'&&op.payload?.channel_id===f.channel&&op.payload?.body===f.marker&&
  op.payload?.reply_to_message_id===null&&Array.isArray(op.payload?.mention_ids)&&
  op.payload.mention_ids.length===0&&uuid.test(op.result?.id??'')&&
  (!message||op.result.id===message.id),'OPERATION_OWNERSHIP')
 return {message,op}
}
export async function cleanHostedOfflineChat(service,f){
 const [channels,members,replay]=await Promise.all([
  readChannel(service,f),readMembers(service,f),readHostedOfflineReplay(service,f)
 ])
 check(channels.length<=1&&(!channels.length||owned(channels[0],f))&&
  ownedMembers(members,f),'CLEANUP_SCOPE')
 if(replay.op){
  const removed=await selectRows(service.from('offline_operation_records').delete()
   .eq('id',replay.op.id).eq('user_id',f.actorId).eq('operation_type','chat_message_v2')
   .eq('payload->>channel_id',f.channel).eq('payload->>body',f.marker).select('id'),'REMOVE_OPERATION')
  check(removed.length===1&&removed[0].id===replay.op.id,'REMOVE_OPERATION')
 }
 if(replay.message){
  const removed=await selectRows(service.from('messages').delete().eq('id',replay.message.id)
   .eq('channel_id',f.channel).eq('sender_id',f.actorId).eq('body',f.marker).select('id'),'REMOVE_MESSAGE')
  check(removed.length===1&&removed[0].id===replay.message.id,'REMOVE_MESSAGE')
 }
 for(const member of members){
  const removed=await selectRows(service.from('chat_members').delete()
   .eq('channel_id',f.channel).eq('user_id',member.user_id).select('user_id'),'REMOVE_MEMBER')
  check(removed.length===1&&removed[0].user_id===member.user_id,'REMOVE_MEMBER')
 }
 if(channels.length){
  const removed=await selectRows(service.from('chat_channels').delete().eq('id',f.channel)
   .eq('kind','private').is('name',null).eq('created_at',f.createdAt).select('id'),'REMOVE_CHANNEL')
  check(removed.length===1&&removed[0].id===f.channel,'REMOVE_CHANNEL')
 }
 await assertHostedOfflineChatAbsent(service,f)
 const left=await readHostedOfflineReplay(service,f)
 check(!left.message&&!left.op,'CLEANUP_UNVERIFIED')
}
