import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {existsSync} from 'node:fs'
import {nativeWorkSessionsXlsx as main} from '../modern/src/api/native-original-xlsx-exports.ts'
import {createClient} from '@supabase/supabase-js'
import ExcelJS from 'exceljs'

const event='11111111-1111-4111-8111-111111111111'
const user='22222222-2222-4222-8222-222222222222'
const stamp='2026-12-05T12:00:00Z'
const ops='rpc/upt_visible_operational_profiles'
const tables={
 work_sessions:[{id:'one',event_id:event,user_id:user,started_at:stamp,ended_at:'2026-12-05T13:00:00Z',shift_id:null}],
 events:[{id:event,name:'Fixture event',timezone:'Europe/Brussels'}],
 [ops]:[{id:user,full_name:'Fixture name'}],
 briefings:Array.from({length:501},(_,i)=>({id:String(i).padStart(3,'0'),event_id:event,required:i===500,version:1})),
}
const source=new URL('../app/api/uptilldawn/export/route.ts',import.meta.url)
const libRoot=new URL('../lib/',import.meta.url).href
const hooks=registerHooks({resolve(id,context,next){
 const parent=context.parentURL??''
 if(parent===source.href||parent.startsWith(libRoot)){
  if(id==='@/lib/supabase/crew-server')return {
   url:'data:text/javascript,export const createClient=async()=>globalThis.__hoursExportDB',shortCircuit:true,
  }
  if(id==='next/server')return next('next/server.js',context)
  if(id.startsWith('@/lib/'))return next(new URL(id.slice(6)+'.ts',libRoot).href,context)
  if(id.startsWith('.')&&!/\.[a-z]+$/i.test(id)){
   const candidate=new URL(id+'.ts',parent)
   if(existsSync(candidate))return next(candidate.href,context)
  }
 }
 return next(id,context)
}})
const {GET:next}=await import(source.href).finally(()=>hooks.deregister())

function fixture(mode){
 const calls=[]
 let started,release
 const stalled=new Promise(resolve=>{started=resolve})
 const hold=options=>new Promise(resolve=>{release=resolve;started(options.signal)})

 const fetch=async(raw,options)=>{
  const url=new URL(raw)
  assert.equal(url.origin,'http://127.0.0.1:55323','no real database access')
  const h=new Headers(options.headers)
  const name=url.pathname.replace('/rest/v1/','')
  const send=(data,status=200,headers={})=>Response.json(data,{status,headers})
  if(name.endsWith('upt_is_admin')&&mode==='access-error')return send({message:'Fixture interrupted'},499)
  if(name.endsWith('upt_is_admin')&&mode==='access-malformed')return send({not:'a confirmation'})
  if(name.endsWith('upt_is_admin')||name.endsWith('upt_is_approved'))return send(mode!=='denied')
  if(name.endsWith('upt_audit_export')){calls.push({name});if(mode==='stall-audit')await hold(options);return send(mode==='audit-error'?{message:'Unconfirmed'}:null,mode==='audit-error'?403:200)}
  const offset=Number(url.searchParams.get('offset')??0),limit=Number(url.searchParams.get('limit')??1000)
  calls.push({name,offset,order:url.searchParams.get('order'),select:url.searchParams.get('select'),count:h.get('prefer')})
  if(name==='work_sessions'&&mode==='stall-read'&&offset===0)await hold(options)
  if(name==='profiles'&&mode==='good')return send({message:'profiles closed',code:'42501'},403)
  const rows=name==='work_sessions'&&mode==='stall-read'
   ?Array.from({length:501},(_,index)=>({...tables.work_sessions[0],id:'fixture-'+index}))
   :tables[name]??[]
  let values=rows.slice(offset,offset+limit),count=rows.length
  if(name==='work_sessions'&&mode==='short')values=[]
  if(name==='work_sessions'&&mode==='inverted-shift')values=values.map(row=>({...row,ended_at:'2026-12-05T11:00:00Z'}))
  if(name==='events'&&mode==='invalid-zone')values=values.map(row=>({...row,timezone:'Fixture/Invalid-zone'}))
  if(name==='briefings'&&offset>0){
   if(mode==='duplicate')values=[rows[4]]
   if(mode==='moved-count')count++
   if(mode==='failed-read')return send({message:'unavailable'},499)
  }
  const exact=h.get('prefer')?.includes('count=exact')
  const visibleTotal=mode==='missing-count'&&name==='check_ins'?'*':count
  return send(values,200,exact?{'content-range':values.length?`${offset}-${offset+values.length-1}/${visibleTotal}`:`*/${visibleTotal}`}:{})
 }
 const db=createClient('http://127.0.0.1:55323','fixture-only',{global:{fetch},auth:{persistSession:false,autoRefreshToken:false}})
 db.auth.getUser=async()=>({data:{user:{id:user}},error:mode==='session-error'?{message:'session unavailable'}:null})
 return {db,calls,stalled,release:()=>release?.()}
}
test('both hours export runtime paths refuse incomplete payroll source data and keep the signed audit',async t=>{
 for(const runtime of ['Main','Next'])await t.test(runtime,async()=>{
  for(const mode of ['short','duplicate','moved-count','missing-count','failed-read','denied','access-error','access-malformed','audit-error','good']){
   const {db,calls}=fixture(mode)
   globalThis.__hoursExportDB=db
   try{
    const response=runtime==='Main'?await main(db,user):await next()
    assert.equal(response.status,mode==='good'?200:mode==='denied'?403:503,mode)
    assert.equal(response.headers.get('cache-control'),'private, no-store',mode)
    assert.equal(calls.filter(c=>c.name==='rpc/upt_audit_export').length,+(mode==='good'||mode==='audit-error'),mode)
    if(mode.startsWith('access-'))assert.deepEqual(calls,[])
    if(mode!=='good'){assert.equal(response.headers.get('content-disposition'),null);continue}
    const workbook=new ExcelJS.Workbook()
    await workbook.xlsx.load(Buffer.from(await response.arrayBuffer()))
    assert.equal(workbook.getWorksheet('Werkpleksegmenten').getCell('C2').value,'Fixture name')
    assert.equal(workbook.getWorksheet('Werkpleksegmenten').getCell('N2').value,'Nee','the last page contains a mandatory briefing')
    assert.equal(workbook.getWorksheet('Werkpleksegmenten').rowCount,2)
    assert.ok(calls.every(c=>c.name!=='profiles'))
    assert.ok(calls.some(c=>c.name===ops&&c.select==='id,full_name'))
    assert.ok(calls.some(c=>c.name==='work_sessions'&&c.order==='started_at.asc,id.asc'))
    assert.ok(calls.some(c=>c.name==='briefings'&&c.offset===500))
    assert.ok(calls.every(c=>c.name==='rpc/upt_audit_export'||c.count?.split(',').includes('count=exact')))
   }finally{delete globalThis.__hoursExportDB}
  }
 })
})

for(const runtime of ['Main','Next'])for(const [mode,description] of [['inverted-shift','an inverted work interval'],['invalid-zone','an invalid event timezone']])test(runtime+' hours export requires correction of '+description+' before download',async()=>{
 const {db,calls}=fixture(mode)
 globalThis.__hoursExportDB=db
 try{
  const response=runtime==='Main'?await main(db,user):await next()
  assert.equal(response.status,409)
  assert.equal(response.headers.get('content-disposition'),null)
  assert.equal(response.headers.get('cache-control'),'private, no-store')
  assert.equal(await response.text(),'Tijdregistraties vereisen correctie voor export.')
  assert.equal(calls.filter(c=>c.name==='work_sessions').length,1)
  assert.equal(calls.some(c=>c.name==='rpc/upt_audit_export'),false)
 }finally{delete globalThis.__hoursExportDB}
})

test('Next hours export fails an uncertain session closed before any payroll reads or audit',async()=>{
 const {db,calls}=fixture('session-error')
 globalThis.__hoursExportDB=db
 try{
  const response=await next()
  assert.equal(response.status,401)
  assert.equal(response.headers.get('content-disposition'),null)
  assert.deepEqual(calls,[])
 }finally{delete globalThis.__hoursExportDB}
})

for(const runtime of ['Main','Next'])for(const [mode,trigger] of [['stall-read','deadline'],['stall-audit','navigation']]){
 test(runtime+' hours export releases a stalled '+mode.slice(6)+' after '+trigger+' without sending a workbook',async t=>{
  const {db,calls,stalled,release}=fixture(mode)
  globalThis.__hoursExportDB=db
  t.after(()=>delete globalThis.__hoursExportDB)
  const controller=new AbortController()
  if(trigger==='deadline')t.mock.timers.enable({apis:['setTimeout']})
  const request=new Request('https://crew.fixture.invalid/api/uptilldawn/export',{signal:controller.signal})
  let settled=false
  const pending=(runtime==='Main'?main(db,user,request.signal):next(request)).then(value=>{settled=true;return value})
  const querySignal=await stalled
  if(trigger==='deadline')t.mock.timers.tick(27_000)
  else controller.abort()
  await new Promise(setImmediate)
  const endedWithoutNetwork=settled
  release()
  const response=await pending
  await new Promise(setImmediate)
  assert.equal(endedWithoutNetwork,true)
  assert.equal(querySignal?.aborted,true)
  assert.equal(response.status,503)
  assert.equal(response.headers.get('content-disposition'),null)
  assert.equal(response.headers.get('cache-control'),'private, no-store')
  assert.equal(calls.filter(c=>c.name==='rpc/upt_audit_export').length,mode==='stall-audit'?1:0)
  if(mode==='stall-read')assert.deepEqual(calls.filter(c=>c.name==='work_sessions').map(c=>c.offset),[0])
  assert.equal(calls.filter(c=>c.name==='work_sessions').length,1)
  if(runtime==='Main'&&mode==='stall-read')assert.equal(calls.some(c=>c.name==='events'),false)
 })
}
