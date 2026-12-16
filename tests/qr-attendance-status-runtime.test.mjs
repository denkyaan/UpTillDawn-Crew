import test from 'node:test'
import assert from 'node:assert/strict'
import {parseQrAttendance} from '../lib/qr-attendance-status.ts'

const shift='10000000-0000-4000-8000-000000000001'
const id='10000000-0000-4000-8000-000000000002'
const item={id,title:'Soundcheck'}
const invalid=value=>assert.throws(()=>parseQrAttendance(value),/invalid_qr_status/)

test('QR distinguishes a confirmed lack of shifts from an incomplete schedule response',()=>{
 const nextStart='2026-12-19T23:30:00Z'
 assert.deepEqual(parseQrAttendance({action:'outside_window',next_start:null}),{action:'outside_window',nextStart:null})
 assert.deepEqual(parseQrAttendance({action:'outside_window',next_start:nextStart}),{action:'outside_window',nextStart})
 for(const value of [undefined,0,'','not a time'])invalid({action:'outside_window',next_start:value})
 for(const value of [null,[],true,{},'pending'])invalid(value)
})

test('QR accepts only the confirmed shift or complete consistent briefing set',()=>{
 const single={action:'confirm_required',kind:'shift',shift_id:id,items:[item]}
 const many={action:'confirm_required',kind:'briefings',event_id:shift,count:2,items:[item,{id:shift,title:'Platform'}]}
 assert.deepEqual(parseQrAttendance(single),{action:'confirm_required',kind:'shift',items:[item]})
 assert.deepEqual(parseQrAttendance(many),{action:'confirm_required',kind:'briefings',items:many.items})
 for(const row of [{...single,items:null},{...single,items:[]},{...single,shift_id:shift},{...single,items:many.items},
  {...many,count:1},{...many,event_id:'unknown'},{...many,items:[item,item]},
  {...many,items:[item,null]},{...many,items:[item,{...item,id:shift,title:null}]},
  {...many,items:[item,{...item,id:'unknown'}]}])invalid(row)
})

test('QR recognizes start and stop decisions, including an old stop without a linked shift',()=>{
 assert.deepEqual(parseQrAttendance({action:'early_reason_required',shift_id:shift}),{action:'early_reason_required'})
 invalid({action:'early_reason_required'})
 for(const kind of ['start','stop']){
  assert.deepEqual(parseQrAttendance({action:'contact',kind,shift_id:shift}),{action:'contact',kind})
  const remote={action:'remote_required',kind,shift_id:shift,reviewer:'responsible'}
  assert.deepEqual(parseQrAttendance(remote),{action:'remote_required',kind,noResponsible:false})
  assert.deepEqual(parseQrAttendance({...remote,reviewer:'admin',no_responsible:true,
   shift_id:kind==='stop'?null:shift}),{action:'remote_required',kind,noResponsible:true})
  for(const row of [{...remote,reviewer:'admin'},{...remote,no_responsible:true},
   {...remote,reviewer:'nobody'},{...remote,shift_id:undefined}])invalid(row)
  invalid({action:'contact',kind,shift_id:null})
 }
 invalid({action:'remote_required',kind:'start',shift_id:null,reviewer:'admin',no_responsible:true})
})

test('QR requires a real request ID and a valid decision receipt',()=>{
 for(const kind of ['start','stop']){
  const pending={action:'pending',kind,request_id:id}
  assert.deepEqual(parseQrAttendance(pending),{action:'pending',kind})
  invalid({...pending,request_id:null})
  const requested={...pending,action:'requested',reviewer:'admin'}
  const result={action:'requested',kind,reviewer:'admin',early:kind==='start'}
  assert.deepEqual(parseQrAttendance(kind==='start'?{...requested,early:true}:requested),result)
  assert.deepEqual(parseQrAttendance({...requested,reviewer:'responsible',early:false}),{...result,reviewer:'responsible',early:false})
  invalid({...requested,request_id:'unknown'})
  invalid({...requested,reviewer:'owner'})
  if(kind==='start')invalid({...requested,early:'true'})
 }
 invalid({action:'pending',kind:'pause',request_id:id})
})
