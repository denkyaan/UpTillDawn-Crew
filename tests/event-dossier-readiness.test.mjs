import test from 'node:test'
import assert from 'node:assert/strict'
import {completeEventReportRows,mayRetryEventDossier,reportedWorkMinutes} from '../lib/events/event-dossier-readiness.ts'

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

test('ended session totals stay known only with valid timestamps',()=>{
 const started_at='2026-01-01T10:00:00Z'
 assert.equal(reportedWorkMinutes([]),0)
 assert.equal(reportedWorkMinutes([{started_at,ended_at:'2026-01-01T10:09:00Z'},{started_at,ended_at:null}]),9)
 assert.equal(reportedWorkMinutes([{started_at,ended_at:'2026-01-01T09:00:00Z'}]),null)
 assert.equal(reportedWorkMinutes([{started_at,ended_at:'invalid'}]),null)
})
