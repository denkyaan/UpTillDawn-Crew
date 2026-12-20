import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {staffTaskReadRows,staffTaskShiftScope} from '../lib/crew/staff-task-observation.ts'

const now=Date.parse('2030-07-07T10:00:00Z')
const id='50000000-0000-4000-8000-000000000001'
const sibling='50000000-0000-4000-8000-000000000002'
const closed='50000000-0000-4000-8000-000000000003'
const event={id,end_at:'2030-07-07T11:00:00Z'}
const shift={event_id:id,scheduled_start:'2030-07-07T09:00:00Z',scheduled_end:'2030-07-07T11:00:00Z'}
const ok=data=>({data,error:null})

test('Staff task reads distinguish a confirmed empty list from an interrupted or malformed source',()=>{
 for(const data of [[{id}],[]]){
  assert.equal(staffTaskReadRows(ok(data)),data)
  assert.equal(staffTaskReadRows({data}),null)
  assert.equal(staffTaskReadRows({data,error:false}),null)
  assert.equal(staffTaskReadRows({data,error:{code:'PGRST000'}}),null)
 }
 for(const data of [null,undefined,{},[null],[[]],[1]])assert.equal(staffTaskReadRows(ok(data)),null)
 const client=readFileSync(new URL('../components/crew/staff-tasks-client.tsx',import.meta.url),'utf8')
 assert.match(client,/staffTaskShiftScope\(events,memberships,shifts,now\)/)
 assert.match(client,/staffTaskReadRows\(tasks\),checklistRows=staffTaskReadRows\(checks\)/)
})

test('Staff task scope keeps confirmed no-shift and open-shift decisions distinct from five kinds of scheduling failures',()=>{
 const valid=[ok([event]),ok([{event_id:id}]),ok([shift])]
 for(const [index,answer] of valid.entries())for(const incomplete of [
  {data:answer.data},{data:answer.data,error:false},{data:answer.data,error:{code:'PGRST000'}},ok(null),ok([null]),
 ]){
  const read=[...valid];read[index]=incomplete
  assert.equal(staffTaskShiftScope(...read,now),null)
 }
 assert.equal(staffTaskShiftScope(ok([{...event,end_at:'invalid'}]),valid[1],valid[2],now),null)
 assert.equal(staffTaskShiftScope(valid[0],ok([{}]),valid[2],now),null)
 assert.equal(staffTaskShiftScope(valid[0],valid[1],ok([{...shift,scheduled_start:shift.scheduled_end,scheduled_end:shift.scheduled_start}]),now),null)
 for(const [events,members,shifts,want] of [
  [[],[],[],{open:false,eventIds:new Set()}],
  [[event],[],[shift],{open:false,eventIds:new Set()}],
  [[event],[{event_id:id}],[],{open:true,eventIds:new Set()}],
  [[event],[{event_id:id}],[{...shift,scheduled_start:'2030-07-07T10:01:00Z'}],{open:true,eventIds:new Set()}],
  [[event],[{event_id:id}],[shift],{open:true,eventIds:new Set([id])}],
  [[{...event,end_at:'2030-07-07T09:59:59Z'}],[{event_id:id}],[shift],{open:false,eventIds:new Set()}],
  [[event,{...event,id:sibling},{...event,id:closed,end_at:'2030-07-07T09:59:59Z'}],
   [{event_id:id},{event_id:sibling},{event_id:closed}],[shift,{...shift,event_id:closed},{...shift,event_id:sibling}],
   {open:true,eventIds:new Set([id,sibling])}],
 ]){
  assert.deepEqual(staffTaskShiftScope(ok(events),ok(members),ok(shifts),now),want)
 }
})
