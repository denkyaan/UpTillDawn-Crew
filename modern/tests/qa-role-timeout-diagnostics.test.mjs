import {test} from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {recordRoleTransport} from './qa-role-timeout-diagnostics.mjs'

test('role diagnostics retain only known origin, request family and status',()=>{
 const page=new EventEmitter()
 const read=recordRoleTransport(page,{'https://candidate.test':'candidate','https://qa.test':'qa-auth'})
 const request=(url,type)=>({url:()=>url,resourceType:()=>type})
 const response=(url,type,code)=>({request:()=>request(url,type),status:()=>code})
 page.emit('response',response('https://candidate.test/staff/private-id?token=sensitive','document',200))
 page.emit('response',response('https://qa.test/rest/v1/rpc/private-function?private=value','fetch',503))
 page.emit('requestfailed',request('https://candidate.test/assets/source-hash.js?ticket=sensitive','script'))
 page.emit('response',response('https://outside.test/staff/?secret=sensitive','document',200))
 page.emit('response',response('https://candidate.test/api/unknown?secret=sensitive','fetch',200))
 assert.deepEqual(read(),{'candidate:document:200':1,'qa-auth:rpc:503':1,'candidate:script:failed':1})
})
