import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {administrationCsvResponse} from '../modern/src/api/native-administration-exports.ts'

const nextRoute=new URL('../app/api/administration/payroll/export/route.ts',import.meta.url)
const access=new URL('../lib/administration/access.ts',import.meta.url)
const hook=registerHooks({resolve(id,ctx,next){
 if(ctx.parentURL===nextRoute.href||ctx.parentURL===access.href){
  if(id==='next/server')return next('next/server.js',ctx)
  if(id==='server-only')return {url:'data:text/javascript,export {}',shortCircuit:true}
  if(id==='@/lib/actions/auth')return {url:'data:text/javascript,export const getCurrentUser=async()=>globalThis.__payrollFixture.user',shortCircuit:true}
  if(id==='@/lib/supabase/crew-server')return {url:'data:text/javascript,export const createClient=async()=>globalThis.__payrollFixture.db',shortCircuit:true}
  if(id.startsWith('@/lib/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,ctx)
 }
 return next(id,ctx)
}})
const {GET}=await import(nextRoute.href).finally(()=>hook.deregister())

const event='abcdef00-0000-4000-8000-000000000001'
const other='abcdef00-0000-4000-8000-000000000002'
const row={
 session_id:'fixture-session',event_id:event,event_name:'Testevent, zaal "A"',user_id:'fixture-staff',
 full_name:'Fictieve medewerker',timesheet_status:'approved',
 started_at:'2026-03-16T18:00:00Z',ended_at:'2026-03-16T20:00:00Z',
 gross_seconds:7200,break_seconds:900,net_seconds:6300,
}

async function request(runtime,{eventId=event,data=[row],granted=true,permissionError=null,snapshotError=null,user={id:'fixture-operator'}}={}){
 const calls=[]
 const db={async rpc(name,args){
  calls.push([name,args])
  if(name==='upt_can_manage_administration')return {data:granted,error:permissionError}
  assert.equal(name,'upt_administration_payroll_rows')
  assert.deepEqual(args,{p_event:eventId})
  return {data,error:snapshotError}
 }}
 if(runtime==='Main')return {res:await administrationCsvResponse(db,'payroll',eventId),calls}
 const url=new URL('http://127.0.0.1/api/administration/payroll/export')
 if(eventId!==null)url.searchParams.set('event',eventId)
 globalThis.__payrollFixture={db,user}
 try{return {res:await GET(new Request(url)),calls}}
 finally{delete globalThis.__payrollFixture}
}
async function rejected(res,status,error){
 assert.equal(res.status,status)
 assert.equal(res.headers.get('content-disposition'),null,'no payroll download for a rejected export')
 assert.deepEqual(await res.json(),{error},'response must not contain row details')
}

for(const runtime of ['Main','Next']){
 test(runtime+' payroll never downloads a wholly different event',async()=>{
  const {res,calls}=await request(runtime,{data:[{...row,event_id:other,event_name:'Other testevent'}]})
  await rejected(res,409,'invalid_payroll_data')
  assert.deepEqual(calls,[['upt_can_manage_administration',undefined],['upt_administration_payroll_rows',{p_event:event}]])
 })
 test(runtime+' rejects a mixed or incomplete event snapshot without partial output',async()=>{
  for(const event_id of [other,undefined,123]){
   const {res}=await request(runtime,{data:[row,{...row,session_id:'fixture-second',event_id}]})
   await rejected(res,409,'invalid_payroll_data')
  }
 })
 test(runtime+' exports all approved and locked rows for only the selected event',async()=>{
  const {res}=await request(runtime,{eventId:event.toUpperCase(),data:[row,{...row,event_id:event.toUpperCase(),session_id:'fixture-locked',timesheet_status:'locked',full_name:null}]})
  assert.equal(res.status,200)
  assert.equal(res.headers.get('content-disposition'),'attachment; filename="approved-payroll-'+event.toUpperCase()+'.csv"')
  assert.equal(res.headers.get('content-type'),'text/csv; charset=utf-8')
  assert.equal(res.headers.get('cache-control'),'private, no-store')
  assert.equal(res.headers.get('x-content-type-options'),'nosniff')
  const rows=(await res.text()).trimEnd().split('\r\n')
  assert.equal(rows.length,3)
  assert.match(rows[1],/"Testevent, zaal ""A""".*"1\.750000"/)
  assert.match(rows[2],/^"fixture-locked".*;"";"locked"/)
 })
 test(runtime+' keeps denied, uncertain, invalid and empty exports distinct',async()=>{
  for(const [fixture,status,error] of [
   [{granted:false},403,'access_denied'],
   [{permissionError:{message:'fixture grant unavailable'}},503,'access_denied'],
   [{eventId:null},422,'event_required'],
   [{eventId:'fixture-invalid'},422,'event_required'],
  ]){
   const {res,calls}=await request(runtime,fixture)
   await rejected(res,status,error)
   assert.deepEqual(calls,[['upt_can_manage_administration',undefined]])
  }
  for(const [fixture,status,error] of [
   [{data:[]},422,'no_approved_timesheets'],
   [{snapshotError:{message:'fixture read unavailable'}},409,'payroll_unavailable'],
   [{data:[{...row,timesheet_status:'submitted'}]},409,'invalid_payroll_data'],
  ]){
   const {res,calls}=await request(runtime,fixture)
   await rejected(res,status,error)
   assert.equal(calls.length,2)
  }
 })
}

test('anonymous Next request cannot read grants or payroll',async()=>{
 const {res,calls}=await request('Next',{user:null})
 await rejected(res,401,'access_denied')
 assert.deepEqual(calls,[])
})

test('Next payroll stops a cancelled read once and can download a fresh confirmed snapshot',{timeout:5_000},async()=>{
 const entered=Promise.withResolvers(),reply=Promise.withResolvers()
 const calls=[]
 let aborted,downloads=0
 const db={rpc(name,args){
  calls.push(name)
  if(name==='upt_can_manage_administration')return Promise.resolve({data:true,error:null})
  assert.equal(name,'upt_administration_payroll_rows')
  assert.deepEqual(args,{p_event:event})
  if(++downloads===2)return Promise.resolve({data:[row],error:null})
  return Object.assign(reply.promise,{
   retry(value){assert.equal(value,false);return this},
   abortSignal(signal){aborted=signal;entered.resolve();return this},
  })
 }}
 globalThis.__payrollFixture={db,user:{id:'fixture-operator'}}
 try{
  const path='https://fixture.invalid/api/administration/payroll/export?event='+event
  const controller=new AbortController()
  const pending=GET(new Request(path,{signal:controller.signal}))
  await entered.promise
  controller.abort()
  await rejected(await pending,409,'payroll_unavailable')
  assert.equal(aborted.aborted,true)
  reply.resolve({data:[row],error:null})
  assert.equal(downloads,1)
  const fresh=await GET(new Request(path))
  assert.equal(fresh.status,200)
  assert.equal(fresh.headers.get('content-disposition'),'attachment; filename="approved-payroll-'+event+'.csv"')
  assert.deepEqual(calls,['upt_can_manage_administration','upt_administration_payroll_rows',
   'upt_can_manage_administration','upt_administration_payroll_rows'])
 }finally{delete globalThis.__payrollFixture}
})

test('Next payroll refuses unavailable snapshot shapes and oversized approved exports without an attachment',async()=>{
 for(const data of [null,{rows:[row]},Array.from({length:10_001},()=>row)]){
  const {res,calls}=await request('Next',{data})
  await rejected(res,413,'export_too_large')
  assert.deepEqual(calls.at(-1),['upt_administration_payroll_rows',{p_event:event}])
 }
 const {res}=await request('Next')
 assert.equal(res.status,200)
 assert.match(await res.text(),/"fixture-session"/)
})
