import {test} from 'node:test'
import assert from 'node:assert/strict'
import {inertWorkerSource,provePrivateBindingTransport,remoteFixtureConfig} from '../scripts/main-private-binding-proof.mjs'

const load=async version=>(await import('data:text/javascript,'+encodeURIComponent(inertWorkerSource(version)))).default
const localBinding=worker=>({fetch:(url,options)=>worker.fetch(new Request(url,options))})

test('remote bridge is restricted to one exact run-bound fixture with no public routes',()=>{
 const f=remoteFixtureConfig('utd-private-zero-12345-2')
 assert.deepEqual(f.services,[{binding:'DISPOSABLE',service:'utd-private-zero-12345-2',remote:true}])
 assert.equal(f.preview_urls,false);assert.equal(f.workers_dev,false);assert.deepEqual(f.routes,[])
 for(const target of ['uptilldawn-main','uptilldawn-production','utd-private-zero-12345-2-extra','utd-private-zero-12345-2\n'])
  assert.throws(()=>remoteFixtureConfig(target),/PRIVATE_BINDING_FIXTURE_NAME/)
})

test('exact canonical URL, real form body, manual redirect and independent cookies are all required',async()=>{
 const b=await load('b')
 assert.deepEqual(await provePrivateBindingTransport(localBinding(b)),{
  canonicalOriginPreserved:true,postBodyPreserved:true,manualRedirectPreserved:true,distinctHostOnlyCookies:true})
 const fakeRedirect={fetch:()=>new Response(null,{status:303,headers:{Location:'https://example.com/login','x-uptilldawn-private-fixture':'b'}})}
 await assert.rejects(provePrivateBindingTransport(fakeRedirect),/PRIVATE_BINDING_HOSTED_FIXTURE_REDIRECT/)
 const oneCookie={fetch:async(url,options)=>{
  const response=await localBinding(b).fetch(url,options)
  const headers=new Headers(response.headers);headers.delete('set-cookie')
  headers.set('set-cookie',response.headers.getSetCookie().join(', '))
  return new Response(null,{status:303,headers})
 }}
 await assert.rejects(provePrivateBindingTransport(oneCookie),/PRIVATE_BINDING_DISTINCT_HOST_ONLY_COOKIES/)
 await assert.rejects(provePrivateBindingTransport(localBinding(await load('a'))),/PRIVATE_BINDING_HOSTED_FIXTURE_REDIRECT/)
 await assert.rejects(provePrivateBindingTransport({fetch:(url,opts)=>localBinding(b).fetch(url,{...opts,body:'different'})}),/PRIVATE_BINDING_HOSTED_FIXTURE_REDIRECT/)
})

test('safe diagnostics distinguish a modified form body from a missing response marker',async()=>{
 const b=await load('b'),reports=[]
 await assert.rejects(provePrivateBindingTransport({fetch:(url,opts)=>localBinding(b).fetch(url,{...opts,body:'different'})},r=>reports.push(r)),/HOSTED_FIXTURE_REDIRECT/)
 assert.deepEqual(reports,[{status:404,fixtureReason:'body',expectedVersion:true,exactLocation:false,cookieCount:0,redirectFollowed:false}])
})
