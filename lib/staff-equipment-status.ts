import {withRequestDeadline} from './request-deadline.ts'

type OwnedRow = {id:string;user_id:string}
type ReadResult<T> = {data:T[]|null;error:unknown}
type Read<T> = (signal:AbortSignal)=>PromiseLike<ReadResult<T>>

function verifiedRows<T extends OwnedRow>(result:ReadResult<T>,userId:string):T[]{
 if(result.error||!Array.isArray(result.data))throw new Error('Equipment status unavailable')
 const seen=new Set<string>()
 for(const row of result.data){
  if(!row||row.user_id!==userId||typeof row.id!=='string'||!row.id||seen.has(row.id))throw new Error('Equipment status unavailable')
  seen.add(row.id)
 }
 return result.data
}

export function loadStaffEquipmentStatus<I extends OwnedRow,R extends OwnedRow>(
 userId:string,issues:Read<I>,requests:Read<R>,signal?:AbortSignal,timeoutMs=4500,
):Promise<[I[],R[]]>{
 return withRequestDeadline(timeoutMs,async deadline=>{
  const [issueRows,requestRows]=await Promise.all([issues(deadline),requests(deadline)])
  return [verifiedRows(issueRows,userId),verifiedRows(requestRows,userId)]
 },signal)
}

export type StaffEquipmentName={id:string;name:string}
export type StaffEquipmentMovement={id:string;item_id:string;movement_type:string;notes:string|null;created_at:string;quantity:number}

const equipmentRow=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value)

function optionalRows<T>(result:unknown,valid:(row:Record<string,unknown>)=>boolean):T[]|null{
 if(!equipmentRow(result)||result.error!==null||!Array.isArray(result.data))return null
 const seen=new Set<string>()
 for(const row of result.data){
  if(!equipmentRow(row)||typeof row.id!=='string'||!row.id||seen.has(row.id)||!valid(row))return null
  seen.add(row.id)
 }
 return result.data as T[]
}

export function staffEquipmentNames(result:unknown){
 return optionalRows<StaffEquipmentName>(result,row=>typeof row.name==='string'&&!!row.name.trim())
}

export function staffEquipmentMovements(result:unknown){
 return optionalRows<StaffEquipmentMovement>(result,row=>
  typeof row.item_id==='string'&&!!row.item_id&&typeof row.movement_type==='string'&&!!row.movement_type&&
  (row.notes===null||typeof row.notes==='string')&&typeof row.created_at==='string'&&Number.isFinite(Date.parse(row.created_at))&&
  typeof row.quantity==='number'&&Number.isSafeInteger(row.quantity))
}
