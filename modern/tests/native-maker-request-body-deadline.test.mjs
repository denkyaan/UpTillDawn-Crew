import test from 'node:test'
import assert from 'node:assert/strict'
import {nativeMakerBusinessResponse} from '../src/api/native-maker-business-writes.ts'
import {makerRequestBody,makerError} from '../src/api/native-maker-execution-guard.ts'

const origin='https://fixture.invalid'
const request=(body,{signal,contentType='application/json'}={})=>new Request(origin+'/api/maker',{method:'POST',body,duplex:'half',
 headers:{Origin:origin,'Sec-Fetch-Site':'same-origin','Content-Type':contentType},signal})

test('native Maker reads only completely received JSON and identifies incomplete transport',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 assert.deepEqual(await makerRequestBody(request('{"enabled":true}')),{enabled:true})
 const bad=[{request:request('{}',{contentType:'text/plain'}),status:415},
  {request:request('broken'),status:400},{request:request('{"large":"abcdef"}'),limit:8,status:413}]
 for(const fixture of bad){
  const response=makerError(await makerRequestBody(fixture.request,fixture.limit).catch(e=>e))
  assert.equal(response.status,fixture.status)
 }
 const controller=new AbortController()
 let cancelled=0
 const stream=new ReadableStream({start(c){c.enqueue(new TextEncoder().encode('{"enabled":'))},cancel(){cancelled++}})
 const result=makerRequestBody(request(stream,{signal:controller.signal})).catch(e=>e)
 await Promise.resolve()
 controller.abort()
 assert.equal(makerError(await result).status,408)
 assert.equal(cancelled,1)
})

test('an interrupted Maker automation submission never reads rules or starts a mutation',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 let cancelled=0
 const calls=[]
 const db={rpc(name){calls.push(name);return Promise.resolve({data:true,error:null})},
  from(){assert.fail('Incomplete body must not load the selected operation')}}
 const stream=new ReadableStream({start(c){c.enqueue(new TextEncoder().encode('{"automation_key":'))},cancel(){cancelled++}})
 const pending=nativeMakerBusinessResponse(db,request(stream),'uptilldawn-god-session=fixture',
  {SUPABASE_URL:'https://npbjrtiolqperdgljnhi.supabase.co'},'automation')
 for(let i=0;i<20&&!stream.locked;i++)await Promise.resolve()
 assert.equal(stream.locked,true)
 t.mock.timers.tick(8000)
 const result=await pending
 assert.equal(result.status,408)
 assert.equal(result.headers.get('cache-control'),'no-store')
 assert.deepEqual(calls,['upt_god_session_valid','upt_current_is_owner'])
 assert.equal(cancelled,1)
})
