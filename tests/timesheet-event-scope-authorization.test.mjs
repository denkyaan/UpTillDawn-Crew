import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const source=readFileSync(new URL('../app/(app)/timesheets/page.tsx',import.meta.url),'utf8')
test('timesheets cannot query event IDs outside the role-scoped event directory',()=>{
 const guard=source.indexOf('if(explicit&&(!requestedId||!eventOptions.some(event=>event.id===requestedId)))return unavailable(false,eventOptions)')
 const query=source.indexOf("s.from('timesheets').select(")
 assert.ok(guard>0&&query>guard)
 assert.match(source,/const observed=await withRequestDeadline\(4200,signal=>readCompleteRowPages\(/)
 assert.match(source,/\.eq\('event_id',eventId\)/)
 assert.match(source,/team\?query:query\.eq\('user_id',current\.id\)/)
 assert.match(source,/\.order\('id'\)\.range\(from,to\)/)
 assert.match(source,/const eventId=requestedId\?\?eventOptions\[0\]\?\.id/)
 assert.match(source,/const rows=observeEventTimesheets\(observed,eventId,team\?undefined:current\.id\)/)
 assert.match(source,/if\(!rows\)return unavailable\(true,\[\],eventId\)/)
})

test('all five paginated timesheet reads share the transport deadline with the page loop',()=>{
 for(const [scope,count] of [['timesheet_event_directory_unavailable',2],['timesheet_scope_unavailable',1],['timesheet_driving_unavailable',2]]){
  assert.equal(source.split("'"+scope+"',signal)").length-1,count,scope)
 }
 assert.match(source,/from\('driver_sessions'\)[^\n]+\.retry\(false\)\.abortSignal\(signal\)/)
 assert.match(source,/from\('work_sessions'\)[^\n]+\.retry\(false\)\.abortSignal\(signal\)/)
})

test('a late successful page after cancellation never starts another timesheet read',async()=>{
 const {readCompleteRowPages}=await import('../lib/complete-row-pages.ts')
 const controller=new AbortController()
 const waiting=Promise.withResolvers()
 const offsets=[]
 const read=readCompleteRowPages(async from=>{
  offsets.push(from)
  return waiting.promise
 },row=>row.id,'timesheet_scope_unavailable',controller.signal)
 assert.deepEqual(offsets,[0])
 const cancelled=assert.rejects(read,{message:'timesheet_scope_unavailable'})
 controller.abort()
 waiting.resolve({data:Array.from({length:500},(_,id)=>({id:String(id)})),count:501,error:null})
 await cancelled
 assert.deepEqual(offsets,[0])
})
