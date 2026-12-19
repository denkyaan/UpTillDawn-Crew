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
