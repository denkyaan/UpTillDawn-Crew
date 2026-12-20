import test from 'node:test'
import assert from 'node:assert/strict'
import {encode} from '../lib/migration/wire.ts'
import {megaOperationsResponse} from '../modern/src/api/native-mega-operations-actions.ts'

const person='d4500000-0000-4000-8000-000000000001'
const notice='d4500000-0000-4000-8000-000000000002'
const action='lib/actions/uptilldawn.ts#markAllNotificationsRead'
const root='https://inbox.fixture.invalid'
const one={confirmation:'yes',notification_action:'dismiss_one',notification_id:notice}
const complete=data=>({data,error:null})

function fixture(write){
 const calls=[],transports=[]
 const db={
  auth:{getUser:async()=>complete({user:{id:person}})},
  rpc(name,args){
   if(name==='upt_current_session_context')return Promise.resolve(complete([
    {id:person,role:'staff',effective_role:'staff',approved:true,account_blocked:false,is_owner:false},
   ]))
   assert.equal(name,'upt_manage_own_notification_inbox')
   calls.push(args)
   return {
    retry(value){assert.equal(value,false);return this},
    abortSignal(signal){transports.push(signal);return write(signal)},
   }
  },
 }
 return {db,calls,transports}
}

function submit(f,fields,signal){
 const form=new FormData(),body=new FormData()
 for(const [key,value] of Object.entries(fields??{}))form.set(key==='confirmation'?'confirm':key,value)
 body.set('_id',action)
 body.set('_args',JSON.stringify(encode(fields===undefined?[]:[form],body)))
 return megaOperationsResponse(new Request(root+'/api/migration/actions',{method:'POST',
  headers:{origin:root,'sec-fetch-site':'same-origin','accept-language':'en'},body,signal,
 }),f.db,action)
}

test('personal inbox refreshes for exact signed read/dismiss totals and nothing is automatically replayed',async()=>{
 for(const [fields,count,args] of [
  [undefined,0,{p_action:'read_all'}],
  [{},3,{p_action:'read_all'}],
  [{notification_action:'dismiss_all',confirm:'yes'},12,{p_action:'dismiss_all'}],
  [one,0,{p_action:'dismiss_one',p_notification:notice}],
  [one,1,{p_action:'dismiss_one',p_notification:notice}],
 ]){
  const f=fixture(async()=>complete(count))
  const result=await submit(f,fields)
  assert.equal(result.status,200)
  const data=await result.json()
  assert.equal(data.refresh,true)
  assert.deepEqual(f.calls,[args])
  assert.equal(f.transports.length,1)
  assert.ok(f.transports[0] instanceof AbortSignal)
 }
})

test('personal inbox reports rejection versus unconfirmed or impossible dismissal counts without refreshing',async()=>{
 for(const [receipt,status,code] of [
  [{data:0,error:{message:'Change rejected'}},422,'action_failed'],
  [null,503,'notification_inbox_write_unconfirmed'],
  [complete(2),503,'notification_inbox_write_unconfirmed'],
  [complete(-1),503,'notification_inbox_write_unconfirmed'],
  [complete('1'),503,'notification_inbox_write_unconfirmed'],
  [complete(0.5),503,'notification_inbox_write_unconfirmed'],
  [complete(2_147_483_648),503,'notification_inbox_write_unconfirmed'],
  [{data:1,error:[]},503,'notification_inbox_write_unconfirmed'],
 ]){
  const f=fixture(async()=>receipt)
  const result=await submit(f,one)
  assert.equal(result.status,status)
  assert.equal(result.headers.get('cache-control'),'private, no-store')
  const data=await result.json()
  assert.equal(data.code,code)
  assert.equal(data.refresh,undefined)
  if(status===503)assert.match(data.error,/Check your inbox before trying again/)
  assert.deepEqual(f.calls,[{p_action:'dismiss_one',p_notification:notice}])
 }
 const f=fixture(()=>assert.fail('an unconfirmed form is not written'))
 const invalid=await submit(f,{notification_action:'dismiss_one',notification_id:notice})
 assert.equal(invalid.status,422)
 assert.deepEqual(f.calls,[])
})

test('closing a personal inbox cancels only the in-flight response; a fresh explicit action can still confirm absence',async()=>{
 const entered=Promise.withResolvers(),reply=Promise.withResolvers()
 const f=fixture(signal=>{entered.resolve(signal);return reply.promise})
 const close=new AbortController()
 const pending=submit(f,one,close.signal)
 const signal=await entered.promise
 close.abort()
 const interrupted=await pending
 assert.equal(signal.aborted,true)
 assert.equal(interrupted.status,503)
 assert.equal((await interrupted.json()).code,'notification_inbox_write_unconfirmed')
 reply.resolve(complete(1))
 assert.equal(f.calls.length,1)
 const retry=fixture(async()=>complete(0))
 const result=await submit(retry,one)
 assert.equal(result.status,200)
 assert.equal((await result.json()).refresh,true)
 assert.deepEqual(retry.calls,f.calls)
})
