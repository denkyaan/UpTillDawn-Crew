import {test} from 'node:test'
import assert from 'node:assert/strict'
import {MAIN_ORIGIN} from '../src/api/runtime-scope.ts'
import {qaDraftScope,inspectQaDraftRequest} from './hosted-native-qa-draft-boundary.mjs'
import {cleanHostedQaDraft,inspectHostedQaDraft} from './hosted-native-qa-draft-proof.mjs'
const userId='40000000-0000-4000-8000-000000000001',id='40000000-0000-4000-8000-000000000002',cookie='fixture-cookie=value'
const scope=qaDraftScope({run:'19',attempt:'1',userId,start:'2026-12-10T00:00:00.000Z'})
function fixture({wrongUpdate=false}={}){
 let row=null,num=0
 const lookupOwnedDraft=async filters=>{
  assert.equal(filters.created_by,userId)
  return row&&Object.entries(filters).every(([k,v])=>row[k]===v)?row:null
 }
 const binding={fetch:async request=>{
  assert.equal(new URL(request.url).origin,MAIN_ORIGIN)
  assert.equal(request.headers.get('cookie'),cookie)
  assert.equal(await inspectQaDraftRequest(request,scope,{id:userId,role:'staff',is_owner:false},lookupOwnedDraft),true)
  row={id,created_by:userId,status:'draft',name:++num===1||wrongUpdate?scope.name:scope.edited}
  return Response.json({redirect:'/portals/administration/modules/events'})
 }}
 return {binding,scope,cookie,lookupOwnedDraft}
}
test('real action transport must persist both halves under the same signed draft owner',async()=>{
 assert.deepEqual(await inspectHostedQaDraft(fixture()),{nativeDraftCreated:true,nativeDraftEdited:true,remainingUnpublished:true})
 await assert.rejects(inspectHostedQaDraft(fixture({wrongUpdate:true})),/UPDATE_NOT_PERSISTED/)
})

test('cleanup deletes only one exact named unpublished draft; refuses a published match',async()=>{
 for(const draftStatus of ['draft','published']){
  let row={id,name:scope.edited,created_by:userId,status:draftStatus},deleted=0
  const service={from:table=>{
   assert.equal(table,'events')
   let deleteRequest=false;const filters={}
   const query={select:()=>query,in:(k,v)=>{filters[k]=v;return query},eq:(k,v)=>{filters[k]=v;return query},
    delete:()=>{deleteRequest=true;return query},then(resolve){
     if(deleteRequest){assert.deepEqual(filters,{id,name:scope.edited,status:'draft',created_by:userId});deleted++;row=null;resolve({data:[{id}]})}
     else {assert.deepEqual(filters,{name:[scope.name,scope.edited],created_by:userId});resolve({data:row?[row]:[]})}
    }};return query
  }}
  if(draftStatus==='draft'){assert.equal(await cleanHostedQaDraft(service,scope),true);assert.equal(deleted,1)}
  else{await assert.rejects(cleanHostedQaDraft(service,scope),/CLEANUP_SCOPE/);assert.equal(deleted,0)}
 }
})
