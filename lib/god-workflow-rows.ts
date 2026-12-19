export type GodWorkflowRun={
 id:number;name:string;event:string;head_sha:string;head_branch:string;
 status:string;conclusion:string|null;html_url:string;created_at:string
}

/** A run cannot be both unfinished and concluded. Unknown evidence stays unknown. */
export function hasConsistentGodWorkflowStatus(status:unknown,conclusion:unknown):boolean{
 return typeof status==='string'&&status.trim()!==''
  &&(status==='completed'?typeof conclusion==='string'&&conclusion.trim()!=='':conclusion===null)
}

/** Separate a confirmed empty listing from an incomplete provider response.
 * Callers can keep independent overview panels when one feed is unavailable. */
export function readGodWorkflowRows(value:unknown):GodWorkflowRun[]|null{
 if(!value||typeof value!=='object'||!('workflow_runs' in value))return null
 const rows=value.workflow_runs
 if(!Array.isArray(rows)||rows.length>40)return null
 if(!rows.every(row=>{
  if(!row||typeof row!=='object'||Array.isArray(row))return false
  return Number.isSafeInteger(row.id)&&row.id>0&&typeof row.name==='string'&&
   typeof row.event==='string'&&typeof row.head_branch==='string'&&
   typeof row.head_sha==='string'&&/^[a-f0-9]{40}$/.test(row.head_sha)&&
   hasConsistentGodWorkflowStatus(row.status,row.conclusion)&&
   typeof row.html_url==='string'&&typeof row.created_at==='string'
 }))return null
 return rows as GodWorkflowRun[]
}
