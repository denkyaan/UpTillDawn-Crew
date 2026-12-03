import test from 'node:test'
import assert from 'node:assert/strict'
import {MAIN_QA_DATABASE} from '../src/api/runtime-scope.ts'
import {hostedStaffFixture} from './hosted-native-staff-fixture.mjs'
import {hostedOfflineChatFixture,cleanHostedOfflineChat,inspectHostedOfflineChat,readHostedOfflineReplay} from './hosted-offline-chat-fixture.mjs'
import {offlineChatScopedRead} from './hosted-offline-chat-browser.mjs'
const actor=hostedStaffFixture('123456','1','a'.repeat(40),'staff')
const peer=hostedStaffFixture(actor.run,actor.attempt,actor.sha,'staff','offline-peer')
const f=hostedOfflineChatFixture({actor,peer,database:MAIN_QA_DATABASE,createdAt:'2026-12-03T13:00:00.000Z'})
const msg='50000000-0000-4000-8000-000000000001',op='50000000-0000-4000-8000-000000000002'
function service(extra=false){
 const tables={
  chat_channels:[{id:f.channel,kind:'private',name:null,event_id:null,workplace_id:null,created_at:f.createdAt}],
  chat_members:[{channel_id:f.channel,user_id:actor.id},{channel_id:f.channel,user_id:peer.id},...(extra?[{channel_id:f.channel,user_id:msg}]:[])],
  messages:[{id:msg,channel_id:f.channel,user_id:actor.id,sender_id:actor.id,body:f.marker,
   reply_to_message_id:null,mentioned_user_ids:[]}],
  offline_operation_records:[{id:op,user_id:actor.id,status:'synced',operation_type:'chat_message_v2',
   payload:{channel_id:f.channel,body:f.marker,reply_to_message_id:null,mention_ids:[]},result:{id:msg}}]
 }
 const deleted=[]
 return {deleted,from(table){
  const filters=[]
  let remove=false
  const query={
   eq(key,value){filters.push(row=>key.endsWith('->>channel_id')?row.payload.channel_id===value:
    key.endsWith('->>body')?row.payload.body===value:row[key]===value);return query},
   is(key,value){return query.eq(key,value)},limit(){return query},select(){return query},delete(){remove=true;return query},
   then(resolve){const data=tables[table].filter(row=>filters.every(filter=>filter(row)))
    if(remove){deleted.push(table);tables[table]=tables[table].filter(row=>!data.includes(row))}
    return resolve({data,error:null})}
  }
  return query
 }}
}
test('only exact owned Staff channel on exact QA, and dependency order is safe',async()=>{
 assert.throws(()=>hostedOfflineChatFixture({actor:{...actor,id:msg},peer,database:MAIN_QA_DATABASE,createdAt:f.createdAt}),/SCOPE/)
 assert.throws(()=>hostedOfflineChatFixture({actor,peer,database:'https://outside.invalid',createdAt:f.createdAt}),/SCOPE/)
 assert.throws(()=>hostedOfflineChatFixture({actor,peer:actor,database:MAIN_QA_DATABASE,createdAt:f.createdAt}),/PEER_SCOPE/)
 assert.throws(()=>hostedOfflineChatFixture({actor,peer:{...peer,email:'unrelated@example.invalid'},database:MAIN_QA_DATABASE,createdAt:f.createdAt}),/PEER_SCOPE/)
 assert.throws(()=>hostedStaffFixture(actor.run,actor.attempt,actor.sha,'administration','offline-peer'),/PURPOSE/)
 const db=service()
 assert.deepEqual((await inspectHostedOfflineChat(db,f,f.channel)).members,[actor.id,peer.id])
 assert.equal((await readHostedOfflineReplay(db,f)).op.id,op)
 await cleanHostedOfflineChat(db,f)
 assert.deepEqual(db.deleted,['offline_operation_records','messages','chat_members','chat_members','chat_channels'])
 await cleanHostedOfflineChat(db,f)
 assert.equal(db.deleted.length,5)
 const contaminated=service(true)
 await assert.rejects(cleanHostedOfflineChat(contaminated,f),/CLEANUP_SCOPE/)
 assert.deepEqual(contaminated.deleted,[])
})
test('actual chat loader only queries its own synthetic channel, no unrelated directory',()=>{
 const a=offlineChatScopedRead(MAIN_QA_DATABASE+'/rest/v1/chat_channels?select=*','GET',f)
 assert.equal(a.kind,'read')
 assert.equal(new URL(a.url).searchParams.get('id'),'eq.'+f.channel)
 assert.equal(offlineChatScopedRead(MAIN_QA_DATABASE+'/rest/v1/rpc/upt_crew_directory','POST',f).kind,'empty')
 assert.equal(offlineChatScopedRead('https://outside.invalid/rest/v1/chat_channels','GET',f).kind,'deny')
})

test('browser timeouts use fixed stages and never include a signed request',async()=>{
 const {hostedOfflineBrowserStage:stage}=await import('./hosted-offline-chat-browser.mjs')
 await assert.rejects(stage('CHAT_COMPOSER',()=>{throw Error('private body and session')}),/HOSTED_OFFLINE_BROWSER_CHAT_COMPOSER/)
 await assert.rejects(stage('CHECK_PERSISTED',()=>{throw Error('HOSTED_OFFLINE_FIXTURE_MESSAGE_OWNERSHIP')}),/HOSTED_OFFLINE_FIXTURE_MESSAGE_OWNERSHIP/)
 await assert.rejects(stage('unknown',()=>{}),/UNKNOWN_STAGE/)
})

test('browser gets only its real scoped chat read using the exact session and no cookies',async()=>{
 const {deliverOwnedChatRead}=await import('./hosted-offline-chat-browser.mjs')
 const token='sub.synthetic.chat',anonKey='publishable-fixture'
 const headers=new Headers({Authorization:'Bearer '+token,apikey:anonKey,Origin:'https://uptilldawn-main.uptilldawn.workers.dev'})
 const input={url:MAIN_QA_DATABASE+'/rest/v1/chat_channels?select=id',method:'GET',headers,token,anonKey,fixture:f}
 let calls=0
 const fetchImpl=async(url,args)=>{
  calls++
  assert.equal(new URL(url).searchParams.get('id'),'eq.'+f.channel)
  assert.equal(args.method,'GET')
  assert.equal(args.redirect,'error')
  assert.equal(args.headers.get('authorization'),'Bearer '+token)
  assert.equal(args.headers.has('cookie'),false)
  return Response.json([{id:f.channel}])
 }
 const result=await deliverOwnedChatRead({...input,fetchImpl})
 assert.equal(result.exactChannel,true)
 assert.equal(JSON.parse(result.body)[0].id,f.channel)
 assert.equal(await deliverOwnedChatRead({...input,method:'POST',fetchImpl}),null)
 const wrong=new Headers(headers);wrong.set('Cookie','not-forwarded')
 assert.equal(await deliverOwnedChatRead({...input,headers:wrong,fetchImpl}),null)
 assert.equal(calls,1)
 await assert.rejects(deliverOwnedChatRead({...input,fetchImpl:async()=>Response.json([{id:actor.id}])}),/CHANNEL_READ_SHAPE/)
})
