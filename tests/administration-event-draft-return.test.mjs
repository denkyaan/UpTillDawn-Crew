import assert from 'node:assert/strict'
import {test} from 'node:test'
import {administrationDraftReturnPath,selectedAdministrationDraft} from '../lib/administration/event-draft-return.ts'
import {finalOperationsActionResponse} from '../modern/src/api/native-final-operations-actions.ts'
import {encode} from '../lib/migration/wire.ts'

const draft='635fed14-00f9-4add-ae55-000000000101'
const actor='635fed14-00f9-4add-ae55-000000000102'
const path='/portals/administration/modules/events'
const action='app/(app)/portals/administration/modules/[slug]/page.tsx#saveAdministrationEventDraft'
const origin='http://127.0.0.1:51303'

function request(){
 const fields=new FormData()
 for(const [key,value] of Object.entries({name:'Draft fixture',start_at:'2030-01-01T10:00:00Z',end_at:'2030-01-01T11:00:00Z',venue:'Fixture'}))fields.set(key,value)
 const body=new FormData()
 body.set('_id',action)
 body.set('_args',JSON.stringify(encode([fields],body)))
 return new Request(origin+'/api/migration/actions',{headers:{origin},method:'POST',body})
}

test('return path keeps the exact draft in Administration and never uses an arbitrary URL',()=>{
 assert.equal(selectedAdministrationDraft(draft.toUpperCase()),draft)
 assert.equal(administrationDraftReturnPath(draft),path+'?draft='+draft)
 for(const value of [null,undefined,'','https://foreign.example/x','../foo','a&draft='+draft,[draft]]){
  assert.equal(selectedAdministrationDraft(value),null)
  assert.equal(administrationDraftReturnPath(value),path)
 }
})

for(const [label,allowed,rpcError,expected] of [
 ['approved Office user',true,false,200],
 ['missing Office entitlement',false,false,422],
 ['database failure',true,true,422],
]){
 test('draft return target respects '+label,async()=>{
  let writes=0
  const db={auth:{getUser:async()=>({data:{user:{id:actor}},error:null})},rpc:async(key,args)=>{
   if(key==='upt_current_session_context')return {data:[{id:actor,approved:true,role:'staff',is_owner:false,account_blocked:false}],error:null}
   if(key==='upt_my_portal_assignments')return {data:allowed?[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]:[],error:null}
   assert.equal(key,'upt_administration_save_event_draft')
   assert.equal(args.p_event_id,null);writes++
   return {data:rpcError?null:draft,error:rpcError?{message:'isolated test rejection'}:null}
  }}
  const response=await finalOperationsActionResponse(request(),db,action)
  assert.equal(response.status,expected)
  assert.equal(writes,allowed?1:0)
  assert.equal((await response.json()).redirect,expected===200?path+'?draft='+draft:undefined)
 })
}
