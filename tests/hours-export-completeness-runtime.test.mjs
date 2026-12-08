import test from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {resolve} from 'node:path'
import {build} from 'esbuild'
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
const plugin={name:'signed-hours-fixture',setup(b){
 b.onResolve({filter:/^@\/lib\/supabase\/crew-server$/},()=>({path:'sdk',namespace:'signed-hours-fixture'}))
 b.onLoad({filter:/.*/,namespace:'signed-hours-fixture'},()=>({contents:'export const createClient=async()=>globalThis.__hoursExportDB'}))
 b.onResolve({filter:/^@\//},args=>b.resolve(resolve(process.cwd(),args.path.slice(2)),{kind:args.kind,resolveDir:process.cwd()}))
}}
async function exported(entry,key){
 const {outputFiles}=await build({entryPoints:[entry],platform:'node',bundle:true,format:'cjs',write:false,
  external:['exceljs','next/server'],plugins:[plugin]})
 const mod={exports:{}}
 new Function('module','exports','require',outputFiles[0].text)(mod,mod.exports,createRequire(import.meta.url))
 return mod.exports[key]
}
function fixture(mode){
 const calls=[]
 const fetch=async(raw,options)=>{
  const url=new URL(raw)
  assert.equal(url.origin,'http://127.0.0.1:55323','no real database access')
  const h=new Headers(options.headers)
  const name=url.pathname.replace('/rest/v1/','')
  const send=(data,status=200,headers={})=>Response.json(data,{status,headers})
  if(name.endsWith('upt_is_admin')||name.endsWith('upt_is_approved'))return send(mode!=='denied')
  if(name.endsWith('upt_audit_export')){calls.push({name});return send(mode==='audit-error'?{message:'Unconfirmed'}:null,mode==='audit-error'?403:200)}
  const offset=Number(url.searchParams.get('offset')??0),limit=Number(url.searchParams.get('limit')??1000)
  calls.push({name,offset,order:url.searchParams.get('order'),select:url.searchParams.get('select'),count:h.get('prefer')})
  if(name==='profiles'&&mode==='good')return send({message:'profiles closed',code:'42501'},403)
  const rows=tables[name]??[]
  let values=rows.slice(offset,offset+limit),count=rows.length
  if(name==='work_sessions'&&mode==='short')values=[]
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
 db.auth.getUser=async()=>({data:{user:{id:user}},error:null})
 return {db,calls}
}
test('both hours export runtime paths refuse incomplete payroll source data and keep the signed audit',async t=>{
 const next=await exported('app/api/uptilldawn/export/route.ts','GET')
 const main=await exported('modern/src/api/native-original-xlsx-exports.ts','nativeWorkSessionsXlsx')
 for(const runtime of ['Main','Next'])await t.test(runtime,async()=>{
  for(const mode of ['short','duplicate','moved-count','missing-count','failed-read','denied','audit-error','good']){
   const {db,calls}=fixture(mode)
   globalThis.__hoursExportDB=db
   try{
    const response=runtime==='Main'?await main(db,user):await next()
    assert.equal(response.status,mode==='good'?200:mode==='denied'?403:503,mode)
    assert.equal(response.headers.get('cache-control'),'private, no-store',mode)
    assert.equal(calls.filter(c=>c.name==='rpc/upt_audit_export').length,+(mode==='good'||mode==='audit-error'),mode)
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
