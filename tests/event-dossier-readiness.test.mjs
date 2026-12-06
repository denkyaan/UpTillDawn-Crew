import test from 'node:test'
import assert from 'node:assert/strict'
import {completeEventReportRows,exactOperationalAlerts,mayRetryEventDossier,recordedGrossMinutes} from '../lib/events/event-dossier-readiness.ts'

test('event summary preserves applied authorization on a confirmed denial and distinguishes an outage',()=>{
 for(const code of ['42501','28000','28P01','22P02','PGRST116','PGRST301','PGRST302','PGRST303'])
  assert.equal(mayRetryEventDossier({code}),false)
 for(const code of ['','08006','57014','PGRST000','PGRST002'])
  assert.equal(mayRetryEventDossier({code}),true)
})

test('post-event counts never report incomplete results as an authoritative zero',()=>{
 assert.deepEqual(completeEventReportRows({data:[],count:0,error:null}),[])
 assert.deepEqual(completeEventReportRows({data:[{id:1}],count:1,error:null}),[{id:1}])
 assert.equal(completeEventReportRows({data:[],count:1,error:null}),null)
 assert.equal(completeEventReportRows({data:[{id:1}],count:2,error:null}),null)
 assert.equal(completeEventReportRows({data:[],count:null,error:null}),null)
 assert.equal(completeEventReportRows({data:[],count:0,error:{code:'PGRST002'}}),null)
 assert.equal(completeEventReportRows({data:null,count:0,error:null}),null)
})

test('gross session time rounds a complete total once and never skips ongoing sessions',()=>{
 const started_at='2026-01-01T10:00:00Z'
 assert.equal(recordedGrossMinutes([]),0)
 assert.equal(recordedGrossMinutes([{started_at,ended_at:'2026-01-01T10:09:00Z'},{started_at,ended_at:null}]),null)
 const short={started_at,ended_at:'2026-01-01T10:00:29Z'}
 assert.equal(recordedGrossMinutes([short,short]),1)
 assert.equal(recordedGrossMinutes([{started_at,ended_at:'2026-01-01T09:00:00Z'}]),null)
 assert.equal(recordedGrossMinutes([{started_at,ended_at:'invalid'}]),null)
})

test('operation alerts only accept complete distinct evidence for the requested event',()=>{
 const event='fixture-event', row={id:'alert',event_id:event}
 assert.deepEqual(exactOperationalAlerts({data:[],count:0,error:null},event),[])
 assert.deepEqual(exactOperationalAlerts({data:[row],count:1,error:null},event),[row])
 for(const response of [
  {data:[row],count:2,error:null},
  {data:[],count:null,error:null},
  {data:[row,row],count:2,error:null},
  {data:[{...row,event_id:'other'}],count:1,error:null},
  {data:[],count:0,error:{code:'PGRST000'}},
 ])assert.equal(exactOperationalAlerts(response,event),null)
})
