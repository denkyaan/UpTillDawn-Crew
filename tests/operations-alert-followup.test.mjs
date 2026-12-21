import test from 'node:test'
import assert from 'node:assert/strict'
import {findOperationalAlertApproval,operationalAlertFollowup,operationalAlertPhase,visibleOperationsAlerts} from '../lib/operations-alert-followup.ts'

const scope={event_id:'event',workplace_id:'place',user_id:'crew',shift_id:'shift'}
const stop={...scope,id:'stop',kind:'out'}
const start={...scope,id:'start',kind:'in'}

test('matches only the exact authorized approval: same event, workplace, crew member, shift and phase',()=>{
 for(const key of Object.keys(scope))assert.equal(findOperationalAlertApproval({...scope,kind:'missing-checkout'},[{...stop,[key]:'other'}]),null)
 assert.equal(findOperationalAlertApproval({...scope,kind:'missing-checkout'},[start,stop]),stop)
 assert.equal(findOperationalAlertApproval({...scope,kind:'shift-overrun'},[stop]),stop)
 assert.equal(findOperationalAlertApproval({...scope,kind:'late-check-in'},[start]),start)
 assert.equal(findOperationalAlertApproval({...scope,kind:'no-show'},[start,stop]),start)
 assert.equal(findOperationalAlertApproval({...scope,kind:'long-break'},[stop]),null)
 assert.equal(findOperationalAlertApproval({...scope,kind:'missing-checkout',shift_id:null},[{...stop,shift_id:null}]),null)
 assert.equal(findOperationalAlertApproval({...scope,kind:'missing-checkout'},[stop,{...stop,id:'duplicate'}]),null)
})

test('verified event focus does not show alerts for another event or suppress unfiltered alerts',()=>{
 const alerts=[{...scope,kind:'no-show'},{...scope,event_id:'other',kind:'no-show'}]
 assert.deepEqual(visibleOperationsAlerts(alerts,'event'),[alerts[0]])
 assert.deepEqual(visibleOperationsAlerts(alerts,null),alerts)
})

test('manual next steps and pending-review copy are distinct and available in four locales',()=>{
 for(const locale of ['nl','fr','en','de']){
  const checkIn=operationalAlertFollowup(locale,'in',false)
  const checkOut=operationalAlertFollowup(locale,'out',false)
  const pending=operationalAlertFollowup(locale,'out',true)
  assert.ok(pending.open)
  assert.notEqual(checkIn.detail,checkOut.detail)
  assert.notEqual(pending.detail,checkOut.detail)
  const unavailable=operationalAlertFollowup(locale,'out',false,'unavailable')
  assert.notEqual(unavailable.detail,pending.detail)
  assert.notEqual(unavailable.detail,checkOut.detail)
  assert.equal(operationalAlertFollowup(locale,'in',false,'unavailable').detail,unavailable.detail)
  const limited=operationalAlertFollowup(locale,'out',false,'limited')
  assert.notEqual(limited.detail,unavailable.detail)
  assert.notEqual(limited.detail,checkOut.detail)
  assert.equal(operationalAlertFollowup(locale,'out',true,'limited').detail,pending.detail)
 }
 assert.equal(operationalAlertPhase('understaffed'),null)
})
