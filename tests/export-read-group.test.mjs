import test from 'node:test'
import assert from 'node:assert/strict'
import {exportReadGroup} from '../lib/administration/export-read-group.ts'

test('parallel export reads inherit cancellation and never cancel a successful request',async()=>{
 const outer=new AbortController()
 let observed
 assert.equal(await exportReadGroup(outer.signal,async signal=>{observed=signal;return 'confirmed'}),'confirmed')
 assert.equal(observed.aborted,false)
 const reason=Error('caller cancelled before export')
 outer.abort(reason)
 assert.equal(observed.reason,reason)
 let called=false
 await assert.rejects(exportReadGroup(outer.signal,async()=>{called=true}),error=>error===reason)
 assert.equal(called,false)
})
test('a failed source cancels the group without touching the parent request',async()=>{
 const outer=new AbortController(),failure=Error('source incomplete')
 let observed
 await assert.rejects(exportReadGroup(outer.signal,async signal=>{observed=signal;throw failure}),error=>error===failure)
 assert.equal(observed.reason,failure)
 assert.equal(outer.signal.aborted,false)
})
