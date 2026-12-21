import test from 'node:test'
import assert from 'node:assert/strict'
import {staffRegisterRequest} from '../../lib/venue/staff-register-request.ts'

const origin='https://crew.example.invalid'
const prefix='/api/uptilldawn/staff-register'
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0')
const scope={station:'bar',eventId:id(1),workplaceId:id(2),workSessionId:id(3)}
const ref={...scope,requestId:id(4)}
function desk(overrides={}){
 const backend={
  async discover(){return scope},
  catalogue:assert.fail,checkout:assert.fail,receipt:assert.fail,
  ...overrides,
 }
 const handle=staffRegisterRequest({origin,prefix,async authorize(){return backend}})
 return (name,{query,body,contentType='application/json'}={})=>handle(new Request(
  origin+prefix+'/'+name+(query?'?'+new URLSearchParams(query):''),
  body===undefined?undefined:{method:'POST',headers:{Origin:origin,'Content-Type':contentType},body:JSON.stringify(body)},
 ))
}

test('older cashier adapters without photo, totals or closure reflect unavailable features without disrupting the active desk',async()=>{
 const call=desk()
 for(const response of [
  await call('shift-summary',{query:scope}),
  await call('tile-photo',{query:{...scope,tileId:id(6)}}),
  await call('close-unbooked',{body:{ref,tenderClear:true}}),
 ]){
  assert.equal(response.status,404)
  assert.deepEqual(await response.json(),{status:'unavailable'})
 }
 assert.deepEqual(await (await call('active-register')).json(),scope)
})

test('interrupted receipt lookup never looks like a confirmed absence',async()=>{
 let outcome=null
 const call=desk({async receipt(asked){assert.deepEqual(asked,ref);return outcome}})
 for(const unreadable of [null,undefined,[]]){
  outcome=unreadable
  const response=await call('receipt',{query:ref})
  assert.equal(response.status,503)
  assert.deepEqual(await response.json(),{status:'unavailable'})
 }
 outcome={status:'absent'}
 assert.deepEqual(await (await call('receipt',{query:ref})).json(),{status:'absent'})
})

test('cashier closure submitted as an empty receipt stays unrecorded',async()=>{
 let closures=0
 const call=desk({async closeUnbooked(asked,confirmed){
  assert.deepEqual(asked,ref)
  assert.equal(confirmed,true)
  closures++
  return {status:'closed-unbooked',closure:{...ref,status:'closed-unbooked'}}
 }})
 assert.equal((await call('close-unbooked',{body:null})).status,400)
 assert.equal(closures,0)
 const response=await call('close-unbooked',{body:{ref,tenderClear:true},contentType:'application/json; charset=utf-8'})
 assert.deepEqual(await response.json(),{status:'closed-unbooked',closure:{...ref,status:'closed-unbooked'}})
 assert.equal(closures,1)
})
