import {test} from 'node:test'
import assert from 'node:assert/strict'
import {MAIN_ORIGIN} from '../src/api/runtime-scope.ts'
import {qaDraftAction,qaDraftBody,qaDraftScope,inspectQaDraftRequest} from './hosted-native-qa-draft-boundary.mjs'
const id='40000000-0000-4000-8000-000000000001',event='40000000-0000-4000-8000-000000000002'
const scope=qaDraftScope({run:'123',attempt:'1',userId:id,start:'2026-12-05T00:00:00.000Z'})
const actor={id,role:'staff',is_owner:false}
const request=(eventId,override={})=>{
 const url=override.url??MAIN_ORIGIN+'/api/migration/actions'
 const body=qaDraftBody(scope,eventId)
 if(override.id)body.set('_id',override.id)
 if(override.extra)body.append('_args','[]')
 return new Request(url,{method:'POST',headers:{Origin:MAIN_ORIGIN,'X-UpTillDawn-Action-Hint':qaDraftAction},body})
}
test('only test-owned draft form and fixture-owned update are accepted',async()=>{
 const absent=async filters=>{assert.deepEqual(filters,{name:scope.name,created_by:id});return null}
 const existing=async filters=>{assert.deepEqual(filters,{id:event,created_by:id});return {id:event,created_by:id,status:'draft',name:scope.name}}
 assert.equal(await inspectQaDraftRequest(request(undefined),scope,actor,absent),true)
 assert.equal(await inspectQaDraftRequest(request(event),scope,actor,existing),true)
 assert.equal(await inspectQaDraftRequest(request(undefined),scope,actor,async()=>({id:event})),false)
 assert.equal(await inspectQaDraftRequest(request(event),scope,actor,async()=>({id:event,created_by:id,status:'published',name:scope.name})),false)
})
test('unrelated requests/actions, principals and repeated parameters do not reach DB checks',async()=>{
 const impossible=()=>{throw Error('unexpected lookup')}
 for(const [req,a]of [[request(undefined,{url:'https://example.net/api/migration/actions'}),actor],
  [request(undefined,{id:'arbitrary'}),actor],[request(undefined,{extra:true}),actor],
  [request(undefined),{...actor,id:event}],[request(undefined),{...actor,is_owner:true}]]){
  assert.equal(await inspectQaDraftRequest(req,scope,a,impossible),false)
 }
})
