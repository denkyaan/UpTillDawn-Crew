import test from 'node:test'
import assert from 'node:assert/strict'
import app from '../src/api/worker.ts'
import {originalApiAllowed} from '../src/api/main-source.ts'

test('committed original routes admit only their declared methods and bounded path shape',()=>{
 assert.equal(originalApiAllowed('/api/migration/actions','GET'),false)
 assert.equal(originalApiAllowed('/api/god/arbitrary-exec','POST'),false)
 assert.equal(originalApiAllowed('/portals/switch/administration','GET'),true)
 assert.equal(originalApiAllowed('/portals/administration/modules/artists/fixture/agreement/print/fixture','GET'),true)
 assert.equal(originalApiAllowed('/portals/administration/modules/artists/fixture/agreement/print/fixture/extra','GET'),false)
})

test('no legacy transport survives in the active Worker even if a stale binding is present',async()=>{
 const origin='https://uptilldawn-modern-main.uptilldawn.workers.dev'
 const env={SUPABASE_URL:'https://npbjrtiolqperdgljnhi.supabase.co',SUPABASE_ANON_KEY:'sb_publishable_test',
  MAIN_AUTH:{async fetch(){assert.fail('standalone must not call the legacy Main transport')}}}
 for(const [path,method,expected] of [
  ['/api/test-auth-session','POST',404],
  ['/api/removed-route','POST',404],
  ['/api/migration/actions','GET',404],
  ['/api/administration/provider-transactions','GET',401],
 ]){
  const res=await app.request(origin+path,{method},env)
  assert.equal(res.status,expected)
 }
})
