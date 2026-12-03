import {test} from 'node:test'
import assert from 'node:assert/strict'
import {MAIN_ORIGIN} from '../src/api/runtime-scope.ts'
import {localSignupCallback,localSignupMailbox} from './qa-local-signup-approval.mjs'
test('the disposable inbox exposes only the exact allowed signup callback',()=>{
 const token='x'.repeat(24)
 const href=origin=>'<a href="'+origin+'/auth/callback?token_hash='+token+'&amp;type=signup">Test</a>'
 const actual=localSignupCallback(href(MAIN_ORIGIN),MAIN_ORIGIN)
 assert.equal(actual?.origin,MAIN_ORIGIN)
 assert.equal(actual.searchParams.get('type'),'signup')
 assert.equal(localSignupCallback(href('https://external.test'),MAIN_ORIGIN),null)
 assert.equal(localSignupCallback(href(MAIN_ORIGIN).replace('type=signup','type=recovery'),MAIN_ORIGIN),null)
 assert.equal(localSignupCallback(href(MAIN_ORIGIN).replace('type=signup','type=signup&amp;next=/admin'),MAIN_ORIGIN),null)
})

test('Mailpit reads use the original transport only for scoped loopback GETs',async()=>{
 const calls=[]
 const inbox=localSignupMailbox(async (url,options)=>{
  calls.push([url.origin,url.pathname,options.method,options.redirect])
  return Response.json({messages:[]})
 })
 const search='/api/v1/search?query='+encodeURIComponent('to:local-signup-original-40000000-0000-4000-8000-000000000001@bots.uptilldawn.test')
 await inbox(search)
 await inbox('/api/v1/message/fixture-message')
 for(const path of ['https://outside.test'+search,'/api/v1/messages',search+'&extra=x','/api/v1/message/fixture-message?x=1'])
  await assert.rejects(inbox(path),{message:'SIGNUP_QA_MAIL_SCOPE'})
 assert.deepEqual(calls,[
  ['http://127.0.0.1:54324','/api/v1/search','GET','error'],
  ['http://127.0.0.1:54324','/api/v1/message/fixture-message','GET','error']
 ])
})
