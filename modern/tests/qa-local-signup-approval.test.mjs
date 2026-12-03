import {test} from 'node:test'
import assert from 'node:assert/strict'
import {MAIN_ORIGIN} from '../src/api/runtime-scope.ts'
import {localSignupCallback} from './qa-local-signup-approval.mjs'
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
