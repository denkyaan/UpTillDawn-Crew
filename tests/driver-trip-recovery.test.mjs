import test from 'node:test'
import assert from 'node:assert/strict'
import {driverMayStart,driverRecoveryStatus,driverRidePhase} from '../lib/operations/driver-trip-recovery.ts'

const scope={userId:'owner',eventId:'event',workSessionId:'work',taskId:'trip'}
const ride={id:'ride',task_id:'trip',user_id:'owner',work_session_id:'work',event_id:'event',ended_at:null,started_at:'2026-12-05T05:10:00Z'}

test('an exact signed active ride can repair a missed start, never step backwards',()=>{
 assert.equal(driverRecoveryStatus(scope,ride,'planned'),'driving')
 assert.equal(driverRecoveryStatus(scope,ride,'departing'),'driving')
 for(const status of ['driving','at_passenger','returning','arrived_event','completed'])
  assert.equal(driverRecoveryStatus(scope,ride,status),null)
 assert.equal(driverRecoveryStatus(scope,null,'planned'),null)
})

test('only an exact, closed ride can repair a missed completion',()=>{
 const ended={...ride,ended_at:'2026-12-05T05:50:00Z'}
 assert.equal(driverRecoveryStatus(scope,ended,'returning'),'completed')
 assert.equal(driverRecoveryStatus(scope,ended,'arrived_event'),'completed')
 assert.equal(driverRecoveryStatus(scope,ride,'returning'),null)
 for(const status of ['planned','departing','driving','at_passenger','completed'])
  assert.equal(driverRecoveryStatus(scope,ended,status),null)
 for(const field of ['task_id','user_id','event_id','work_session_id'])
  assert.equal(driverRecoveryStatus(scope,{...ended,[field]:'other'},'returning'),null)
 assert.equal(driverMayStart('returning'),false)
 assert.equal(driverMayStart('completed'),false)
})

test('a malformed or contradicted ride phase cannot reopen an uncertain Stop or confirm closure',()=>{
 assert.equal(driverRidePhase(scope,ride),'active')
 assert.equal(driverRidePhase(scope,{...ride,ended_at:ride.started_at}),'closed')
 for(const ended_at of [undefined,0,'','invalid','2026-12-05T05:09:59Z']){
  assert.equal(driverRidePhase(scope,{...ride,ended_at}),null)
  assert.equal(driverRecoveryStatus(scope,{...ride,ended_at},'returning'),null)
 }
 for(const started_at of [null,undefined,''])
  assert.equal(driverRidePhase(scope,{...ride,started_at}),null)
})
