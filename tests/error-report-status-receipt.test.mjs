import test from 'node:test'
import assert from 'node:assert/strict'
import {acceptedErrorReportId,errorReportStatusReceipt} from '../lib/error-report-status-receipt.ts'

const id='40f46f8d-fa4f-4cab-bd35-ddc611a1d942'
const row={id,status:'reported',updated_at:'2026-12-16T12:00:00.000002Z'}

test('only an exact accepted error report receipt starts follow-up',()=>{
 assert.equal(acceptedErrorReportId(202,{ok:true,id:id.toUpperCase()}),id)
 for(const status of [200,201,204,400,503])
  assert.equal(acceptedErrorReportId(status,{ok:true,id}),null)
 for(const value of [null,{},[],{id},{ok:false,id},{ok:'true',id},{ok:true,id:'not-a-report'}])
  assert.equal(acceptedErrorReportId(202,value),null)
})

test('error report status checks identity, chronology, and actual closure',()=>{
 assert.deepEqual(errorReportStatusReceipt(row,id),{
  status:'reported',outcome:null,updatedAt:Date.parse(row.updated_at)*1000+2,reload:false,manual:false,
 })
 assert.ok(errorReportStatusReceipt({...row,updated_at:'2026-12-16T13:00:00.000003+01:00'},id).updatedAt>errorReportStatusReceipt(row,id).updatedAt)
 assert.equal(errorReportStatusReceipt({...row,id:'50f46f8d-fa4f-4cab-bd35-ddc611a1d942'},id),null)
 for(const update of [{status:'open'},{updated_at:'not a timestamp'},{updated_at:'2026-15-01T00:00:00Z'},
  {status:'resolved'},{status:'resolved',resolved_at:'2026-12-16T12:00:00.000003Z'},
  {status:'auto_resolved',resolved_at:row.updated_at,maker_action_required:true}]){
  assert.equal(errorReportStatusReceipt({...row,...update},id),null)
 }
 assert.equal(errorReportStatusReceipt({...row,status:'resolved',resolved_at:row.updated_at},id).status,'resolved')
 assert.equal(errorReportStatusReceipt({...row,status:'dismissed'},id).outcome,'dismissed')
 assert.equal(errorReportStatusReceipt({...row,status:'needs_maker',maker_action_required:true},id).manual,true)
 assert.equal(errorReportStatusReceipt({...row,status:'needs_maker',maker_action_required:'true'},id).manual,false)
 assert.equal(errorReportStatusReceipt({...row,status:'failed',auto_action:'reload'},id).reload,true)
 assert.equal(errorReportStatusReceipt({...row,auto_action:'reload'},id).reload,false)
})

test('Error AI refuses calendar rollover or unorderable times before displaying resolved',()=>{
 const updated_at='2032-03-01T12:00:00.000005Z'
 const receipt={id,status:'resolved',resolved_at:'2032-02-29T23:59:59.999999Z',updated_at}
 assert.equal(errorReportStatusReceipt(receipt,id).outcome,'resolved')
 for(const timestamp of ['2031-02-29T12:00:00Z','2032-02-31T12:00:00Z','2032-04-31T12:00:00Z',
  '2032-03-01T24:00:00Z','2032-03-01T12:00:00+01:60','0000-03-01T12:00:00Z','9999-03-01T12:00:00Z']){
  assert.equal(errorReportStatusReceipt({...receipt,resolved_at:timestamp},id),null)
  assert.equal(errorReportStatusReceipt({...receipt,updated_at:timestamp},id),null)
 }
})

test('a placeholder report reference never starts polling or displays a resolution',()=>{
 const empty='00000000-0000-0000-0000-000000000000'
 assert.equal(acceptedErrorReportId(202,{ok:true,id:empty}),null)
 assert.equal(errorReportStatusReceipt({...row,id:empty},empty),null)
 for(const maker_action_required of ['true','false',1,0,{}]){
  assert.equal(errorReportStatusReceipt({...row,status:'resolved',resolved_at:row.updated_at,maker_action_required},id),null)
 }
 assert.equal(errorReportStatusReceipt({...row,status:'resolved',resolved_at:row.updated_at,maker_action_required:false},id).outcome,'resolved')
})
