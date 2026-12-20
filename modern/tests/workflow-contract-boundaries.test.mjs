import test from 'node:test'
import assert from 'node:assert/strict'
import {normalizedReviewReason,parseQrResult,validIncident} from '../src/shared/workflow-contracts.ts'

const key=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0')

test('QR receipts preserve known workflow actions but never invent optional details',()=>{
 for(const action of ['outside_window','confirm_required','early_reason_required','contact','remote_required','pending','requested']){
  assert.deepEqual(parseQrResult({action}),{action,kind:null,requestId:null,reviewer:null,nextStart:null,items:[]})
 }
 for(const kind of ['shift','briefings','start','stop']){
  assert.equal(parseQrResult({action:'requested',kind}).kind,kind)
 }
 for(const unexpected of [null,undefined,0,'requested',[],{action:'complete'},{kind:'shift'}]){
  assert.throws(()=>parseQrResult(unexpected),{message:'invalid_qr_response'})
 }
 const items=[null,false,{}, {id:'a',title:''},{id:'a'.repeat(61),title:'Long ID'},
  {id:'b',title:'x'.repeat(301)},{id:'',title:'Empty ID'},{id:key(4),title:'Opbouw'},
  ...Array.from({length:41},(_,i)=>({id:key(10+i),title:'Punt '+i}))]
 const safe=parseQrResult({action:'pending',kind:'unrecognized',request_id:'x'.repeat(61),
  reviewer:false,next_start:'x'.repeat(56),items})
 assert.deepEqual({...safe,items:[]},{action:'pending',kind:null,requestId:null,reviewer:null,nextStart:null,items:[]})
 assert.deepEqual(safe.items,[items[7],...items.slice(8,40)])
 assert.deepEqual(parseQrResult({action:'pending',request_id:key(3),reviewer:'a'.repeat(40),
  next_start:'b'.repeat(55),items:{id:key(4),title:'Not an array'}}),{
  action:'pending',kind:null,requestId:key(3),reviewer:'a'.repeat(40),nextStart:'b'.repeat(55),items:[]})
})

const incident={operationId:key(1),eventId:key(2),category:'safety',urgency:'high',message:'  Los paneel  '}
const expected={event_id:key(2),category:'safety',urgency:'high',message:'Los paneel'}
test('incident accepts exact location limits and leaves optional details absent when unset',()=>{
 assert.deepEqual(validIncident({...incident,peopleInvolved:'   ',position:null}),expected)
 const position={latitude:-90,longitude:180,accuracy:10000}
 assert.deepEqual(validIncident({...incident,workplaceId:key(3),peopleInvolved:'  Crew  ',position}),{
  ...expected,workplace_id:key(3),people_involved:'Crew',...position})
 assert.deepEqual(validIncident({...incident,position:{latitude:0,longitude:0,accuracy:0}}),{
  ...expected,latitude:0,longitude:0,accuracy:0})
 for(const exact of [' abc ','a'.repeat(4000)]){
  assert.equal(validIncident({...incident,message:exact,peopleInvolved:'a'.repeat(2000)}).message,exact.trim())
 }
})

test('incident rejects each invalid field independently of other valid input',()=>{
 for(const [delta,message] of [
  [{operationId:'unknown'},'invalid_identifier'],[{eventId:null},'invalid_identifier'],
  [{workplaceId:'missing'},'invalid_identifier'],[{message:' a '},'invalid_incident_description'],
  [{message:'a'.repeat(4001)},'invalid_incident_description'],[{peopleInvolved:'b'.repeat(2001)},'invalid_people_involved'],
  [{category:'unknown'},'invalid_incident_level'],[{urgency:'unknown'},'invalid_incident_level'],
 ]){
  assert.throws(()=>validIncident({...incident,...delta}),{message})
 }
 for(const delta of [{latitude:NaN},{latitude:90.01},{longitude:-Infinity},{longitude:-180.01},
  {accuracy:NaN},{accuracy:-1},{accuracy:10001}]){
  const position={latitude:0,longitude:0,accuracy:4,...delta}
  assert.throws(()=>validIncident({...incident,position}),{message:'invalid_position'})
 }
})

test('timesheet review respects required rejection reason without saving approval text',()=>{
 assert.equal(normalizedReviewReason(true),null)
 assert.equal(normalizedReviewReason(true,' optional '),null)
 assert.equal(normalizedReviewReason(false,'   abc   '),'abc')
 assert.equal(normalizedReviewReason(false,'b'.repeat(1000)).length,1000)
 assert.throws(()=>normalizedReviewReason(false),{message:'reason_required'})
 assert.throws(()=>normalizedReviewReason(false,'a'.repeat(1001)),{message:'reason_required'})
 assert.throws(()=>normalizedReviewReason(true,'a'.repeat(1001)),{message:'reason_too_long'})
 assert.throws(()=>normalizedReviewReason('true','abc'),{message:'invalid_decision'})
})
