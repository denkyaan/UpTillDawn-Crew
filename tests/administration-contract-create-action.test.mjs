import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import ts from 'typescript'
import * as workspace from '../lib/events/event-artist-workspace.ts'
import * as receipts from '../lib/administration/platform-operation-receipts.ts'
import * as performance from '../lib/administration/booking-performance-time.ts'
import * as deadlines from '../lib/request-deadline.ts'

const source=readFileSync(new URL('../app/(app)/portals/administration/modules/artists/new/page.tsx',import.meta.url),'utf8')
const js=ts.transpileModule(source+'\nexport {createBooking}\n',{compilerOptions:{
 target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.CommonJS,
}}).outputText
const EVENT='1c234567-1234-4321-8123-123456789abc'
const OTHER_EVENT='2c234567-1234-4321-8123-123456789abc'
const AGENCY='3c234567-1234-4321-8123-123456789abc'
const BOOKING='4c234567-1234-4321-8123-123456789abc'
const BASE='/portals/administration/modules/artists'
class Navigation extends Error{constructor(path){super(path);this.path=path}}
function fixture({user={},event,agency,booking}={}){
 const reads=[],writes=[],invalidations=[],signals=[]
 const results={
  events:event??{data:{id:EVENT}},
  admin_counterparties:agency??{data:{id:AGENCY,kind:'supplier'}},
  admin_artist_bookings:booking??null,
 }
 const db={from(table){
  assert.ok(Object.hasOwn(results,table),table)
  const q={
   select(fields){q.fields=fields;return q},
   eq(field,id){assert.equal(field,'id');reads.push([table,q.fields,id]);return q},
   async maybeSingle(){return table==='admin_artist_bookings'?booking??{data:{id:writes.at(-1)?.id},error:null}:results[table]},
   retry(enabled){assert.equal(enabled,false);return q},
   abortSignal(signal){assert.ok(signal instanceof AbortSignal);signals.push([table,signal]);return q},
   insert(row){assert.equal(table,'admin_artist_bookings');writes.push(JSON.parse(JSON.stringify(row)));return q},
  }
  return q
 }}
 const exports={}
 runInNewContext(js,{exports,require(name){
  if(name==='@/lib/request-deadline')return deadlines
  if(name==='@/lib/events/event-artist-workspace')return workspace
  if(name==='@/lib/administration/booking-performance-time')return performance
  if(name==='@/lib/administration/platform-operation-receipts')return receipts
  if(name==='@/lib/administration/page-access')return {administrationPageAccess:async role=>{
   assert.equal(role,'effective')
   return {ok:true,user:{role:'administration',realIsAdmin:false,approved:true,...user},db}
  }}
  if(name==='next/navigation')return {redirect(path){throw new Navigation(path)}}
  if(name==='next/cache')return {revalidatePath:path=>invalidations.push(path)}
  return {}
 }})
 return {run(fields={}){
  const form=new FormData()
  for(const [name,value] of Object.entries({artist_name:' Fixture DJ ',event_id:EVENT,contract_context:'1',...fields}))form.set(name,value)
  return exports.createBooking(form)
 },reads,writes,invalidations,signals}
}
const failure={error:{message:'unavailable'}}
test('contract draft saves once with optional fields absent and opens the agreement in Administration',async()=>{
 const x=fixture()
 await assert.rejects(x.run(),error=>error instanceof Navigation&&error.path===BASE+'/'+x.writes[0].id+'/agreement')
 assert.deepEqual(x.reads,[['events','id',EVENT]])
 assert.match(x.writes[0].id,/^[a-f0-9-]{36}$/)
 assert.deepEqual(x.writes,[{id:x.writes[0].id,artist_name:'Fixture DJ',event_id:EVENT,agency_contact_id:null,fee_amount:null,
  performance_at:null,rider_notes:null,internal_notes:null,status:'enquiry',currency:'EUR'}])
 assert.ok(x.invalidations.includes('/portals/administration/modules/contracts'))
})
for(const kind of ['supplier','both'])test('accepts '+kind+' agency and stores canonical IDs and the UTC performance time',async()=>{
 const x=fixture({agency:{data:{id:AGENCY,kind}}})
 await assert.rejects(x.run({agency_contact_id:AGENCY.toUpperCase(),fee_amount:'125.50',performance_at:'2026-12-11T22:30:00+01:00'}),error=>error instanceof Navigation&&error.path===BASE+'/'+x.writes[0].id+'/agreement')
 assert.deepEqual(x.reads.slice(-1),[['admin_counterparties','id,kind',AGENCY]])
 assert.equal(x.writes.length,1)
 assert.equal(x.writes[0].agency_contact_id,AGENCY)
 assert.equal(x.writes[0].fee_amount,125.5)
 assert.equal(x.writes[0].performance_at,'2026-12-11T21:30:00.000Z')
})
for(const [label,agency] of [
 ['customer-only',{data:{id:AGENCY,kind:'customer'}}],
 ['missing',{data:null}],
 ['read error',failure],
 ['different identity',{data:{id:OTHER_EVENT,kind:'supplier'}}],
])test(label+' agency prevents writes and cache invalidation',async()=>{
 const x=fixture({agency})
 await assert.rejects(x.run({agency_contact_id:AGENCY}),{message:'Agency unavailable'})
 assert.equal(x.writes.length,0)
 assert.equal(x.invalidations.length,0)
})
for(const [label,fields] of [
 ['invalid agency ID',{agency_contact_id:'-'.repeat(36)}],
 ['blank artist',{artist_name:'   '}],
 ['negative fee',{fee_amount:'-0.01'}],
 ...['0.001','1e2','0x20','999999999.01',new File(['125.50'],'fee.txt')].map((fee,i)=>['invalid fee '+i,{fee_amount:fee}]),
 ['time without timezone',{performance_at:'2026-12-11T22:30'}],
])test(label+' is rejected before queries or writes',async()=>{
 const x=fixture()
 await assert.rejects(x.run(fields),{message:'Invalid booking details'})
 assert.deepEqual([x.reads.length,x.writes.length,x.invalidations.length],[0,0,0])
})
test('unavailable event prevents contract creation without loading the agency',async()=>{
 const x=fixture({event:failure})
 await assert.rejects(x.run({agency_contact_id:AGENCY}),{message:'Event unavailable'})
 assert.deepEqual(x.reads,[['events','id',EVENT]])
 assert.equal(x.writes.length,0)
})
test('failed save does not invalidate caches or navigate to a nonexistent agreement',async()=>{
 const x=fixture({booking:{error:{code:'42501'}}})
 await assert.rejects(x.run(),{message:'Booking could not be saved'})
 assert.equal(x.writes.length,1)
 assert.equal(x.invalidations.length,0)
})
test('Admin event submission rejects a different event before any queries',async()=>{
 const x=fixture({user:{role:'admin',realIsAdmin:true}})
 await assert.rejects(x.run({admin_artist_event:OTHER_EVENT}),{message:'Event unavailable'})
 assert.equal(x.reads.length,0)
 assert.equal(x.writes.length,0)
})

for(const receipt of [{data:{id:BOOKING},error:null},{data:null,error:null},failure]){
 test('original booking keeps an unknown receipt distinct and does not reload',async()=>{
  const x=fixture({booking:receipt})
  await assert.rejects(x.run(),error=>error instanceof receipts.PlatformOperationFailure&&error.kind==='unknown')
  assert.equal(x.writes.length,1)
  assert.equal(x.invalidations.length,0)
 })
}

for(const table of ['events','admin_counterparties'])test('original booking does not create an agreement after a stalled '+table+' read',async t=>{
 const response=Promise.withResolvers()
 const x=fixture(table==='events'?{event:response.promise}:{agency:response.promise})
 t.mock.timers.enable({apis:['setTimeout']})
 const result=assert.rejects(x.run({agency_contact_id:AGENCY}),error=>error.name==='TimeoutError')
 try{
  await new Promise(resolve=>setImmediate(resolve))
  const [last,signal]=x.signals.at(-1)
  assert.equal(last,table)
  assert.equal(signal.aborted,false)
  t.mock.timers.tick(3500)
  await result
  assert.equal(signal.aborted,true)
 }finally{
  response.resolve({data:table==='events'?{id:EVENT}:{id:AGENCY,kind:'supplier'},error:null})
  await result
  t.mock.timers.reset()
 }
 assert.deepEqual(x.writes,[])
 assert.deepEqual(x.invalidations,[])
})
