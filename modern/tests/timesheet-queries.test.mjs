import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {createClient} from '@supabase/supabase-js'

const source=new URL('../src/lib/timesheet-queries.ts',import.meta.url).href
const slot=Symbol.for('upt.timesheet-reads.fixture')
const hook=registerHooks({resolve(id,context,next){
 if(context.parentURL!==source||id!=='./supabase')return next(id,context)
 return {shortCircuit:true,url:'data:text/javascript,'+encodeURIComponent('export const supabase=()=>globalThis[Symbol.for("upt.timesheet-reads.fixture")]')}
}})
const {loadOwnTimesheets,loadReviewerTimesheets}=await import(source)
hook.deregister()

const uid='11111111-1111-4111-8111-111111111111'
const nextUid='22222222-2222-4222-8222-222222222222'
const event='33333333-3333-4333-8333-333333333333'
const sheet={id:'44444444-4444-4444-8444-444444444444',event_id:event,user_id:uid,status:'open',submitted_at:null,reviewed_at:null,rejection_reason:null,locked_at:null,created_at:'2026-12-01T12:00:00+00:00'}
function fixture(t,reply){
 const calls=[]
 globalThis[slot]=createClient('https://fixture.example.invalid','local-fake-value',{
  auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
  global:{fetch:async(url,init)=>{calls.push({url:new URL(url),...init});return reply(init)}}
 })
 t.after(()=>delete globalThis[slot])
 return calls
}
const readers=[
 {label:'employee',load:signal=>loadOwnTimesheets(uid,signal),error:'timesheet_read_denied'},
 {label:'review',load:loadReviewerTimesheets,error:'timesheet_review_read_denied'},
]

for(const {label,load,error} of readers){
 test(label+' hours read returns confirmed rows and a confirmed empty list',async t=>{
  let rows=['open','submitted','approved','rejected','locked'].map((status,i)=>({...sheet,id:sheet.id.slice(0,-1)+i,status}))
  const calls=fixture(t,()=>Response.json(rows))
  const signal=new AbortController().signal
  assert.deepEqual(await load(signal),rows)
  rows=[]
  assert.deepEqual(await load(signal),[])
  assert.equal(calls.length,2)
  for(const call of calls){
   assert.equal(call.url.pathname,'/rest/v1/timesheets')
   assert.equal(call.url.searchParams.get('user_id'),label==='employee'?'eq.'+uid:null)
   assert.equal(call.url.searchParams.get('order'),'created_at.desc')
   assert.equal(call.url.searchParams.get('limit'),'80')
   assert.equal(call.signal,signal)
   assert.equal(call.method,'GET')
  }
 })
 test(label+' hours reports an unavailable result rather than treating null, malformed or duplicate rows as confirmed',async t=>{
  let payload
  const calls=fixture(t,()=>Response.json(payload))
  for(payload of [null,{},[null],[{...sheet,event_id:null}],[{...sheet,status:'pending'}],[sheet,sheet]]){
   await assert.rejects(load(new AbortController().signal),{message:error})
  }
  assert.equal(calls.length,6)
 })
 test(label+' hours reports a database read error',async t=>{
  const calls=fixture(t,()=>Response.json({code:'42501',message:'fixture denied'},{status:403}))
  await assert.rejects(load(new AbortController().signal),{message:error})
  assert.equal(calls.length,1)
 })
}
test('own-hours view cannot use a mismatched receipt from a different selected crew member',async t=>{
 const calls=fixture(t,()=>Response.json([{...sheet,user_id:nextUid}]))
 await assert.rejects(loadOwnTimesheets(uid,new AbortController().signal),{message:'timesheet_read_denied'})
 assert.equal(calls.length,1)
})
