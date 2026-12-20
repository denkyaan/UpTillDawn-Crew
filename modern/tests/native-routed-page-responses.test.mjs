import test from 'node:test'
import assert from 'node:assert/strict'
import app from '../src/api/worker.ts'
import {MAIN_ORIGIN,MAIN_QA_DATABASE} from '../src/api/runtime-scope.ts'

const artist='/portals/administration/modules/artists/513a0800-0000-4000-8000-000000000002'
const options={SUPABASE_URL:MAIN_QA_DATABASE,SUPABASE_ANON_KEY:'sb_publishable_page_fixture',UPT_MIGRATION_NATIVE_AUTH_ENABLED:'true',UPT_MIGRATION_RUNTIME_TARGET:'main-standalone',UPT_MIGRATION_ALLOW_WRITES:'false'}
const routed=(path,env=options,method='GET')=>app.request(new Request(MAIN_ORIGIN+path,{method}),{},env)

for(const path of [artist,artist+'/agreement']){
 test('a direct '+(path.endsWith('/agreement')?'artist agreement':'artist booking')+' link reloads the same Administration page',async()=>{
  const assetReads=[]
  const response=await routed(path+'?from=staff', {...options,ASSETS:{fetch(request){
   assetReads.push([request.url,request.headers.get('accept')])
   return new Response('<div id="root"></div>',{headers:{'content-type':'text/html'}})
  }}})
  assert.equal(response.status,200)
  assert.equal(response.headers.get('location'),null)
  assert.equal(await response.text(),'<div id="root"></div>')
  assert.deepEqual(assetReads,[[MAIN_ORIGIN+'/index.html','text/html']])
 })
}

test('direct artist detail without a static build returns an error, not another portal',async()=>{
 const response=await routed(artist)
 assert.equal(response.status,404)
 assert.equal(response.headers.get('location'),null)
 assert.deepEqual(await response.json(),{error:'not_found'})
})

test('non-page requests do not receive the Administration UI shell',async()=>{
 const response=await routed(artist,{...options,ASSETS:{fetch(){throw Error('The SPA must not answer non-page requests')}}},'POST')
 assert.equal(response.status,404)
 assert.deepEqual(await response.json(),{error:'not_found'})
})

for(const documentType of ['print','archive']){
 test('a direct '+documentType+' link still requires sign-in instead of opening the public shell',async()=>{
  const path=artist+'/agreement/'+documentType+'/513a0800-0000-4000-8000-000000000003'
  const response=await routed(path,{...options,ASSETS:{fetch(){throw Error('Private documents must bypass the static shell')}}})
  assert.equal(response.status,307)
  assert.equal(response.headers.get('location'),'/login')
  assert.equal(response.headers.get('cache-control'),'private, no-store')
 })
}

test('redirect-free Worker APIs keep expired workspaces retryable without opening providers or public pages',async t=>{
 const network=t.mock.method(globalThis,'fetch',()=>assert.fail('Signed-out forms must not contact a backend'))
 const assets={fetch:()=>assert.fail('Signed-out private routes must not return a public page')}
 const env={...options,ASSETS:assets,UPT_MIGRATION_ALLOW_WRITES:'true',UPT_MIGRATION_SCANNING_ENABLED:'true',
  UPT_MIGRATION_OAUTH_ENABLED:'true'}
 for(const [method,path,result] of [
  ['GET','/api/geocode/autocomplete?q=Leuven',{error:'Aanmelden vereist.'}],
  ['GET','/api/facebook-event',{error:'Aanmelden vereist.'}],
  ['POST','/api/admin-assistant',{error:'Aanmelden vereist.'}],
  ['POST','/api/error-reports',{error:'Aanmelden vereist.'}],
  ['GET','/api/error-reports',{error:'Aanmelden vereist.'}],
  ['GET','/api/administration/integrations/ponto',{error:'access_denied'}],
  ['POST','/api/administration/integrations/ponto',{error:'access_denied'}],
  ['POST','/api/admin/provider-connection-check',{status:'unavailable',error:'unauthorized'}],
  ['POST','/api/administration/integrations',{error:'forbidden'}],
  ['DELETE','/api/administration/integrations',{error:'forbidden'}],
  ['GET','/api/administration/integrations/oauth/sumup/start',{error:'forbidden'}],
  ['GET','/api/administration/integrations/oauth/peppol/callback',{error:'forbidden'}],
  ['POST','/api/weeztix/scan',{ok:false,code:'unauthorized'}],
 ]){
  const response=await routed(path,env,method)
  assert.equal(response.status,401,path)
  assert.equal(response.headers.get('location'),null,path)
  assert.equal(response.headers.get('cache-control'),'private, no-store',path)
  assert.deepEqual(await response.json(),result,path)
 }
 assert.equal(network.mock.callCount(),0)
})
