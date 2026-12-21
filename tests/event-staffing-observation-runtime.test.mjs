import test from 'node:test'
import assert from 'node:assert/strict'
import {observeEventMembership,observeEventAvailability,observeEventStaffingRoster,observeEventStaffingShifts} from '../lib/events/event-staffing-observation.ts'
const pair={event_id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',user_id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'}
const availability={...pair,response:'can',setup_available:true,breakdown_available:false,queue_joined_at:null}
const read=data=>({data,error:null})

test('event membership distinguishes an empty roster, an invalid row and a duplicate member',()=>{
 assert.deepEqual(observeEventMembership(read([])),[])
 assert.deepEqual(observeEventMembership(read([pair])),[pair])
 assert.equal(observeEventMembership({data:[pair],error:{code:'PGRST000'}}),null)
 for(const value of [null,undefined,[null],[{...pair,user_id:'unknown'}],[pair,{...pair,user_id:pair.user_id.toUpperCase()}]])
  assert.equal(observeEventMembership(read(value)),null)
})

test('event availability only accepts known signed responses, queue order and the expected worker',()=>{
 assert.deepEqual(observeEventAvailability(read([]),pair.user_id),[])
 for(const row of [availability,{...availability,response:'cannot',queue_joined_at:'2034-01-03T08:00:00Z'},
   {...availability,setup_available:null,breakdown_available:null}])
  assert.deepEqual(observeEventAvailability(read([row]),pair.user_id),[row])
 for(const row of [
  {...availability,response:'pending'},{...availability,setup_available:undefined},{...availability,breakdown_available:0},
  {...availability,queue_joined_at:'not a date'},{...availability,user_id:'cccccccc-cccc-4ccc-8ccc-cccccccccccc'},
 ])assert.equal(observeEventAvailability(read([row]),pair.user_id),null)
 assert.equal(observeEventAvailability(read([availability,availability])),null)
})

test('roster observation keeps a confirmed empty list distinct from a missing or contradictory identity',()=>{
 const person={id:pair.user_id,full_name:'Fictieve medewerker',preferred_workplace_id:null}
 assert.deepEqual(observeEventStaffingRoster(read([person])),[person])
 assert.deepEqual(observeEventStaffingRoster(read([])),[])
 for(const data of [null,[null],[{...person,full_name:42}],[{...person,preferred_workplace_id:'unknown'}],
  [person,{...person,id:person.id.toUpperCase()}]])
  assert.equal(observeEventStaffingRoster(read(data)),null)
 assert.equal(observeEventStaffingRoster({data:[person],error:{code:'timeout'}}),null)
})

test('schedule observation cannot interpret invalid periods, duplicate shifts or missing rows as clear',()=>{
 const shift={...pair,id:pair.event_id,workplace_id:pair.user_id,
  scheduled_start:'2034-01-03T08:00:00Z',scheduled_end:'2034-01-03T11:00:00Z',role_name:'Fixture',status:'scheduled',shift_kind:'setup',response_status:'accepted'}
 assert.deepEqual(observeEventStaffingShifts(read([shift])),[shift])
 assert.deepEqual(observeEventStaffingShifts(read([])),[])
 for(const data of [null,[null],[shift,shift],[{...shift,scheduled_end:shift.scheduled_start}],
  [{...shift,scheduled_end:'invalid'}],[{...shift,user_id:'unknown'}],[{...shift,role_name:undefined}],
  [{...shift,status:false}],[{...shift,shift_kind:'unknown'}]])
  assert.equal(observeEventStaffingShifts(read(data)),null)
 assert.equal(observeEventStaffingShifts({data:[shift],error:{code:'timeout'}}),null)
})

test('Original event staffing keeps named and unnamed roster rows and accepts schedule kinds independently',()=>{
 const place='cccccccc-cccc-4ccc-8ccc-cccccccccccc'
 const crew={id:pair.user_id,full_name:null,preferred_workplace_id:place}
 assert.deepEqual(observeEventStaffingRoster(read([crew])),[crew])
 const slots=['event','setup','breakdown',null].map((shift_kind,i)=>({...pair,id:'d8800000-0000-4000-8000-00000000000'+(i+1),
  workplace_id:place,scheduled_start:'2028-02-29T22:00:00+01:00',scheduled_end:'2028-03-01T02:00:00+01:00',
  role_name:'Fixture crew',status:'scheduled',shift_kind,response_status:'pending'}))
 assert.deepEqual(observeEventStaffingShifts(read(slots)),slots)
 for(const patch of [{scheduled_start:false},{scheduled_end:null},{event_id:null},{workplace_id:42}]){
  assert.equal(observeEventStaffingShifts(read([{...slots[0],...patch}])),null)
 }
 const availabilityRow={...availability,queue_joined_at:null}
 assert.deepEqual(observeEventAvailability(read([availabilityRow])),[availabilityRow])
 assert.equal(observeEventAvailability(read([{...availabilityRow,queue_joined_at:213}])),null)
})

test('staffing shows exact schedule and response states without inventing time or queue order',()=>{
 const shift={...pair,id:pair.event_id,workplace_id:pair.user_id,
  scheduled_start:'2028-02-29T22:00:00.123456+01:00',scheduled_end:'2028-02-29T21:00:00.123457Z',
  role_name:'Crew planning',status:'scheduled',shift_kind:'setup',response_status:'accepted'}
 for(const response_status of ['pending','accepted','declined']){
  const row={...shift,response_status}
  assert.deepEqual(observeEventStaffingShifts(read([row])),[row])
 }
 for(const fields of [
  {response_status:null},{response_status:'tentative'},{scheduled_start:'2028-02-30T12:00:00Z',scheduled_end:'2028-03-02T18:00:00Z'},
  {scheduled_end:'2028-02-29T21:00:00.123455Z'},{scheduled_end:'2028-02-29T21:00:00.123456Z'},
 ]){
  assert.equal(observeEventStaffingShifts(read([{...shift,...fields}])),null)
 }
 for(const [queue_joined_at,valid] of [['2028-02-29T22:00:00.123456+01:00',true],['2028-02-30T22:00:00Z',false],
  ['2028-02-29T22:00:00',false],['2028-02-29',false]]){
  const row={...availability,queue_joined_at}
  assert.deepEqual(observeEventAvailability(read([row])),valid?[row]:null)
 }
})
