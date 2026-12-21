export type GodSourceWorkflowRun={id:number;name:string;head_sha:string;status:string;conclusion:string|null;html_url:string}
const sha=(value:unknown):value is string=>typeof value==='string'&&/^[a-f0-9]{40}$/i.test(value)

/** A malformed or unconfirmed run is different from an empty list for the
 * revision being reviewed. Only accept links to this repository's actual run. */
export function readGodSourceWorkflowChecks(value:unknown,expectedSha:string):GodSourceWorkflowRun[]|null{
 if(!sha(expectedSha)||!Array.isArray(value)||value.length>100)return null
 const ids=new Set<number>(),runs:GodSourceWorkflowRun[]=[]
 for(const raw of value){
  if(!raw||typeof raw!=='object'||Array.isArray(raw))return null
  const {id,name,head_sha,status,conclusion,html_url}=raw as Record<string,unknown>
  if(typeof id!=='number'||!Number.isSafeInteger(id)||id<1||ids.has(id)||
   typeof name!=='string'||!name.trim()||!sha(head_sha)||head_sha.toLowerCase()!==expectedSha.toLowerCase()||
   typeof status!=='string'||!status.trim()||
   (conclusion!==null&&(typeof conclusion!=='string'||!conclusion.trim()))||
   (status==='completed'?!conclusion:conclusion!==null)||
   typeof html_url!=='string'||html_url.toLowerCase()!=='https://github.com/denkyaan/uptilldawn-crew/actions/runs/'+id)return null
  ids.add(id)
  runs.push({id,name,head_sha,status,conclusion,html_url})
 }
 return runs
}

/** One bounded page can only represent a revision when GitHub confirms the
 * total count. A missing page must not look like there are no failing checks. */
export function readGodSourceWorkflowPage(value:unknown,expectedSha:string){
 if(!value||typeof value!=='object'||Array.isArray(value))return null
 const {total_count,workflow_runs}=value as Record<string,unknown>
 if(typeof total_count!=='number'||!Number.isSafeInteger(total_count)||
  total_count<0||total_count>100||!Array.isArray(workflow_runs)||workflow_runs.length!==total_count)return null
 const runs=readGodSourceWorkflowChecks(workflow_runs,expectedSha)
 if(!runs)return null
 return runs.map((run,i)=>({...run,path:workflow_runs[i].path,run_attempt:workflow_runs[i].run_attempt}))
}
