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
