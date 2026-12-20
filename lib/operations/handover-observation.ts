import {postgresJsonTimestamp} from '../postgres-json-timestamp.ts'
import type {Database,Json} from '../../types/crew-database'

type Functions=Database['public']['Functions']
type HandoverRow=Functions['upt_shift_handovers']['Returns'][number]
type CandidateRow=Functions['upt_handover_candidates']['Returns'][number]
type InventoryRow=Functions['upt_shift_handover_inventory_snapshots']['Returns'][number]
type Read<Row>={data:Row[]|null;error:unknown}|null

const text=(value:unknown):value is string=>typeof value==='string'&&value.trim().length>0
const nullableText=(value:unknown)=>value===null||typeof value==='string'
const nullableDate=(value:unknown)=>value===null||postgresJsonTimestamp(value)!==null

function observedRows<Row extends object>(read:Read<Row>,key:(row:Row)=>unknown,valid:(row:Row)=>boolean){
 if(read?.error!==null||!Array.isArray(read.data))return null
 const ids=new Set<string>()
 for(const row of read.data){
  if(!row||typeof row!=='object'||Array.isArray(row))return null
  const id=key(row)
  if(!text(id)||ids.has(id.toLowerCase())||!valid(row))return null
  ids.add(id.toLowerCase())
 }
 return read.data
}

export function observeShiftHandovers(read:Read<HandoverRow>){
 return observedRows(read,row=>row.id,row=>
  text(row.event_id)&&text(row.workplace_id)&&text(row.outgoing_responsible_id)&&
  (row.incoming_responsible_id===null||text(row.incoming_responsible_id))&&
  [row.outgoing_name,row.incoming_name,row.equipment_notes,row.notes].every(nullableText)&&
  ['draft','ready','accepted'].includes(row.status)&&
  Array.isArray(row.open_task_ids)&&row.open_task_ids.every(text)&&
  Array.isArray(row.open_incident_ids)&&row.open_incident_ids.every(text)&&
  postgresJsonTimestamp(row.created_at)!==null&&postgresJsonTimestamp(row.updated_at)!==null&&
  nullableDate(row.ready_at)&&nullableDate(row.accepted_at)&&
  (row.status!=='ready'||row.ready_at!==null)&&
  (row.status!=='accepted'||row.accepted_at!==null))
}

const metrics=['item_count','issued_quantity','damaged_quantity','missing_quantity','low_stock_count'] as const
function validSnapshot(snapshot:Json){
 if(!snapshot||typeof snapshot!=='object'||Array.isArray(snapshot))return false
 // Older/unsent drafts have a deliberate empty snapshot.
 if(Object.keys(snapshot).length===0)return true
 return postgresJsonTimestamp(snapshot.captured_at)!==null&&metrics.every(key=>{
  const count=snapshot[key]
  return typeof count==='number'&&Number.isSafeInteger(count)&&count>=0
 })
}

export function observeHandoverInventory(read:Read<InventoryRow>){
 return observedRows(read,row=>row.handover_id,row=>validSnapshot(row.inventory_snapshot))
}

export function observeHandoverCandidates(read:Read<CandidateRow>,actorId:string){
 return observedRows(read,row=>row.user_id,row=>row.user_id.toLowerCase()!==actorId.toLowerCase()&&nullableText(row.full_name))
}
