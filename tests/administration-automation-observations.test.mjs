import test from 'node:test'
import assert from 'node:assert/strict'
import {readAutomationRuns,readAutomationTasks} from '../lib/administration/automation-observations.ts'

const id='77aa86bc-306a-4f69-be21-2fcff741642d'
const at='2026-12-01T10:00:00Z'
const run={id,completed_at:at,delivered:3,error_code:null}
const task={id,title:'Fixture follow-up',status:'open'}
const payload=(data,error=null)=>({data,error})

for(const [name,read,row] of [['history',readAutomationRuns,run],['follow-up',readAutomationTasks,task]]){
 test(`${name} distinguishes real empty and confirmed rows from missing and malformed replies`,()=>{
  assert.deepEqual(read(payload([])),[])
  assert.deepEqual(read(payload([row])),[row])
  for(const invalid of [null,undefined,{},[null],[[]],[{}],[row,null],[row,row],[row,{...row,id:id.toUpperCase()}],[{...row,id:'wrong'}]]){
   assert.equal(read(payload(invalid)),null)
  }
  assert.equal(read(null),null)
  assert.equal(read(payload([row],{message:'transient'})),null)
 })
}

test('automation completion timestamp and counts must be genuine, explicit zero and failed jobs remain visible',()=>{
 const failed={...run,completed_at:'2026-12-01T11:00:00.123456+01:00',delivered:0,error_code:'54000'}
 assert.deepEqual(readAutomationRuns(payload([failed])),[failed])
 for(const delivered of [-1,0.5,NaN,Infinity,'0',Number.MAX_SAFE_INTEGER+1])
  assert.equal(readAutomationRuns(payload([{...run,delivered}])),null)
 for(const completed_at of [null,'','invalid','2026-12-01','2026-11-31T12:15:00Z','2026-12-01T24:00:00Z'])
  assert.equal(readAutomationRuns(payload([{...run,completed_at}])),null)
 for(const error_code of [undefined,0,' '])
  assert.equal(readAutomationRuns(payload([{...run,error_code}])),null)
})

test('follow-up requires a typed title and status before the list becomes available',()=>{
 for(const patch of [{title:null},{status:null},{status:' '}])
  assert.equal(readAutomationTasks(payload([{...task,...patch}])),null)
})
