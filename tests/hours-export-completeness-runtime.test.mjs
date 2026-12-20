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
const lead='33333333-3333-4333-8333-333333333333'
const otherLead='44444444-4444-4444-8444-444444444444'
const otherEvent='55555555-5555-4555-8555-555555555555'
const workplace='66666666-6666-4666-8666-666666666666'
const shift='77777777-7777-4777-8777-777777777777'
const scopedRows=()=>({
 work_sessions:[{...tables.work_sessions[0],shift_id:shift}],
 shifts:[{id:shift,user_id:user,event_id:event,workplace_id:workplace,status:'scheduled',
  scheduled_start:stamp,scheduled_end:'2026-12-05T13:00:00Z'}],
 workplaces:[{id:workplace,name:'Fixture post'}],
 [ops]:[...tables[ops],{id:lead,full_name:'Correct lead'},{id:otherLead,full_name:'Unrelated lead'}],
 responsible_assignments:[{id:'one',event_id:event,workplace_id:workplace,user_id:lead},
  {id:'two',event_id:otherEvent,workplace_id:workplace,user_id:otherLead}],
})

const ops='rpc/upt_visible_operational_profiles'
const tables={
 work_sessions:[{id:'one',event_id:event,user_id:user,started_at:stamp,ended_at:'2026-12-05T13:00:00Z',shift_id:null}],
 events:[{id:event,name:'Fixture event',timezone:'Europe/Brussels'}],
 [ops]:[{id:user,full_name:'Fixture name'}],
 briefings:Array.from({length:501},(_,i)=>({id:String(i).padStart(3,'0'),event_id:event,required:i===500,version:1})),
}
const reportingRows=mode=>{
 const visible=scopedRows()
 const generic={id:'global',event_id:event,required:true,version:2,workplace_id:null}
 const scoped={id:'scoped',event_id:event,required:true,version:3,workplace_id:workplace}
 const elsewhere={id:'elsewhere',event_id:event,required:true,version:1,workplace_id:shift}
 return {
  ...visible,
  events:[{id:event,name:'Night edition',timezone:null}],
  [ops]:[], // Removed profile names must not be manufactured.
  shifts:visible.shifts.map(row=>({...row,role_name:'Crew Lead'})),
  briefings:[generic,scoped,elsewhere],
  briefing_acknowledgements:[{id:'one',briefing_id:generic.id,user_id:user,version:2},
   {id:'two',briefing_id:scoped.id,user_id:user,version:mode==='confirmation-stale'?2:3}],
  tasks:[{id:'local',event_id:event,workplace_id:workplace},{id:'other',event_id:otherEvent,workplace_id:workplace}],
  task_assignments:[{id:'one',task_id:'local',user_id:user,status:mode==='confirmation-stale'?'IN PROGRESS':'COMPLETED'},
   {id:'two',task_id:'other',user_id:user,status:'IN PROGRESS'}],
  check_ins:[{id:'one',user_id:user,event_id:event,status:mode==='confirmation-stale'?'pending':'approved'}],
 }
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
  if(name.endsWith('upt_audit_export')){
   calls.push({name})
   if(mode==='stall-audit')await hold(options)
   if(mode==='audit-empty')return new Response(null,{status:204})
   if(mode==='audit-malformed')return send({acknowledged:false})
   if(mode==='audit-error')return send({message:'Unconfirmed'},403)
   return send(null)
  }
  const offset=Number(url.searchParams.get('offset')??0),limit=Number(url.searchParams.get('limit')??1000)
  calls.push({name,offset,order:url.searchParams.get('order'),select:url.searchParams.get('select'),count:h.get('prefer')})
  if(name==='work_sessions'&&['stall-read','sibling-fails'].includes(mode)&&offset===0)await hold(options)
  if(name==='break_sessions'&&mode==='sibling-fails'){await stalled;return send({message:'Source interrupted'},499)}
  if(name==='profiles'&&mode==='good')return send({message:'profiles closed',code:'42501'},403)
  const rows=name==='work_sessions'&&mode==='stall-read'
   ?Array.from({length:501},(_,index)=>({...tables.work_sessions[0],id:'fixture-'+index}))
   :(mode==='scope'?scopedRows()[name]:mode.startsWith('confirmation-')?reportingRows(mode)[name]:undefined)??tables[name]??[]
  let values=rows.slice(offset,offset+limit),count=rows.length
  if(name==='briefings'&&mode==='no-required-briefing')values=values.map(row=>({...row,required:false}))
  if(name==='work_sessions'&&mode==='short')values=[]
  if(name==='work_sessions'&&mode==='missing-end')values=values.map(row=>({...row,ended_at:''}))
  if(name==='work_sessions'&&mode==='broken-break')values=values.map(row=>({...row,ended_at:null}))
  if(name==='break_sessions'&&mode==='broken-break'){
   values=[{id:'one-break',work_session_id:'one',started_at:'2026-12-05T12:15:00Z',ended_at:''}]
   count=values.length
  }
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

for(const runtime of ['Main','Next'])for(const [mode,description] of [['inverted-shift','an inverted work interval'],['invalid-zone','an invalid event timezone'],['missing-end','an empty work end time'],['broken-break','an empty pause end time']])test(runtime+' hours export requires correction of '+description+' before download',async()=>{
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


for(const runtime of ['Main','Next'])for(const mode of ['audit-malformed','audit-empty','scope'])
test(runtime+' hours export: '+mode,async()=>{
  const {db,calls}=fixture(mode)
  globalThis.__hoursExportDB=db
  try{
   const response=runtime==='Main'?await main(db,user):await next()
   assert.equal(calls.filter(c=>c.name==='rpc/upt_audit_export').length,1,mode)
   assert.equal(response.status,mode==='audit-malformed'?503:200,mode)
   if(mode==='audit-malformed'){
    assert.equal(response.headers.get('content-disposition'),null)
    assert.equal(response.headers.get('cache-control'),'private, no-store')
    return
   }
   const workbook=new ExcelJS.Workbook()
   await workbook.xlsx.load(Buffer.from(await response.arrayBuffer()))
   if(mode==='scope'){
    const sheet=workbook.getWorksheet('Werkpleksegmenten')
    assert.equal(sheet.getCell('D2').value,'Fixture post')
    assert.equal(sheet.getCell('F2').value,'Correct lead')
   }
  }finally{delete globalThis.__hoursExportDB}
})

for(const runtime of ['Main','Next'])test(runtime+' hours export stops sibling reads immediately after a source fails',async()=>{
 const {db,calls,stalled,release}=fixture('sibling-fails')
 globalThis.__hoursExportDB=db
 try{
  const result=runtime==='Main'?main(db,user):next()
  const transportSignal=await stalled
  const response=await result
  assert.equal(response.status,503)
  assert.equal(response.headers.get('content-disposition'),null)
  assert.equal(calls.some(c=>c.name==='rpc/upt_audit_export'),false)
  assert.equal(transportSignal.aborted,true)
 }finally{release();delete globalThis.__hoursExportDB}
})

for(const runtime of ['Main','Next'])test(runtime+' work report never claims a briefing was confirmed when none was required',async()=>{
 const {db,calls}=fixture('no-required-briefing')
 globalThis.__hoursExportDB=db
 try{
  const result=runtime==='Main'?await main(db,user):await next()
  assert.equal(result.status,200)
  assert.equal(calls.filter(c=>c.name==='rpc/upt_audit_export').length,1)
  const workbook=new ExcelJS.Workbook()
  await workbook.xlsx.load(Buffer.from(await result.arrayBuffer()))
  assert.equal(workbook.getWorksheet('Werkpleksegmenten').getCell('N2').value,'N.v.t.')
 }finally{delete globalThis.__hoursExportDB}
})


test('Original hours workbook reports exact briefing versions, local tasks and approved check-in evidence',async()=>{
 for(const [mode,expected] of [
  ['confirmation-exact',['Ja','Ja','Goedgekeurd']],
  ['confirmation-stale',['Nee','Nee','Niet goedgekeurd']],
 ]){
  const {db,calls}=fixture(mode)
  globalThis.__hoursExportDB=db
  try{
   const response=await next()
   assert.equal(response.status,200)
   assert.equal(calls.filter(c=>c.name==='rpc/upt_audit_export').length,1)
   const workbook=new ExcelJS.Workbook()
   await workbook.xlsx.load(Buffer.from(await response.arrayBuffer()))
   const sheet=workbook.getWorksheet('Werkpleksegmenten')
   assert.equal(sheet.getCell('B2').value,'Night edition')
   assert.equal(sheet.getCell('C2').text,'')
   assert.equal(sheet.getCell('D2').value,'Fixture post')
   assert.equal(sheet.getCell('E2').value,'Crew Lead')
   assert.equal(sheet.getCell('F2').value,lead)
   const local=new Intl.DateTimeFormat('nl-BE',{timeZone:'Europe/Brussels',dateStyle:'short',timeStyle:'short'})
   assert.equal(sheet.getCell('G2').value,local.format(Date.parse(stamp)))
   assert.equal(sheet.getCell('H2').value,local.format(Date.parse('2026-12-05T13:00:00Z')))
   assert.deepEqual(['N2','O2','P2'].map(cell=>sheet.getCell(cell).value),expected)
  }finally{delete globalThis.__hoursExportDB}
 }
})
