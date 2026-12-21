import test from 'node:test'
import assert from 'node:assert/strict'
import {
 confirmsProviderMappingCreation,confirmsProviderMappingUpdate,readProviderMappingRows,
 resolveProviderEvent,validateProviderEventMappings,
} from '../lib/administration/provider-event-mapping.ts'
import {salesExportPeriod,salesExportTime} from '../lib/sales/recorded-time.ts'

const id='cafe0000-0000-4000-8000-000000000001'
const eventId='cafe0000-0000-4000-8000-000000000002'
const otherId='cafe0000-0000-4000-8000-000000000003'
const mapping={provider:'eventpay',externalEventId:'festival:summer-2026',eventId,enabled:true}
const row={id,provider:mapping.provider,external_event_id:mapping.externalEventId,event_id:eventId,enabled:false}

test('event mapping distinguishes a confirmed empty list from a malformed or repeated administration row',()=>{
 assert.deepEqual(readProviderMappingRows([]),[])
 assert.deepEqual(readProviderMappingRows([row,{...row,id:otherId}]),[row,{...row,id:otherId}])
 for(const value of [
  null,undefined,{},[null],[false],[[]],[{...row,id:42}],[{...row,id:'wrong'}],
  [{...row,provider:'not-connected'}],[{...row,external_event_id:42}],[{...row,external_event_id:' '}],
  [{...row,event_id:42}],[{...row,event_id:'missing'}],[{...row,enabled:'false'}],
  [row,{...row,id:id.toUpperCase()}],
 ])assert.equal(readProviderMappingRows(value),null)
})

test('provider mapping confirmation verifies exact event, provider and new disabled state before reporting a save',()=>{
 assert.equal(confirmsProviderMappingCreation({...row,event_id:eventId.toUpperCase()},mapping),true)
 for(const value of [
  null,1,[],{...row,id:42},{...row,id:'wrong'},{...row,provider:'sumup'},
  {...row,external_event_id:'winter'},{...row,event_id:null},{...row,event_id:otherId},{...row,enabled:true},
 ])assert.equal(confirmsProviderMappingCreation(value,mapping),false)
 assert.equal(confirmsProviderMappingUpdate({id:id.toUpperCase(),enabled:true},id,true),true)
 assert.equal(confirmsProviderMappingUpdate({id,enabled:false},id,false),true)
 for(const value of [null,1,[],{id:42,enabled:true},{id:'missing',enabled:true},
  {id:otherId,enabled:true},{id,enabled:'true'},{id,enabled:false},
 ])assert.equal(confirmsProviderMappingUpdate(value,id,true),false)
})

test('event mapping rejects an incomplete bulk selection and does not resolve a disabled or ambiguous event',()=>{
 const alternatives=[{...mapping,provider:'eventix'},{...mapping,provider:'sumup'}]
 assert.deepEqual(validateProviderEventMappings([mapping,...alternatives]).mappings,[mapping,...alternatives])
 for(const invalid of [null,{...mapping,provider:'other'},{...mapping,externalEventId:42},
  {...mapping,externalEventId:''},{...mapping,eventId:42},{...mapping,eventId:'unknown'},
  {...mapping,enabled:'yes'},{...mapping,enabled:false},
 ]){
  const result=validateProviderEventMappings([mapping,invalid])
  assert.deepEqual(result.mappings,[])
  assert.match(result.errors[0],/row 2$/)
 }
 assert.equal(resolveProviderEvent('eventpay',mapping.externalEventId,[mapping,...alternatives]),eventId)
 assert.equal(resolveProviderEvent('eventpay',mapping.externalEventId,[...alternatives,{...mapping,enabled:false}]),null)
 assert.equal(resolveProviderEvent('eventpay',mapping.externalEventId,[{...mapping,eventId:'broken'}]),null)
 assert.equal(resolveProviderEvent('eventpay',mapping.externalEventId,[mapping,{...mapping,eventId:otherId}]),null)
})

test('sales export retains chronological order across a repeated Belgian wall-clock hour',()=>{
 const start='2026-10-25T02:25:00.001001+02:00'
 const end='2026-10-25T02:05:00.001010+01:00'
 const exported=salesExportPeriod(start,end)
 assert.deepEqual(exported,{start:salesExportTime(start),end:salesExportTime(end)})
 assert.equal(exported.start.utc,'2026-10-25T00:25:00.001001Z')
 assert.equal(exported.end.utc,'2026-10-25T01:05:00.001010Z')
 assert.ok(exported.start.wallClock>exported.end.wallClock)
 assert.equal(salesExportPeriod(end,start),null)
})

test('sales export detects reversed microseconds and invalid period boundaries without dropping exact UTC precision',()=>{
 const earlier='2026-07-07T04:30:00.123001+02:00'
 const later='2026-07-07T02:30:00.123002Z'
 assert.equal(salesExportPeriod(earlier,later).end.utc,later)
 assert.equal(salesExportPeriod(later,earlier),null)
 assert.equal(salesExportPeriod(earlier,earlier).start.utc,'2026-07-07T02:30:00.123001Z')
 for(const invalid of [null,'','2026-02-29T04:30:00Z','2026-07-07T02:30:00']){
  assert.equal(salesExportPeriod(invalid,later),null)
  assert.equal(salesExportPeriod(earlier,invalid),null)
 }
})
