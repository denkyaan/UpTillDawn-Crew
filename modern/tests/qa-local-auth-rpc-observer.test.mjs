import test from 'node:test'
import assert from 'node:assert/strict'
import {authRpcLabel,authRpcErrorCode} from './qa-local-auth-rpc-observer.mjs'
test('only two local PostgREST operations produce labels, with no request values',()=>{
 const db='http://127.0.0.1:54321'
 assert.equal(authRpcLabel(new Request(db+'/rest/v1/rpc/upt_current_is_owner?private=ignored')),'owner')
 assert.equal(authRpcLabel(db+'/rest/v1/rpc/upt_current_profile'),'profile')
 assert.equal(authRpcLabel('https://outside.test/rest/v1/rpc/upt_current_is_owner'),undefined)
 assert.equal(authRpcLabel(db+'/auth/v1/token'),undefined)
 assert.equal(authRpcLabel(null),undefined)
})
test('only fixed-shape SQL/status codes are printed, never arbitrary errors',()=>{
 for(const code of ['57014','28P01','PGRST002','ECONNRESET'])assert.equal(authRpcErrorCode(code),code)
 for(const code of ['VALUE','private-value','PGRST','email@test.test',undefined])assert.equal(authRpcErrorCode(code),'unclassified')
})
