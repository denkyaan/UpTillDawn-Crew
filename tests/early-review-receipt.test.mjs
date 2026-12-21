import assert from 'node:assert/strict'
import test from 'node:test'
import {earlyReviewStatus,earlyReviewWrite} from '../lib/operations/early-review-receipt.ts'

const scope={id:'review',user_id:'crew',shift_id:'shift',work_session_id:'work',
 requested_start:'2026-12-05T05:10:00.001001Z',scheduled_start:'2026-12-05T06:00:00.002001Z'}
const pending={...scope,status:'pending',adjusted_start:null}
const read=data=>({data,error:null})

test('early-start reviews accept only the verified request or its exact equivalent local instant',()=>{
 assert.equal(earlyReviewStatus(read(pending),scope),'pending')
 assert.equal(earlyReviewStatus(read({...pending,requested_start:'2026-12-05T06:10:00.001001+01:00'}),scope),'pending')
 for(const field of ['id','user_id','shift_id','work_session_id'])
  assert.equal(earlyReviewStatus(read({...pending,[field]:'other'}),scope),'unavailable',field)
 for(const [field,changed] of [
  ['requested_start','2026-12-05T05:10:00.001002Z'],
  ['scheduled_start','2026-12-05T06:00:00.002002Z'],
 ])assert.equal(earlyReviewStatus(read({...pending,[field]:changed}),scope),'unavailable',field)
 for(const receipt of [null,[],{data:pending},{data:pending,error:Error('connection failed')},read(null),read([pending])])
  assert.equal(earlyReviewStatus(receipt,scope),'unavailable')
})

test('only confirmed processed states close early-start reviews without a new write',()=>{
 for(const [status,adjusted_start,expected] of [
  ['pending',undefined,'unavailable'],['pending','2026-12-05T05:15:00Z','unavailable'],
  ['approved',null,'closed'],['approved','2026-12-05T05:15:00Z','unavailable'],
  ['adjusted',null,'unavailable'],['adjusted','2026-02-31T12:00:00Z','unavailable'],
  ['adjusted','2026-12-05T05:15:00.000005Z','closed'],['rejected',null,'unavailable'],
 ])assert.equal(earlyReviewStatus(read({...pending,status,adjusted_start}),scope),expected)
})

test('an acknowledged exact write confirms; known input errors allow correction without classing other failures as saved',()=>{
 assert.equal(earlyReviewWrite(read(scope.id),scope.id),'confirmed')
 for(const message of ['Ongeldige gecorrigeerde starttijd.','Starttijd kan niet na de eindtijd liggen.'])
  assert.equal(earlyReviewWrite({error:{code:'P0001',message}},scope.id),'invalidRange')
 for(const receipt of [null,[],{data:scope.id},read(null),read('other'),{data:scope.id,error:{code:'P0001',message:'temporary'},
 },{error:{code:'XX000',message:'Starttijd kan niet na de eindtijd liggen.'}}])
  assert.equal(earlyReviewWrite(receipt,scope.id),'unconfirmed')
})
