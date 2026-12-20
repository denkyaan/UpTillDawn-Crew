import test from 'node:test'
import assert from 'node:assert/strict'
import {hasConsistentGodWorkflowStatus,readGodWorkflowRows} from '../lib/god-workflow-rows.ts'

const raw=(status,conclusion)=>({id:42,name:'CI',event:'push',head_sha:'a'.repeat(40),
 head_branch:'main',status,conclusion,html_url:'https://example.invalid/fixture',created_at:'2026-12-17T06:00:00Z'})

test('verified workflow listings distinguish completed outcomes, active runs and an empty collection',()=>{
 const rows=[raw('completed','success'),raw('completed','neutral'),raw('queued',null),raw('waiting',null),raw('in_progress',null)]
 assert.deepEqual(readGodWorkflowRows({workflow_runs:rows}),rows)
 assert.deepEqual(readGodWorkflowRows({workflow_runs:[]}),[])
})
test('unverified or contradictory workflow results never produce a green run',()=>{
 for(const [status,conclusion] of [['queued','success'],['waiting','success'],['in_progress','failure'],
  ['completed',null],['completed',''],['completed',' '],['',null],['queued',undefined],[null,null]]){
  assert.equal(hasConsistentGodWorkflowStatus(status,conclusion),false)
  assert.equal(readGodWorkflowRows({workflow_runs:[raw('completed','success'),raw(status,conclusion)]}),null)
 }
 for(const value of [null,{}, {workflow_runs:null}, {workflow_runs:[null]}, {workflow_runs:Array(41).fill(raw('completed','success'))}])
  assert.equal(readGodWorkflowRows(value),null)
})
