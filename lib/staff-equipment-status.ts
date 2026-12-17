import {withRequestDeadline} from './request-deadline.ts'

type OwnedRow = {id:string;user_id:string}
type ReadResult<T> = {data:T[]|null;error:unknown}
type Read<T> = (signal:AbortSignal)=>PromiseLike<ReadResult<T>>

type OwnedIssue=OwnedRow&{item_id:string;quantity:number;outstanding_quantity:number;notes:string|null}
type OwnedRequest=OwnedRow&{issue_id:string;quantity:number;condition:string;status:string}

function verifiedRows<T extends OwnedRow>(result:ReadResult<T>,userId:string,valid:(row:T)=>boolean):T[]{
 if(result.error!==null||!Array.isArray(result.data))throw new Error('Equipment status unavailable')
 const seen=new Set<string>()
 for(const row of result.data){
  if(!row||row.user_id!==userId||typeof row.id!=='string'||!row.id||seen.has(row.id)||!valid(row))
   throw new Error('Equipment status unavailable')
  seen.add(row.id)
 }
 return result.data
}

const isText=(value:unknown)=>typeof value==='string'&&value.length>0
const isNote=(value:unknown)=>value===null||typeof value==='string'
const isCount=(value:number,min:number)=>Number.isSafeInteger(value)&&value>=min
const requestStates=new Set(['pending','approved','rejected','cancelled'])
const conditions=new Set(['returned','damaged','missing'])

export function loadStaffEquipmentStatus<I extends OwnedIssue,R extends OwnedRequest>(
 userId:string,issues:Read<I>,requests:Read<R>,signal?:AbortSignal,timeoutMs=4500,
):Promise<[I[],R[]]>{
 return withRequestDeadline(timeoutMs,async deadline=>{
  const [issueRows,requestRows]=await Promise.all([issues(deadline),requests(deadline)])
  const pending=new Set<string>()
  return [
   verifiedRows(issueRows,userId,row=>isText(row.item_id)&&isCount(row.quantity,1)&&isCount(row.outstanding_quantity,0)&&
    row.outstanding_quantity<=row.quantity&&isNote(row.notes)),
   verifiedRows(requestRows,userId,row=>{
    if(!isText(row.issue_id)||!isCount(row.quantity,1)||!requestStates.has(row.status)||!conditions.has(row.condition))return false
    if(row.status!=='pending')return true
    if(pending.has(row.issue_id))return false
    pending.add(row.issue_id)
    return true
   }),
  ]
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
