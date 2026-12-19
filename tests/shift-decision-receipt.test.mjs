import test from 'node:test'
import assert from 'node:assert/strict'
import {confirmShiftDecision,exactShiftDecision} from '../lib/crew/shift-change-request-receipt.ts'
const id='aaaabbbb-cccc-4ddd-8eee-000000000001',actor='aaaabbbb-cccc-4ddd-8eee-000000000002',other='aaaabbbb-cccc-4ddd-8eee-000000000003'
const receipt=(patch={})=>({id,requester_id:actor,replacement_user_id:actor,status:'pending',replacement_response:'accepted',...patch})
const reply=(...rows)=>({data:rows,error:null})
const accept={kind:'respond',response:'accepted',actorId:actor},decline={...accept,response:'declined'}
const cancel={kind:'cancel',actorId:actor},approve={kind:'decide',status:'approved',reason:''}
const reject={...approve,status:'rejected',reason:'No availability'}
const cases=[
 [accept,receipt(),[receipt({status:'rejected'}),receipt({replacement_response:'pending'}),receipt({replacement_user_id:other})]],
 [decline,receipt({status:'rejected',replacement_response:'declined'}),[receipt({status:'pending',replacement_response:'declined'}),receipt({status:'rejected'}),receipt({status:'rejected',replacement_response:'declined',replacement_user_id:other})]],
 [cancel,receipt({status:'cancelled'}),[receipt(),receipt({status:'cancelled',requester_id:other})]],
 [approve,receipt({status:'approved'}),[receipt(),receipt({status:'rejected',decision_reason:'Planning gewijzigd; aanvraag vervallen.'})]],
 [reject,receipt({status:'rejected',decision_reason:'No availability'}),[receipt({status:'rejected',decision_reason:'Planning gewijzigd; aanvraag vervallen.'}),receipt({status:'approved',decision_reason:'No availability'})]],
]
for(const [i,[decision,exact,conflicts]] of cases.entries()){
 test('shift decision only succeeds with exact signed row ('+i+')',async()=>{
  for(const rows of [[],[null],[{...exact,id:other}],[exact,exact],...conflicts.map(row=>[row])]){
   assert.equal(exactShiftDecision(reply(...rows),id,decision),false)
   await assert.rejects(confirmShiftDecision(id,decision,async()=>({data:null,error:null}),async()=>reply(...rows)),/Aanvraag niet bevestigd/)
  }
  assert.equal(exactShiftDecision({data:[exact],error:{code:'PGRST000'}},id,decision),false)
  let writes=0,reads=0
  assert.deepEqual(await confirmShiftDecision(id,decision,async()=>{writes++;throw new Error('lost receipt')},
   async()=>{reads++;return reply(exact)}),{confirmed:true})
  assert.deepEqual([writes,reads],[1,1])
 })
}
test('confirmed SQL refusal retains its code and does not read or retry; timed out write stops',async()=>{
 let writes=0,reads=0
 const error={code:'P0001',message:'Maximumbezetting'}
 assert.deepEqual(await confirmShiftDecision(id,approve,async()=>{writes++;return {data:null,error}},
  async()=>{reads++;return reply()}),{confirmed:false,error})
 await assert.rejects(confirmShiftDecision(id,approve,()=>{writes++;return new Promise(()=>{})},async()=>{reads++;return reply()},{budget:5}),/Aanvraag niet bevestigd/)
 assert.deepEqual([writes,reads],[2,0])
})
test('converged accepted shift is still confirmed after immediate approval',()=>{
 assert.equal(exactShiftDecision(reply(receipt({status:'approved'})),id,accept),true)
})
