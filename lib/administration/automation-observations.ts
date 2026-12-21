import {postgresJsonTimestamp} from "../postgres-json-timestamp.ts"

type AutomationRun = {id:string; completed_at:string; delivered:number; error_code:string|null}
type FollowUpTask = {id:string; title:string; status:string}
type QueryResult = {data:unknown; error:unknown}|null
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

function record(value:unknown):value is Record<string,unknown>{
 return Boolean(value)&&typeof value==='object'&&!Array.isArray(value)
}

function verifiedRows<T extends {id:string}>(result:QueryResult, valid:(row:unknown)=>row is T):T[]|null{
 if(!result||result.error||!Array.isArray(result.data))return null
 const rows:T[]=[]
 const ids=new Set<string>()
 for(const row of result.data){
  if(!valid(row)||ids.has(row.id.toLowerCase()))return null
  ids.add(row.id.toLowerCase())
  rows.push(row)
 }
 return rows
}

export function readAutomationRuns(result:QueryResult):AutomationRun[]|null{
 return verifiedRows(result,(row):row is AutomationRun=>record(row)
  &&typeof row.id==='string'&&uuid.test(row.id)
  &&postgresJsonTimestamp(row.completed_at)!==null
  &&typeof row.delivered==='number'&&Number.isSafeInteger(row.delivered)&&row.delivered>=0
  &&(row.error_code===null||(typeof row.error_code==='string'&&row.error_code.trim().length>0)))
}

export function readAutomationTasks(result:QueryResult):FollowUpTask[]|null{
 return verifiedRows(result,(row):row is FollowUpTask=>record(row)
  &&typeof row.id==='string'&&uuid.test(row.id)
  &&typeof row.title==='string'&&typeof row.status==='string'&&row.status.trim().length>0)
}


export const openAutomationTaskStatuses=["not_started","in_progress"] as const

export function readOpenAutomationTasks(result:QueryResult){
 const tasks=result?.error===null?readAutomationTasks(result):null
 if(!tasks||tasks.length>50||tasks.some(task=>!openAutomationTaskStatuses.some(status=>status===task.status)))return null
 return tasks
}
