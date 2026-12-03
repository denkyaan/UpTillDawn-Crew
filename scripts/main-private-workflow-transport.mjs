// Alternate transport: invoke an unrouted Workflow over Cloudflare's
// authenticated control plane. Inside Cloudflare, an exact service binding
// reaches the inert Worker. Neither fixture has a publicly routable endpoint.
import {setTimeout as delay} from 'node:timers/promises'
import {privateFixtureContract} from './main-private-binding-proof.mjs'
const check=(value,code)=>{if(!value)throw Error('PRIVATE_WORKFLOW_'+code)}
const fixturePattern=/^utd-private-zero-\d{1,15}-\d{1,4}$/
const className='InertPrivateFormProof'
const terminal=['complete','errored','terminated']
const resultKeys=['status','fixtureAccepted','expectedVersion','sameLocation','twoExactCookies','followed']
export function workflowRunnerConfig(fixture) {
 check(fixturePattern.test(fixture),'FIXTURE_NAME')
 return {name:fixture+'-runner',main:'workflow-proof.mjs',compatibility_date:'2026-11-19',
  workers_dev:false,preview_urls:false,routes:[],services:[{binding:'DISPOSABLE',service:fixture}]}
}
export async function inspectBoundForm(binding,c) {
 const response=await binding.fetch(new Request(c.url,{method:'POST',redirect:'manual',
  headers:{origin:c.origin,'content-type':'application/x-www-form-urlencoded'},body:c.payload}))
 const h=response.headers
 const cookies=typeof h.getSetCookie==='function'?h.getSetCookie():
  (typeof h.getAll==='function'?h.getAll('Set-Cookie'):[])
 return {status:response.status,fixtureAccepted:h.get('x-uptilldawn-fixture-check')==='accepted',
  expectedVersion:h.get('x-uptilldawn-private-fixture')==='b',sameLocation:h.get('location')===c.location,
  twoExactCookies:cookies.length===2&&c.cookies.every(cookie=>cookies.includes(cookie)),followed:response.redirected===true}
}
export function workflowRunnerSource() {
 return [
  "import {WorkflowEntrypoint} from 'cloudflare:workers'",
  inspectBoundForm.toString(),
  'const contract='+JSON.stringify(privateFixtureContract),
  'export default {fetch:()=>new Response(null,{status:404})}',
  'export class '+className+' extends WorkflowEntrypoint {',
  " async run(_event,step){return await step.do('private-form-round-trip',{retries:{limit:0,delay:'1 second'},timeout:'15 seconds'},",
  ' async()=>JSON.stringify(await inspectBoundForm(this.env.DISPOSABLE,contract)))}',
  '}'
 ].join('\n')
}
function evidence(output) {
 check(typeof output==='string'&&output.length<=600,'OUTPUT')
 let row
 try{row=JSON.parse(output);if(typeof row==='string'&&row.length<=500)row=JSON.parse(row)}catch{check(false,'OUTPUT')}
 check(row&&Object.keys(row).length===resultKeys.length&&resultKeys.every(k=>Object.hasOwn(row,k))&&
  Number.isInteger(row.status)&&row.status>=100&&row.status<=599&&resultKeys.slice(1).every(k=>typeof row[k]==='boolean'),'OUTPUT')
 return row
}
export async function proveBindingViaWorkflow({fixture,account,token,apply,fetchImpl=fetch,sleep=delay,report=()=>{}}) {
 const config=workflowRunnerConfig(fixture)
 check(/^[a-f0-9]{32}$/i.test(account??'')&&typeof token==='string'&&token.length>15&&!/[\s\x00-\x1f\x7f]/.test(token),'CREDENTIALS')
 const base='https://api.cloudflare.com/client/v4/accounts/'+account
 const worker='/workers/scripts/'+config.name
 const workflow='/workflows/'+config.name
 const instance=workflow+'/instances/inert-proof'
 async function request(path,method='GET',body){
  const res=await fetchImpl(base+path,{method,signal:AbortSignal.timeout(6000),redirect:'error',
   headers:{Authorization:'Bearer '+token,Accept:'application/json',...(body?{'Content-Type':'application/json'}:{})},
   ...(body?{body:JSON.stringify(body)}:{})})
  if(res.status===404){check(method==='GET'||method==='DELETE','HTTP_404');return null}
  check(res.ok,'HTTP_'+res.status)
  const data=await res.json()
  check(data?.success===true,'API')
  return data.result??{}
 }
 const deleted=value=>value===null||value?.is_deleted===1
 const [existing,previous]=await Promise.all([request(worker+'/settings'),request(workflow)])
 check(existing===null&&previous===null,'NAME_COLLISION')
 let result,created=false
 try{
  await apply(config,workflowRunnerSource())
  const flags=await request(worker+'/subdomain')
  check(flags?.enabled===false&&flags?.previews_enabled===false,'PUBLIC_ROUTE_FLAG')
  const registered=await request(workflow,'PUT',{class_name:className,script_name:config.name})
  check(registered?.script_name===config.name&&registered?.class_name===className,'BINDING')
  created=true
  const started=await request(workflow+'/instances','POST',{instance_id:'inert-proof'})
  check(started?.id==='inert-proof','INSTANCE')
  for(let i=0;i<20;i++){
   const current=await request(instance)
   if(current?.status==='complete'){result=evidence(current.output);break}
   check(!terminal.includes(current?.status),'INSTANCE_FAILED')
   await sleep(2000)
  }
  check(result,'TIMEOUT')
  report(result)
  check(result.status===303&&result.fixtureAccepted&&result.expectedVersion&&result.sameLocation&&result.twoExactCookies&&!result.followed,'TRANSPORT')
 }finally{
  const cleanup=[]
  try{
   if(created){
    const current=await request(instance)
    if(current&&!terminal.includes(current.status))await request(instance+'/status','PATCH',{status:'terminate'})
   }
   await request(workflow,'DELETE')
   check(deleted(await request(workflow)),'WORKFLOW_CLEANUP')
  }catch{cleanup.push('workflow')}
  try{
   await request(worker,'DELETE')
   check(await request(worker+'/settings')===null,'RUNNER_CLEANUP')
  }catch{cleanup.push('runner')}
  report({privateWorkflowCleanup:cleanup.length===0})
  check(cleanup.length===0,'CLEANUP')
 }
 return {canonicalOriginPreserved:true,postBodyPreserved:true,manualRedirectPreserved:true,distinctHostOnlyCookies:true,
  controlPlaneInvocation:true,workflowAndRunnerRemoved:true}
}
