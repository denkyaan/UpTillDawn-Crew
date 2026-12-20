import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const source=new URL('../src/compat/account-action-transport.ts',import.meta.url).href
const deadline=new URL('../../lib/request-deadline.ts',import.meta.url).href
const hook=registerHooks({resolve(id,context,next){
 if(context.parentURL===source&&id==='@/lib/request-deadline')return {url:deadline,shortCircuit:true}
 return next(id,context)
}})
const {postAccountAction}=await import(source)
hook.deregister()

function fixture(t,reply){
 const window=Object.getOwnPropertyDescriptor(globalThis,'window'),fetch=globalThis.fetch
 Object.defineProperty(globalThis,'window',{configurable:true,value:{location:{origin:'https://test.example.invalid'}}})
 const calls=[]
 globalThis.fetch=async (path,options)=>{
  calls.push({path,...options})
  return reply()
 }
 t.after(()=>{
  globalThis.fetch=fetch
  if(window)Object.defineProperty(globalThis,'window',window)
  else delete globalThis.window
 })
 return calls
}

test('account transport posts exactly once with intact fields and the current callback origin',async t=>{
 const receipt={success:true,message:'Confirmed'}
 const calls=fixture(t,()=>Response.json(receipt))
 const form=new FormData()
 form.append('email','member@example.invalid')
 form.append('preference','one')
 form.append('preference','two')
 form.append('_action','outdated form action')
 form.append('_callback_origin','https://previous.example.invalid')
 assert.deepEqual(await postAccountAction('resendVerificationEmail',form),receipt)
 assert.equal(calls.length,1)
 const {path,method,credentials,cache,headers,body,signal}=calls[0]
 assert.deepEqual({path,method,credentials,cache,headers},{path:'/api/auth/account-action',method:'POST',credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json'}})
 assert.deepEqual([...body],[['email','member@example.invalid'],['preference','one'],['preference','two'],['_action','resendVerificationEmail'],['_callback_origin','https://test.example.invalid']])
 assert.equal(form.get('_action'),'outdated form action')
 assert.equal(signal.aborted,false)
})

test('account transport preserves a confirmed business rejection',async t=>{
 const receipt={error:'Try later',code:'rate_limited'}
 const calls=fixture(t,()=>Response.json(receipt))
 assert.deepEqual(await postAccountAction('forgotPassword',new FormData()),receipt)
 assert.equal(calls.length,1)
})

for(const [name,response,error] of [
 ['unavailable',()=>new Response(null,{status:503}),'AUTH_TRANSPORT_UNAVAILABLE'],
 ['missing',()=>Response.json(null),'AUTH_RESULT_UNCONFIRMED'],
 ['empty',()=>Response.json({error:''}),'AUTH_RESULT_UNCONFIRMED'],
 ['not explicitly successful',()=>Response.json({success:'true'}),'AUTH_RESULT_UNCONFIRMED'],
 ['not a boolean failure',()=>Response.json({success:'false',error:'Uncertain'}),'AUTH_RESULT_UNCONFIRMED'],
 ['malformed failure on success',()=>Response.json({success:true,error:{message:'No receipt'}}),'AUTH_RESULT_UNCONFIRMED'],
 ['contradictory',()=>Response.json({success:true,error:'Sign-out not confirmed'}),'AUTH_RESULT_UNCONFIRMED'],
]){
 test('account transport rejects an unconfirmed receipt: '+name,async t=>{
  const calls=fixture(t,response)
  await assert.rejects(postAccountAction('signOut',new FormData()),{message:error})
  assert.equal(calls.length,1)
 })
}

test('signup only confirms the two documented follow-up screens',async t=>{
 let receipt
 const calls=fixture(t,()=>Response.json(receipt))
 for(const redirectTo of [undefined,null,'/login','//unapproved.example.invalid','/verify-email?next=/admin']){
  receipt={success:true,redirectTo}
  await assert.rejects(postAccountAction('signUp',new FormData()),{message:'AUTH_RESULT_UNCONFIRMED'})
 }
 for(const redirectTo of ['/verify-email','/pending-approval']){
  receipt={success:true,redirectTo}
  assert.deepEqual(await postAccountAction('signUp',new FormData()),receipt)
 }
 assert.equal(calls.length,7)
})

test('account transport times out during response parsing and never replays',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 let parsing,release
 const entered=new Promise(resolve=>{parsing=resolve})
 const late=new Promise(resolve=>{release=resolve})
 const calls=fixture(t,()=>({ok:true,json(){parsing();return late}}))
 const result=postAccountAction('updatePassword',new FormData())
 const rejection=assert.rejects(result,{name:'TimeoutError'})
 await entered
 t.mock.timers.tick(12_000)
 await rejection
 assert.equal(calls[0].signal.aborted,true)
 release({success:true})
 await new Promise(resolve=>setImmediate(resolve))
 assert.equal(calls.length,1)
})
