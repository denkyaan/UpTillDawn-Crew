const idPattern=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const id=(value:unknown):value is string=>typeof value==='string'&&idPattern.test(value)
const record=(value:unknown):value is Record<string,unknown>=>Boolean(value&&typeof value==='object'&&!Array.isArray(value))
const time=(value:unknown):value is string=>typeof value==='string'&&Number.isFinite(Date.parse(value))
type Response={data:unknown;error:unknown}
type Assignment={
 id:string;status:string;confirmed_at:string|null;portal_scope:'promotion'|null;
 tasks:{id:string;title:string;description:string|null;event_id:string|null;promotion_only:boolean}
}
type Evidence={assignment_id:string;verification_status:string;verification_details:unknown;submitted_at:string}

function assignmentRow(row:unknown):row is Assignment{
 if(!record(row)||!id(row.id)||typeof row.status!=='string'||!row.status.trim()||
   (row.confirmed_at!==null&&!time(row.confirmed_at))||(row.portal_scope!==null&&row.portal_scope!=='promotion'))return false
 const task=row.tasks
 return record(task)&&id(task.id)&&typeof task.title==='string'&&(task.description===null||typeof task.description==='string')&&
  (task.event_id===null||id(task.event_id))&&typeof task.promotion_only==='boolean'
}

export function observePromotionTaskList({data,error}:Response):Assignment[]|null{
 if(error||!Array.isArray(data)||data.length>101||!data.every(assignmentRow)||
   new Set(data.map(row=>row.id.toLowerCase())).size!==data.length)return null
 return data
}

export function observePromotionEvidenceList({data,error}:Response,assignmentIds:ReadonlySet<string>):Evidence[]|null{
 const evidenceRow=(row:unknown):row is Evidence=>record(row)&&id(row.assignment_id)&&assignmentIds.has(row.assignment_id)&&
  typeof row.verification_status==='string'&&row.verification_status.trim().length>0&&time(row.submitted_at)
 if(error||!Array.isArray(data)||data.length>1000||!data.every(evidenceRow))return null
 return data
}
