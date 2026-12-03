import test from 'node:test'
import assert from 'node:assert/strict'
import {qaRoleSourceProbePaths,visitReadProbeLanes} from './qa-role-source-probe-lanes.mjs'

test('all four approved read probes run, with only two and no overlapping batches',async()=>{
 const starting=[],inFlight=new Map()
 const visit=lane=>path=>new Promise(resolve=>{starting.push([lane,path]);inFlight.set(path,resolve)})
 const run=visitReadProbeLanes(visit('first'),visit('second'))
 const turn=()=>new Promise(setImmediate)
 await turn()
 assert.deepEqual(starting,[['first','/settings'],['second','/notifications']])
 inFlight.get('/notifications')()
 await turn()
 assert.equal(starting.length,2)
 inFlight.get('/settings')()
 await turn()
 assert.deepEqual(starting.slice(2),[['first','/events'],['second','/crew']])
 inFlight.get('/events')();inFlight.get('/crew')();await run
 assert.deepEqual(starting.map(([,path])=>path),qaRoleSourceProbePaths)
})

test('failure waits for active sibling and preserves a red result',async()=>{
 let finish,done=false
 const reason=Error('QA_READ_PROBE_HTTP_503')
 const run=visitReadProbeLanes(()=>{throw reason},()=>new Promise(resolve=>{finish=resolve})).finally(()=>{done=true})
 const checked=assert.rejects(run,err=>err===reason)
 await new Promise(setImmediate)
 assert.equal(done,false);finish();await checked
})
