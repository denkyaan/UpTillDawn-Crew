import test from 'node:test'
import assert from 'node:assert/strict'
import {
 confirmedRosterRows,rosterProposalRow,rosterShiftRow,rosterStaffRow,rosterWorkplaceRow,
} from '../lib/administration/roster-read-rows.ts'

const start='2035-01-01T10:00:00Z',end='2035-01-01T12:00:00Z'
const proposal={id:'p1',event_id:'e1',title:'Closing crew',status:'draft',proposed_start:start,proposed_end:end}
const shift={id:'s1',event_id:'e1',scheduled_start:start,scheduled_end:end}
const crew={user_id:'u1',event_id:'e1',full_name:'Crew 1'}
const workplace={workplace_id:'w1',event_id:'e1',name:'Bar'}
const read=(data,accepts,error=null)=>confirmedRosterRows({data,error},accepts)
const cases=[
 ['proposal',rosterProposalRow,proposal,[{id:''},{event_id:2},{title:null},{status:'removed'},
  {proposed_start:'invalid'},{proposed_end:null},{details:false},{review_note:{}},{target_shift_id:10},
  {created_shift_id:{}},{status:'submitted'},{plan_kind:'other'},{planned_shift_kind:'other'},{planned_overlap_allowed:'false'}]],
 ['shift',rosterShiftRow,shift,[{id:''},{event_id:null},{scheduled_start:'invalid'},{scheduled_end:null}]],
 ['crew',rosterStaffRow,crew,[{user_id:0},{event_id:''},{full_name:{}}]],
 ['workplace',rosterWorkplaceRow,workplace,[{workplace_id:null},{event_id:''},{name:{}}]],
]
for(const [label,accepts,valid,invalid] of cases){
 test(`roster ${label}: confirmed rows and empty lists do not mask transport or batch failures`,()=>{
  const validBatch=[valid]
  assert.equal(read(validBatch,accepts),validBatch)
  assert.deepEqual(read([],accepts),[])
  assert.equal(read([],accepts,new Error('read failed')),null)
  for(const payload of [null,{},'[]',[null],[[]],[valid,null],...invalid.map(patch=>[valid,{...valid,...patch}])]){
   assert.equal(read(payload,accepts),null)
  }
 })
}
test('submitted, legacy and planned shifts preserve their distinct confirmed states',()=>{
 const rows=[proposal,{...proposal,status:'submitted',created_by:'u1'},{...proposal,status:'approved',
  plan_kind:'create',planned_shift_kind:'breakdown',planned_overlap_allowed:false,details:'',review_note:null}]
 assert.equal(read(rows,rosterProposalRow),rows)
})
