import test from 'node:test'
import assert from 'node:assert/strict'
import {MAIN_QA_DATABASE,PRODUCTION_DATABASE} from '../src/api/runtime-scope.ts'
import {writableMainReleaseProfile,disposableMainRegisterProfile,staffOnlyMainTrialDryRunProfile} from '../scripts/main-writable-release-profile.mjs'
import {mainDrawerReleaseRequested,assertMainDrawerSchema} from '../scripts/main-ordinary-drawer-release.mjs'

test('drawer feature is opt-in in the exact Main profile, never inherited by a fixture',async()=>{
 for(const profile of [writableMainReleaseProfile(),disposableMainRegisterProfile(),staffOnlyMainTrialDryRunProfile()]){
  assert.equal(profile.buildEnv.VITE_ORDINARY_DRAWER_CLOSEOUT,'0')
  assert.equal(profile.config.vars.UPT_MAIN_ORDINARY_DRAWER_CLOSEOUT,'false')
  await assertMainDrawerSchema(profile,()=>assert.fail('disabled build must not contact the schema'))
 }
 assert.equal(mainDrawerReleaseRequested({}),false)
 assert.equal(mainDrawerReleaseRequested({MAIN_ORDINARY_DRAWER_CLOSEOUT:'0'}),false)
 assert.equal(mainDrawerReleaseRequested({MAIN_ORDINARY_DRAWER_CLOSEOUT:'1'}),true)
 assert.throws(()=>mainDrawerReleaseRequested({MAIN_ORDINARY_DRAWER_CLOSEOUT:'true'}),/DRAWER_FLAG/)
 assert.throws(()=>writableMainReleaseProfile(undefined,{ordinaryDrawer:'1'}),/DRAWER_FLAG/)
})

test('enabled drawer rejects drift, exact Main mismatch, redirects and unexpected readiness responses',async()=>{
 const profile=writableMainReleaseProfile(undefined,{ordinaryDrawer:true})
 let calls=0
 const fetcher=async(url,request)=>{
  assert.equal(url,MAIN_QA_DATABASE+'/rest/v1/rpc/upt_ordinary_drawer_closeout_ready')
  assert.equal(request.method,'GET');assert.equal(request.redirect,'error')
  assert.ok(request.headers.apikey.startsWith('sb_publishable_'));assert.equal(request.body,undefined)
  calls++
  return new Response('true')
 }
 await assertMainDrawerSchema(profile,fetcher)
 await assert.rejects(assertMainDrawerSchema({...profile,buildEnv:{...profile.buildEnv,VITE_ORDINARY_DRAWER_CLOSEOUT:'0'}},fetcher),/DRAWER_PROFILE/)
 await assert.rejects(assertMainDrawerSchema({...profile,config:{...profile.config,vars:{...profile.config.vars,SUPABASE_URL:PRODUCTION_DATABASE}}},fetcher),/DRAWER_SCOPE/)
 await assert.rejects(assertMainDrawerSchema({...profile,config:{...profile.config,name:'mirror'}},fetcher),/DRAWER_SCOPE/)
 assert.equal(calls,1)
 for(const [body,status] of [['false',200],['"true"',200],['true',403],['true',302],['malformed',200]]){
  await assert.rejects(assertMainDrawerSchema(profile,async()=>new Response(body,{status})),/DRAWER_SCHEMA/)
 }
 await assert.rejects(assertMainDrawerSchema(profile,async()=>{throw Error('private upstream details')}),/DRAWER_SCHEMA/)
})

test('drawer readiness retries a transient timeout or service response once and never skips an explicit failure',async()=>{
 const profile=writableMainReleaseProfile(undefined,{ordinaryDrawer:true})
 for(const first of [
  ()=>{throw new DOMException('private upstream timeout','TimeoutError')},
  ()=>{throw new TypeError('private fetch details')},
  ()=>new Response('private service body',{status:503}),
 ]){
  let requests=0
  await assertMainDrawerSchema(profile,async()=>++requests===1?first():new Response('true'))
  assert.equal(requests,2)
 }
 for(const [status,count] of [[503,2],[429,2],[403,1],[404,1],[200,1]]){
  let requests=0
  await assert.rejects(assertMainDrawerSchema(profile,async()=>{
   requests++
   return new Response(status===200?'false':'private service body',{status})
  }),error=>error.message.startsWith('MAIN_WRITABLE_RELEASE_DRAWER_SCHEMA')&&!error.message.includes('private'))
  assert.equal(requests,count)
 }
})
