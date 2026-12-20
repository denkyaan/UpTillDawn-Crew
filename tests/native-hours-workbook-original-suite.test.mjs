import test from 'node:test'
import assert from 'node:assert/strict'
import ExcelJS from 'exceljs'
import {nativeWorkSessionsXlsx} from '../modern/src/api/native-original-xlsx-exports.ts'

const key=n=>'d7500000-0000-4000-8000-'+String(n).padStart(12,'0')
const [actor,user,lead,event,bar,doors,shift,session]=[1,2,3,4,5,6,7,8].map(key)
const start='2026-03-01T22:00:00Z',end='2026-03-02T02:00:00Z'
const scheduled={id:shift,event_id:event,user_id:user,workplace_id:bar,role_name:'Bar Crew',status:'assigned',scheduled_start:start,scheduled_end:end}
const source={
 work_sessions:[{id:session,event_id:event,user_id:user,shift_id:shift,started_at:start,ended_at:end}],
 shifts:[scheduled],
 events:[{id:event,name:'Fixture Night',timezone:null}],
 profiles:[{id:user,full_name:'Fictieve Élodie'}],
 workplaces:[{id:bar,name:'Bar'},{id:doors,name:'Entrance'}],
 responsible_assignments:[{id:key(12),event_id:event,workplace_id:bar,user_id:lead}],
 break_sessions:[{id:key(13),work_session_id:session,started_at:'2026-03-01T22:30:00Z',ended_at:'2026-03-01T23:45:00Z'}],
}
const exact=data=>({data,error:null})
function fixture({tables=source,audit=exact(null),page}={}){
 const calls=[]
 function query(table){
  const filters={}
  const q={
   select(columns,options){filters.columns=columns;filters.options=options;return q},
   order(column){(filters.order??=[]).push(column);return q},
   range(from,to){filters.range=[from,to];return q},
   retry(value){assert.equal(value,false);return q},
   abortSignal(signal){
    assert.equal(signal.aborted,false)
    calls.push(['page',table,filters])
    const [from,to]=filters.range
    const records=tables[table]??[]
    return Promise.resolve(page?.(table,records)??{data:records.slice(from,to+1),count:records.length,error:null})
   },
  }
  return q
 }
 return {calls,db:{
  from:query,
  rpc(name,args,options){
   calls.push(['rpc',name])
   if(name==='upt_visible_operational_profiles'){
    assert.deepEqual(options,{get:true,count:'exact'})
    return query('profiles')
   }
   if(name==='upt_is_approved'||name==='upt_is_admin'){
    if(name==='upt_is_admin')assert.deepEqual(args,{uid:actor})
    return Promise.resolve(exact(true))
   }
   assert.equal(name,'upt_audit_export')
   return {retry(flag){assert.equal(flag,false);return this},async abortSignal(signal){
    assert.equal(signal.aborted,false)
    return typeof audit==='function'?audit():audit
   }}
  },
 }}
}
async function workbook(desk){
 const response=await nativeWorkSessionsXlsx(desk.db,actor)
 assert.equal(response.status,200)
 assert.equal(response.headers.get('cache-control'),'private, no-store')
 assert.equal(response.headers.get('content-disposition'),'attachment; filename="uptilldawn-uren.xlsx"')
 assert.deepEqual(desk.calls.at(-1),['rpc','upt_audit_export'])
 const book=new ExcelJS.Workbook()
 await book.xlsx.load(await response.arrayBuffer())
 return book
}

test('Original native work hours preserves decimal break precision, absent optional labels and verified obligations in the workbook',async()=>{
 const briefing={id:key(14),event_id:event,workplace_id:bar,required:true,version:2}
 const task={id:key(15),event_id:event,workplace_id:null}
 const assignment={id:key(16),task_id:task.id,user_id:user,status:'COMPLETED'}
 for(const [tables,wanted] of [
  [source,['N.v.t.','N.v.t.','Niet goedgekeurd']],
  [{...source,workplaces:[],profiles:[],briefings:[briefing],tasks:[task],
   task_assignments:[{...assignment,status:'PENDING'}]},['Nee','Nee','Niet goedgekeurd']],
  [{...source,briefings:[briefing],tasks:[task],task_assignments:[assignment],
   briefing_acknowledgements:[{id:key(17),briefing_id:briefing.id,user_id:user,version:1}],
   check_ins:[{id:key(18),user_id:user,event_id:event,status:'approved'}]},['Nee','Ja','Goedgekeurd']],
  [{...source,briefings:[{...briefing,workplace_id:null}],tasks:[task],
   briefing_acknowledgements:[{id:key(17),briefing_id:briefing.id,user_id:user,version:2}]},['Ja','N.v.t.','Niet goedgekeurd']],
 ]){
  const f=fixture({tables})
  const book=await workbook(f)
  assert.deepEqual(book.worksheets.map(s=>s.name),['Werkpleksegmenten','Toelichting'])
  const sheet=book.worksheets[0]
  assert.equal(sheet.rowCount,2)
  const row=sheet.getRow(2)
  assert.equal(row.getCell(2).value,'Fixture Night')
  assert.equal(row.getCell(3).value,tables.profiles.length?'Fictieve Élodie':null)
  assert.equal(row.getCell(4).value,tables.workplaces.length?'Bar':null)
  assert.equal(row.getCell(5).value,'Bar Crew')
  assert.equal(row.getCell(6).value,lead,'a responsible name missing from the source uses its reference, not another person')
  assert.deepEqual([9,10,11,12,13].map(i=>row.getCell(i).value),[4,1,0.25,3.75,'Niet vastgesteld'])
  assert.deepEqual([14,15,16].map(i=>row.getCell(i).value),wanted)
  assert.deepEqual(f.calls.find(entry=>entry[1]==='work_sessions')[2].order,['started_at','id'])
 }
})

test('Original native work hours only delivers a complete audited workbook after an explicit retry',async()=>{
 for(const [opts,want,audits] of [
  [{page:table=>table==='break_sessions'?{data:[],count:1,error:null}:null},503,0],
  [{page:table=>table==='briefing_acknowledgements'?{data:null,count:null,error:{code:'PGRST000'}}:null},503,0],
  [{tables:{...source,events:[{id:event,name:'Fixture Night',timezone:'Unassigned/Timezone'}]}},409,0],
  [{tables:{...source,work_sessions:[{...source.work_sessions[0],ended_at:''}]}},409,0],
  [{audit:exact(true)},503,1],
  [{audit:{data:null,error:{code:'PGRST000'}}},503,1],
  [{audit:()=>{throw new Error('Temporary audit transport outage')}},503,1],
 ]){
  const f=fixture(opts)
  const response=await nativeWorkSessionsXlsx(f.db,actor)
  assert.equal(response.status,want)
  assert.equal(response.headers.get('content-disposition'),null)
  assert.equal(f.calls.filter(([,name])=>name==='upt_audit_export').length,audits)
 }
 const refreshed=fixture({tables:{...source,profiles:[{id:user,full_name:'Updated Name'},{id:lead,full_name:'Shift Lead'}]}})
 const next=await workbook(refreshed)
 assert.deepEqual([3,6].map(i=>next.worksheets[0].getRow(2).getCell(i).value),['Updated Name','Shift Lead'])
})

test('Original native work hours refuses oversized output and never audits an unsent workbook',async()=>{
 const epoch=Date.parse(start)
 const iso=offset=>new Date(epoch+offset*60_000).toISOString()
 const sessions=Array.from({length:8000},(_,i)=>({...source.work_sessions[0],id:'fixture-session-'+i,
  started_at:iso(i*2),ended_at:iso(i*2+2)}))
 const transitions=sessions.map(({id},i)=>({id:'fixture-transfer-'+i,work_session_id:id,to_workplace_id:doors,confirmed_at:iso(i*2+1)}))
 for(const [tables,want] of [
  [{...source,work_sessions:sessions,workplace_transitions:transitions,break_sessions:[]},409],
  [{...source,events:[{id:event,name:'N'.repeat(32768),timezone:'Europe/Brussels'}]},413],
 ]){
  const desk=fixture({tables})
  const response=await nativeWorkSessionsXlsx(desk.db,actor)
  assert.equal(response.status,want)
  assert.equal(response.headers.get('content-disposition'),null)
  assert.equal(desk.calls.some(([,name])=>name==='upt_audit_export'),false)
 }
 const corrected=await workbook(fixture({tables:{...source,work_sessions:sessions.slice(0,1),workplace_transitions:transitions.slice(0,1),break_sessions:[]}}))
 const detail=corrected.getWorksheet('Werkpleksegmenten')
 assert.equal(detail.rowCount,3)
 assert.deepEqual([2,3].map(i=>detail.getRow(i).getCell(4).value),['Bar','Entrance'])
 assert.deepEqual([2,3].map(i=>detail.getRow(i).getCell(9).value),[1/60,1/60])
})
