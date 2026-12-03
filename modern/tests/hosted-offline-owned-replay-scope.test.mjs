import test from 'node:test'
import assert from 'node:assert/strict'
import {MAIN_QA_DATABASE} from '../src/api/runtime-scope.ts'
import {hostedOfflineFixtureMarker,hostedOwnedOfflineReplayGuard} from './hosted-offline-owned-replay-scope.mjs'
const actor={id:'40000000-0000-4000-8000-000000000001',role:'staff',owner:false}
const channel='40000000-0000-4000-8000-000000000002',operation='40000000-0000-4000-8000-000000000003'
const marker=hostedOfflineFixtureMarker('123456','1'),token='synthetic.cookie.for-test'
const peerId='40000000-0000-4000-8000-000000000004'
const options={actor,peerId,channel,marker,token}
const body={p_operation:operation,p_channel:channel,p_body:marker,p_reply_to:null,p_mention_ids:[]}
const endpoint=MAIN_QA_DATABASE+'/rest/v1/rpc/upt_send_chat_message_operation_v2'
const request=(payload=body,{url=endpoint,auth=token}={})=>new Request(url,{
 method:'POST',headers:{Authorization:'Bearer '+auth,'Content-Type':'application/json'},body:JSON.stringify(payload)})
const known={id:channel,kind:'private',name:null,event_id:null,workplace_id:null,members:[actor.id,peerId]}
test('permits only the browser-observed own operation in the verified synthetic two-account private chat',async()=>{
 const gate=hostedOwnedOfflineReplayGuard({...options,lookupChannel:async id=>{assert.equal(id,channel);return known}})
 assert.equal(await gate.permits(request()),false)
 gate.bindQueuedOperation(operation)
 assert.equal(await gate.permits(request()),true)
 // Browser queue uses undefined, so the real SDK's JSON has no reply key.
 const replayWithoutReply={...body,p_reply_to:undefined}
 assert.equal(await gate.permits(request(replayWithoutReply)),true)
 for(const required of ['p_operation','p_channel','p_body','p_mention_ids'])
  assert.equal(await gate.permits(request({...replayWithoutReply,[required]:undefined})),false)
 assert.equal(await gate.permits(request({...replayWithoutReply,extra:null})),false)
 for(const x of [{p_operation:channel},{p_channel:operation},{p_body:'other text'},
  {p_reply_to:operation},{p_mention_ids:[actor.id]},{unexpected:true},{p_body:'x'.repeat(800)}])
  assert.equal(await gate.permits(request({...body,...x})),false)
 assert.equal(await gate.permits(request(body,{auth:'some.other.session'})),false)
 assert.equal(await gate.permits(request(body,{url:endpoint+'?other=1'})),false)
 assert.throws(()=>gate.bindQueuedOperation(operation),/OPERATION_SCOPE/)
})
test('refuses any wrong or additional member, account owner, non-staff or malformed marker',async()=>{
 for(const patch of [{members:[actor.id,operation]},{members:[actor.id]},{members:[actor.id,peerId,operation]},{members:[actor.id,actor.id]},{members:[operation]},{kind:'organization'},{event_id:operation},{name:'Up Till Dawn · persoonlijk'}]){
  const gate=hostedOwnedOfflineReplayGuard({...options,lookupChannel:async()=>({...known,...patch})})
  gate.bindQueuedOperation(operation)
  assert.equal(await gate.permits(request()),false)
 }
 for(const patch of [{actor:{...actor,owner:true}},{actor:{...actor,role:'admin'}},{marker:'not-a-fixture'},{peerId:actor.id}])
  assert.throws(()=>hostedOwnedOfflineReplayGuard({...options,...patch,lookupChannel:async()=>known}),/FIXTURE_SCOPE/)
})
