import {test} from 'node:test'
import assert from 'node:assert/strict'
import {MAIN_ORIGIN,MAIN_QA_DATABASE} from '../src/api/runtime-scope.ts'
import {forwardHostedBrowserRequest,hostedBrowserRoute} from './hosted-native-browser-transport.mjs'
test('canonical app requests go through the private binding, no fallback on failure',async()=>{
 const app=async req=>{
  assert.equal(req.url,MAIN_ORIGIN+'/api/auth/portal-login')
  assert.equal(req.headers.get('cookie'),'qa=owned')
  assert.equal(req.redirect,'manual')
  const h=new Headers({Location:MAIN_ORIGIN+'/'})
  h.append('Set-Cookie','a=one; Secure');h.append('Set-Cookie','b=two; Secure')
  return new Response(null,{status:303,headers:h})
 }
 const request=new Request(MAIN_ORIGIN+'/api/auth/portal-login',{method:'POST',headers:{Cookie:'qa=owned'},body:'fixture'})
 const r=await forwardHostedBrowserRequest(request,{privateApp:{fetch:app},fetchQa:()=>{throw Error('do not use network')}})
 assert.equal(r.status,303)
 assert.equal(r.headers['set-cookie'],'a=one; Secure\nb=two; Secure')
})
test('browser data goes only to fixed QA read endpoint without app cookies; unknown mutations and origins are denied',async()=>{
 for(const [url,method] of [[MAIN_ORIGIN+'/api/migration/actions','POST'],[MAIN_QA_DATABASE+'/rest/v1/rpc/other','POST'],
  [MAIN_QA_DATABASE+'/rest/v1/profiles','PATCH'],['https://example.net/private','GET']])assert.equal(hostedBrowserRoute(url,method),'deny')
 const req=new Request(MAIN_QA_DATABASE+'/rest/v1/rpc/upt_current_profile',{
  method:'POST',headers:{Cookie:'qa=owned',Authorization:'Bearer fixture-session'},body:'{}'})
 const response=await forwardHostedBrowserRequest(req,{fetchQa:async r=>{
  assert.equal(r.headers.get('cookie'),null);assert.equal(r.headers.get('authorization'),'Bearer fixture-session')
  assert.equal(r.redirect,'manual');return Response.json({ok:true})
 }})
 assert.equal(response.status,200)
})
