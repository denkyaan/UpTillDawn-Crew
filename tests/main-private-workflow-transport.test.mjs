import {test} from 'node:test'
import assert from 'node:assert/strict'
import {inertWorkerSource,privateFixtureContract} from '../scripts/main-private-binding-proof.mjs'
import {inspectBoundForm,proveBindingViaWorkflow,workflowRunnerConfig,workflowRunnerSource} from '../scripts/main-private-workflow-transport.mjs'

const fixture='utd-private-zero-101-2',runner=fixture+'-runner'
const clean={status:303,fixtureAccepted:true,expectedVersion:true,sameLocation:true,twoExactCookies:true,followed:false}
test('inert runner binds only the scratch Worker and checks actual 303 + two cookies',async()=>{
 const config=workflowRunnerConfig(fixture)
 assert.deepEqual(config.services,[{binding:'DISPOSABLE',service:fixture}])
 assert.equal(config.workers_dev,false);assert.equal(config.preview_urls,false);assert.deepEqual(config.routes,[])
 assert.throws(()=>workflowRunnerConfig('uptilldawn-main'),/FIXTURE_NAME/)
 const worker=(await import('data:text/javascript,'+encodeURIComponent(inertWorkerSource('b')))).default
 assert.deepEqual(await inspectBoundForm(worker,privateFixtureContract),clean)
 const regex=/^import .*?\n/
 const generated=workflowRunnerSource().replace(regex,'class WorkflowEntrypoint{constructor(env){this.env=env}}\n')
 const {InertPrivateFormProof}=await import('data:text/javascript,'+encodeURIComponent(generated))
 const result=await new InertPrivateFormProof({DISPOSABLE:worker}).run({}, {do:async(_name,_opts,fn)=>fn()})
 assert.deepEqual(JSON.parse(result),clean)
})
function harness({output=clean,collision=false,neverFinishes=false}={}){
 let script=collision,workflow=false,active=false
 const cleanup=[],reports=[]
 const root='/client/v4/accounts/'+'0'.repeat(32)
 const api=async(raw,input)=>{
  const url=new URL(raw)
  assert.equal(url.origin,'https://api.cloudflare.com')
  assert.equal(input.redirect,'error')
  const respond=result=>Response.json({success:true,result})
  const absent=()=>new Response(null,{status:404})
  const path=url.pathname.slice(root.length)
  if(path==='/workers/scripts/'+runner+'/settings')return script?respond({}):absent()
  if(path==='/workers/scripts/'+runner+'/subdomain')return respond({enabled:false,previews_enabled:false})
  if(path==='/workers/scripts/'+runner&&input.method==='DELETE'){cleanup.push('runner');script=false;return respond({})}
  if(path==='/workflows/'+runner){
   if(input.method==='PUT'){workflow=true;const row=JSON.parse(input.body);assert.deepEqual(row,{class_name:'InertPrivateFormProof',script_name:runner});return respond(row)}
   if(input.method==='DELETE'){cleanup.push('workflow');workflow=false;return respond({})}
   return workflow?respond({}):absent()
  }
  if(path==='/workflows/'+runner+'/instances'&&input.method==='POST'){
   assert.deepEqual(JSON.parse(input.body),{instance_id:'inert-proof'});active=neverFinishes
   return respond({id:'inert-proof'})
  }
  if(path.endsWith('/inert-proof/status')){
   assert.equal(input.method,'PATCH');assert.deepEqual(JSON.parse(input.body),{status:'terminate'})
   active=false;cleanup.push('terminate');return respond({status:'terminated'})
  }
  assert.equal(path,'/workflows/'+runner+'/instances/inert-proof')
  return respond({status:active?'running':'complete',output:JSON.stringify(output)})
 }
 return {cleanup,reports,run:()=>proveBindingViaWorkflow({fixture,account:'0'.repeat(32),token:'fixed-unit-test-token',
  apply:async config=>{assert.equal(config.name,runner);script=true},fetchImpl:api,sleep:async()=>{},report:row=>reports.push(row)})}
}
test('control plane success verifies exact cleanup and never requests a public URL',async()=>{
 const h=harness();const result=await h.run()
 assert.equal(result.controlPlaneInvocation,true);assert.equal(result.workflowAndRunnerRemoved,true)
 assert.deepEqual(h.cleanup,['workflow','runner'])
 assert.deepEqual(h.reports,[clean,{privateWorkflowCleanup:true}])
})
test('unproven transport fails closed and only owned fixtures are removed',async()=>{
 const fail=harness({output:{...clean,status:403}})
 await assert.rejects(fail.run(),/PRIVATE_WORKFLOW_TRANSPORT/)
 assert.deepEqual(fail.cleanup,['workflow','runner'])
 const timed=harness({neverFinishes:true})
 await assert.rejects(timed.run(),/PRIVATE_WORKFLOW_TIMEOUT/)
 assert.deepEqual(timed.cleanup,['terminate','workflow','runner'])
 const existing=harness({collision:true})
 await assert.rejects(existing.run(),/PRIVATE_WORKFLOW_NAME_COLLISION/)
 assert.deepEqual(existing.cleanup,[])
})
