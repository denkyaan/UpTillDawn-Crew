import test from 'node:test'
import assert from 'node:assert/strict'
import {completeEventReportRows,exactOperationalAlerts,exactPlannedCrewCount,exactWorkedCrewSummary,mayRetryEventDossier,parseEventCommandSnapshot,parseEventReadinessDetails,recordedGrossMinutes} from '../lib/events/event-dossier-readiness.ts'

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

test('legacy database denials and missing cases are not temporary errors',()=>{
 for(const message of ['Aanmelden vereist.','Geen toegang.','Evenement niet gevonden.'])
  assert.equal(mayRetryEventDossier({code:'P0001',message}),false)
 assert.equal(mayRetryEventDossier({code:'P0001',message:'Unexpected database issue'}),true)
})

test('event dossier requires exact scope and complete typed proof, including signed net sales',()=>{
 const eventId='77aa86bc-306a-4f69-be21-2fcff741642d'
 const snapshot={
  event:{id:eventId,name:'Fictief evenement',status:'closed',startAt:'2026-01-01T10:00:00Z',endAt:'2026-01-01T11:00:00Z',ended:true,registrationDeadline:null,maxJoiners:0},
  staffing:{workplaces:0,responsibles:0,targetStaff:0,scheduledCrew:0,confirmedMembers:0,waitlist:0},
  briefing:{required:0,acknowledged:0},checklists:{openingTotal:0,openingCompleted:0,closingTotal:0,closingCompleted:0},
  inventory:{items:0,lowStock:0,missing:0,damaged:0,assets:0,consumables:0},
  operations:{openIncidents:0,activeSessions:0,guestlistEntries:0,guestSpots:0,guestCheckedIn:0},
  sales:{netCents:-200,merchCents:-200,tokenCents:0},
  readiness:{responsiblesReady:true,staffingReady:true,briefingReady:true,openingReady:true,inventoryReady:true,noOpenIncidents:true},
 }
 assert.deepEqual(parseEventCommandSnapshot(snapshot,eventId),snapshot)
 const registration={...snapshot,event:{...snapshot.event,registrationDeadline:'2026-01-01T09:30:00Z',maxJoiners:25}}
 assert.deepEqual(parseEventCommandSnapshot(registration,eventId),registration)
 assert.equal(parseEventCommandSnapshot({...registration,event:{...registration.event,registrationDeadline:'on Friday'}},eventId),null)
 assert.equal(parseEventCommandSnapshot(snapshot,'other-event'),null)
 for(const invalid of [null,[],{...snapshot,staffing:{...snapshot.staffing,workplaces:'0'}},
  {...snapshot,event:{...snapshot.event,ended:'true'}},{...snapshot,operations:{}},
  {...snapshot,sales:{...snapshot.sales,netCents:null}},{...snapshot,readiness:{...snapshot.readiness,openingReady:null}}])
  assert.equal(parseEventCommandSnapshot(invalid,eventId),null)
 const details={missingResponsibles:[],missingBriefings:[{workplaceId:'post',name:'Drank'}],missingOpeningChecklists:[]}
 assert.deepEqual(parseEventReadinessDetails(details),details)
 assert.equal(parseEventReadinessDetails({...details,missingBriefings:[null]}),null)
 assert.equal(parseEventReadinessDetails({missingResponsibles:[]}),null)
 assert.equal(parseEventReadinessDetails(null),null)
 assert.equal(parseEventReadinessDetails({...details,missingBriefings:[{workplaceId:'post',name:' '}]}),null)
})


test('post-event staffing shows only complete, event-scoped staffing and session evidence',()=>{
 const event='fixture-event', first={id:'row-one',event_id:event,user_id:'crew-one'}
 const second={...first,id:'row-two'}
 const read=(...data)=>({data,count:data.length,error:null})
 assert.equal(exactPlannedCrewCount(read(),event),0)
 assert.equal(exactPlannedCrewCount(read(first,second),event),1)
 assert.equal(exactPlannedCrewCount(read(first,{...second,user_id:'crew-two'}),event),2)
 for(const invalid of [read(null),read(first,first),read({...first,event_id:'other'}),read({...first,user_id:''}),read({...first,id:' '}),{...read(first),count:2}]){
  assert.equal(exactPlannedCrewCount(invalid,event),null)
  assert.equal(exactWorkedCrewSummary(invalid,event),null)
 }
 const closed={...first,started_at:'2026-01-01T10:00:00Z',ended_at:'2026-01-01T10:10:00Z'}
 const open={...closed,id:'row-two',ended_at:null}
 assert.deepEqual(exactWorkedCrewSummary(read(),event),{attendedCrew:0,grossMinutes:0,hasOpenSession:false})
 assert.deepEqual(exactWorkedCrewSummary(read(closed),event),{attendedCrew:1,grossMinutes:10,hasOpenSession:false})
 assert.deepEqual(exactWorkedCrewSummary(read(closed,open),event),{attendedCrew:1,grossMinutes:null,hasOpenSession:true})
 for(const invalid of [{...open,started_at:'invalid'},{...closed,ended_at:undefined},{...closed,ended_at:'invalid'},{...closed,ended_at:'2026-01-01T09:00:00Z'}])
  assert.equal(exactWorkedCrewSummary(read(invalid),event),null)
})


test('event dossier keeps retry available when a temporary read has no error code or message',()=>{
 assert.equal(mayRetryEventDossier({}),true)
 assert.equal(mayRetryEventDossier({code:'P0001'}),true)
})

import {
 eventArtistWorkspacePath,eventArtistWorkspaceSelection,eventArtistFormEvent,eventArtistContactFormScope,
 eventArtistContextField,adminArtistRegisterField,wantsAdminArtistRegister,
} from '../lib/events/event-artist-workspace.ts'

test('artist event workspace preserves a normal direct-entry/edit/back workflow without redirecting between portals',()=>{
 const event='77aa86bc-306a-4f69-be21-2fcff741642d'
 const booking='77aa86bc-306a-4f69-be21-2fcff741643e'
 const version='77aa86bc-306a-4f69-be21-2fcff741644f'
 assert.equal(eventArtistWorkspaceSelection(undefined),null)
 const empty=new FormData()
 assert.equal(eventArtistFormEvent(empty),null)
 assert.equal(eventArtistContactFormScope(empty),null)
 assert.equal(wantsAdminArtistRegister(empty),false)
 empty.set(adminArtistRegisterField,'admin')
 assert.equal(wantsAdminArtistRegister(empty),true)
 assert.equal(eventArtistWorkspaceSelection({artists:'booking'}),false)
 assert.equal(eventArtistWorkspaceSelection({artists:'signing',booking}),false)
 assert.throws(()=>eventArtistWorkspacePath('',{view:'list'}),{message:'Invalid artist workspace event'})
 for(const selection of [{view:'list'},{view:'new'},{view:'contacts',bookingId:booking},{view:'signing',bookingId:booking,versionId:version}]){
  const href=eventArtistWorkspacePath(event.toUpperCase(),selection)
  const url=new URL(href,'https://crew.fixture.invalid')
  assert.equal(url.pathname,'/events/'+event+'/command')
  assert.deepEqual(eventArtistWorkspaceSelection(Object.fromEntries(url.searchParams)),selection)
 }
 assert.throws(()=>eventArtistWorkspacePath(event,{view:'booking',bookingId:''}),{message:'Invalid artist workspace booking'})
 assert.throws(()=>eventArtistWorkspacePath(event,{view:'signing',bookingId:booking,versionId:''}),{message:'Invalid artist workspace version'})
 const form=new FormData()
 form.set(eventArtistContextField,event)
 assert.throws(()=>eventArtistContactFormScope(form),{message:'Invalid artist contacts workspace'})
 form.set('admin_artist_booking',booking)
 assert.deepEqual(eventArtistContactFormScope(form),{eventId:event,bookingId:booking})
 form.append(eventArtistContextField,event)
 assert.throws(()=>eventArtistFormEvent(form),{message:'Invalid artist workspace'})
})

test('event dossier keeps partial attendance and alert reads unknown, then displays a confirmed empty or nonempty result',()=>{
 const event='fixture-event'
 const id='crew-shift',crew={id,event_id:event,user_id:'crew-member',started_at:'2026-03-29T08:00:00Z',ended_at:'2026-03-29T08:45:00Z'}
 for(const row of [
  {data:[],count:0},
  {data:[crew],count:1},
  {data:[crew],count:1,error:false},
  {data:[crew],count:1,error:''},
  {data:[crew],count:1,error:{code:'PGRST000'}},
  {data:[crew],count:2,error:null},
 ]){
  assert.equal(exactPlannedCrewCount(row,event),null)
  assert.equal(exactWorkedCrewSummary(row,event),null)
  assert.equal(exactOperationalAlerts(row,event),null)
 }
 assert.equal(exactPlannedCrewCount({data:[],count:0,error:null},event),0)
 assert.deepEqual(exactWorkedCrewSummary({data:[crew],count:1,error:null},event),{attendedCrew:1,grossMinutes:45,hasOpenSession:false})
 assert.deepEqual(exactOperationalAlerts({data:[],count:0,error:null},event),[])
})
