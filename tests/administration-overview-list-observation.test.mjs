import assert from 'node:assert/strict'
import test from 'node:test'
import {confirmOverviewAutomations,confirmOverviewEvents,confirmOverviewLabels} from '../lib/administration/overview-list-observation.ts'
const start='2034-01-02T18:35:00Z'
test('upcoming event overview preserves real empty and confirmed rows but refuses a malformed date or duplicate',()=>{
 const row={id:'fixture',name:'Fixture event',start_at:start,status:'published'}
 assert.deepEqual(confirmOverviewEvents([],null),[])
 assert.deepEqual(confirmOverviewEvents([row],null),[row])
 for(const data of [null,[null],[row,row],[{...row,start_at:'not a date'}],[{...row,name:''}],[{...row,status:false}]])
  assert.equal(confirmOverviewEvents(data,null),null)
 assert.equal(confirmOverviewEvents([row],Error('synthetic outage')),null)
})
test('unverified automation history cannot say no runs or healthy last run',()=>{
 const successful={completed_at:start,error_code:null}
 assert.deepEqual(confirmOverviewAutomations([],null),[])
 assert.deepEqual(confirmOverviewAutomations([successful],null),[successful])
 assert.deepEqual(confirmOverviewAutomations([{...successful,error_code:'fixture'}],null),[{...successful,error_code:'fixture'}])
 for(const data of [null,[null],[successful,successful],[{...successful,error_code:undefined}],[{...successful,completed_at:'invalid'}]])
  assert.equal(confirmOverviewAutomations(data,null),null)
})
test('invalid optional labels cannot replace confirmed timesheets with a rendering failure',()=>{
 const labels=[{user_id:'fixture user',event_id:'fixture event',crew_name:'Fixture crew',event_name:'Fixture event'}]
 assert.deepEqual(confirmOverviewLabels(labels,null),labels)
 assert.deepEqual(confirmOverviewLabels([],null),[])
 assert.deepEqual(confirmOverviewLabels([{...labels[0],crew_name:null}],null),[{...labels[0],crew_name:null}])
 for(const data of [null,[null],[{}],[{user_id:'unknown'}],[{...labels[0],event_name:{}}]])assert.equal(confirmOverviewLabels(data,null),null)
})
