type JobReader=(path:string)=>Promise<unknown>
type WorkflowRun={
 id:number;event:string;head_branch?:string;head_sha:string;status:string;conclusion:string|null;
}
const sha=/^[a-f0-9]{40}$/
const maxJobPage=30
const jobStates=new Set(['queued','requested','waiting','pending','in_progress','completed'])
const raw=(value:unknown):value is Record<string,unknown>=>Boolean(value&&typeof value==='object'&&!Array.isArray(value))

/** Shared by the hosted read paths and both incident closure routes. A green
 * audit-only workflow deliberately skips the publication job. */
export async function inspectMainPublications<T extends WorkflowRun>(runs:T[]|null,read:JobReader){
 if(!runs)return {latest:null,successful:[] as T[],available:false}
 const candidates=runs.filter(run=>Number.isSafeInteger(run.id)&&run.id>0&&
  run.event==='workflow_run'&&run.head_branch==='main'&&sha.test(run.head_sha))
 if(new Set(candidates.map(run=>run.id)).size!==candidates.length)
  return {latest:null,successful:[] as T[],available:false}
 const relevant=candidates.sort((a,b)=>b.id-a.id).slice(0,3)
 let available=true
 const results=await Promise.all(relevant.map(async run=>{
  try{
   const body=await read('/actions/runs/'+run.id+'/jobs?per_page='+maxJobPage)
   if(!raw(body)||!Array.isArray(body.jobs)||body.jobs.length>maxJobPage||
      (Object.hasOwn(body,'total_count')&&body.total_count!==body.jobs.length)){available=false;return null}
   const jobs=body.jobs.filter(job=>raw(job)&&job.name==='Publiceer Main'&&job.run_id===run.id)
   if(jobs.length!==1){available=false;return null}
   const job=jobs[0]
   if(typeof job.status!=='string'||!jobStates.has(job.status)||
      (job.status==='completed'?typeof job.conclusion!=='string'||!job.conclusion.trim():job.conclusion!==null)){
    available=false;return null
   }
   if(job.conclusion==='skipped')return null
   const display={...run,status:job.status,conclusion:job.conclusion}
   // A selected job alone is insufficient if the enclosing exact workflow
   // failed verification or is still running.
   const succeeded=run.status==='completed'&&run.conclusion==='success'&&job.status==='completed'&&job.conclusion==='success'
   return {display,succeeded,original:run}
  }catch{available=false;return null}
 }))
 return {
  latest:results.find(row=>row!==null)?.display??null,
  successful:available?results.filter(row=>row?.succeeded===true).flatMap(row=>row?[row.original]:[]):[],
  available,
 }
}
