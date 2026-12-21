import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {evaluateReleaseEvidence,readIncidentDeploymentEvidence,verifiedIncidentNote} from '../lib/god-mode-resolution-evidence.ts'

const SHA_A='a'.repeat(40)
const SHA_B='b'.repeat(40)
const report={id:'00000000-0000-4000-8000-00000000e2e1',status:'failed',created_at:'2026-11-12T10:00:00.000Z',last_reported_at:'2026-11-12T10:00:00.000Z',reported_count:1}
const run=(sha=SHA_A,env='main',updated='2026-11-12T10:30:00.000Z')=>({
 id:12345,head_sha:sha,status:'completed',conclusion:'success',
 event:env==='main'?'workflow_run':'workflow_dispatch',run_attempt:1,
 created_at:'2026-11-12T10:20:00.000Z',updated_at:updated,
})
function check(args={}){return evaluateReleaseEvidence({environment:'main',sha:SHA_A,report,runs:[run()],...args})}
const gt=(m)=>'2026-11-12T10:'+m+':00Z'
const jobStep=(name,number,start,end)=>({name,number,status:'completed',conclusion:'success',started_at:gt(start),completed_at:gt(end)})
const prodJob=(sha=SHA_A)=>({name:'deploy',run_id:12345,run_attempt:1,status:'completed',conclusion:'success',steps:[
 jobStep('Deploy production Worker',23,23,24),
 jobStep('Deploy public Worker alias',24,24,25),
 jobStep('Production public-surface smoke',26,27,28),
 jobStep('Verify exact live Production marker',27,28,29),
 jobStep('Retain verified Production rollout evidence',28,29,29),
 jobStep('Record successfully verified production release '+sha,29,29,30),
]})
const jobsPath='/actions/runs/12345/attempts/1/jobs?per_page=30'

test('God Mode: only the confirmed latest Main deployment can close an incident',()=>{
 assert.deepEqual(check(),{ok:true,runId:12345,sha:SHA_A,environment:'main'})
 assert.deepEqual(check({runs:[run(SHA_B),run(SHA_A,'main','2026-11-12T10:25:00.000Z')]}).ok,false)
 assert.equal(check({sha:SHA_B}).ok,false)
 assert.equal(check({runs:[]}).ok,false)
})

test('God Mode: a deployment that pre-dates the error is NOT repair evidence',()=>{
 assert.equal(check({runs:[run(SHA_A,'main','2026-11-12T09:58:00.000Z')]}).ok,false)
 assert.equal(check({runs:[run(SHA_A,'main','invalid time')]}).ok,false)
 assert.equal(check({report:{...report,created_at:'not a date'}}).ok,false)
})

test('God Mode will not close a report that recurred after rollout or during deployment',()=>{
 const repeat={...report,last_reported_at:gt(28),reported_count:2}
 const deployed={...run(SHA_A),created_at:gt(20),updated_at:gt(30)}
 assert.equal(check({report:repeat,runs:[deployed]}).ok,false)
 assert.equal(evaluateReleaseEvidence({environment:'production',sha:SHA_A,report:repeat,
  productionCurrentSha:SHA_A,runs:[{...run(SHA_B,'production'),published_sha:SHA_A,rollout_started_at:gt(23)}]}).ok,false)
 assert.equal(check({report:{...repeat,last_reported_at:gt(19)},runs:[deployed]}).ok,true)
 assert.equal(check({report:{...repeat,last_reported_at:'unknown'},runs:[deployed]}).ok,false)
})

test('God Mode: a pending or failed deploy cannot be presented as a repair',()=>{
 for(const status of ['in_progress','queued','completed']){
  const item={...run(),status,conclusion:status==='completed'?'failure':null}
  assert.equal(check({runs:[item]}).ok,false)
 }
 assert.equal(check({runs:[{...run(),event:'workflow_dispatch'}]}).ok,false,'Manual Main run is not a deployed workflow_run')
})

test('God Mode: reject invalid SHAs and already resolved reports',()=>{
 for(const sha of ['bad','A'.repeat(39),'abc'.repeat(20),'z'.repeat(40),''])
  assert.equal(check({sha}).ok,false)
 for(const status of ['resolved','auto_resolved'])
  assert.equal(check({report:{...report,status}}).ok,false)
})

test('God Mode: production requires independently confirmed live tag and production deploy',()=>{
 const candidate={environment:'production',sha:SHA_B,report,runs:[{...run(SHA_A,'production'),published_sha:SHA_B,rollout_started_at:gt(23)}],productionCurrentSha:SHA_B}
 assert.deepEqual(evaluateReleaseEvidence(candidate),{ok:true,runId:12345,sha:SHA_B,environment:'production',runAttempt:1})
 for(const override of [
  {productionCurrentSha:SHA_A},
  {productionCurrentSha:null},
  {runs:[run(SHA_B,'main')]},
  {runs:[{...run(SHA_B,'production','2026-11-11T10:30:00.000Z'),published_sha:SHA_B,rollout_started_at:gt(23)}]},
 ]){
  assert.equal(evaluateReleaseEvidence({...candidate,...override}).ok,false)
 }
})

test('Maker accepts differently cased copies of the same commit, not a different release',()=>{
 const mixed='Ab'.repeat(20),canonical=mixed.toLowerCase()
 assert.deepEqual(check({sha:mixed,runs:[run(canonical)]}),{ok:true,runId:12345,sha:canonical,environment:'main'})
 assert.equal(check({sha:mixed,runs:[run(SHA_B)]}).ok,false)
 const production={environment:'production',sha:mixed,report,productionCurrentSha:canonical,
  runs:[{...run(SHA_B,'production'),published_sha:canonical,rollout_started_at:gt(23)}]}
 assert.deepEqual(evaluateReleaseEvidence(production),{ok:true,runId:12345,sha:canonical,environment:'production',runAttempt:1})
 assert.equal(evaluateReleaseEvidence({...production,productionCurrentSha:SHA_B}).ok,false)
 assert.equal(evaluateReleaseEvidence({...production,runs:[{...production.runs[0],published_sha:SHA_B}]}).ok,false)
})

test('God Mode: resolving a report requires a real manually entered retest and verified release',()=>{
 const api=readFileSync('app/api/god/error-reports/route.ts','utf8')
 const ui=readFileSync('components/god-mode/god-studio.tsx','utf8')
 assert.match(api,/evaluateReleaseEvidence\(\{/)
 assert.match(api,/upt_god_open_error_report.*p_report:body.reportId/)
 assert.match(api,/p_note:verifiedIncidentNote\(body\.note,evidence\)/)
 assert.match(api,/p_expected_last_reported_at:report\.last_reported_at/)
 assert.match(api,/min\(30\)\.max\(4000\)/)
 assert.match(api,/sha:z\.string\(\)\.regex/)
 assert.match(ui,/Reproductie- en herstelbewijs/)
 assert.match(ui,/Gedeployde commit-SHA/)
 assert.match(ui,/HERSTEL CONTROLEREN/)
 assert.match(ui,/BEVESTIG GECONTROLEERD HERSTEL/)
 assert.doesNotMatch(ui,/Maker heeft de gemelde fout na controle als opgelost gemarkeerd/)
 assert.doesNotMatch(ui,/OPGELOST MARKEREN/)
})

test('Maker publication loader preserves production pinned SHA mismatch as unverified, not closed',async()=>{
 const paths=[]
 const evidence=await readIncidentDeploymentEvidence('production',async path=>{
  paths.push(path)
  if(path.endsWith('/production-current'))return {object:{sha:SHA_A}}
  if(path===jobsPath)return {total_count:1,jobs:[{...prodJob(),steps:[]}]}
  return {workflow_runs:[{...run(SHA_B,'production'),head_branch:'main'}]}
 })
 assert.equal(evaluateReleaseEvidence({environment:'production',sha:SHA_A,report,...evidence}).ok,false)
 assert.deepEqual(paths,['/actions/workflows/deploy-cloudflare.yml/runs?per_page=50','/git/ref/tags/production-current',jobsPath])
})
test('Maker opens a linked log diagnosis only in its own signed environment and surfaces write failure',()=>{
 const ui=readFileSync('components/god-mode/god-studio.tsx','utf8')
 const api=readFileSync('app/api/god/text-execution/route.ts','utf8')
 assert.match(ui,/<MakerLogs key=\{environment\} environment=\{environment\} onDiagnose=\{\(reportId,prompt\)=>\{\s*if\(environment===localEnvironment&&!pendingTextAiResult&&!busy\)\{\s*if\(reportId\)selectErrorReport\(reportId,prompt\)/)
 assert.match(api,/confirmMakerWorking\(body.errorReportId,request.signal,[\s\S]*?upt_god_error_report_mark_working[\s\S]*?upt_god_open_error_report[\s\S]*?if\(receipt!==200\)return studioResponse\(\{code:'incident_status_unconfirmed'/)
})

test('verified production release is bound to the exact successful workflow step, not dispatch SHA or tag only',async()=>{
 const job=prodJob()
 const [worker,alias,smoke,marker,upload,step]=job.steps
 const read=async jobs=>readIncidentDeploymentEvidence('production',async path=>{
  if(path.endsWith('/production-current'))return {object:{sha:SHA_A}}
  if(path===jobsPath)return {total_count:jobs.length,jobs}
  return {workflow_runs:[{...run(SHA_B,'production'),head_branch:'main'}]}
 })
 const decision=async jobs=>evaluateReleaseEvidence({environment:'production',sha:SHA_A,report,...await read(jobs)})
 assert.deepEqual(await decision([job]),{ok:true,runId:12345,sha:SHA_A,environment:'production',runAttempt:1})
 for(const wrong of [
  {...job,run_id:99999},{...job,run_attempt:2},{...job,conclusion:'failure'},
  {...job,steps:[worker,alias,smoke,marker,upload,{...step,conclusion:'skipped'}]},
  {...job,steps:prodJob(SHA_B).steps},
  {...job,steps:[worker,alias,smoke,step]},
  {...job,steps:[worker,alias,smoke,marker,step]},
  {...job,steps:[worker,alias,smoke,marker,{...upload,conclusion:'failure'},step]},
  {...job,steps:[...job.steps,step]},
  {...job,steps:[alias,smoke,marker,upload,step]},
  {...job,steps:[worker,{...alias,started_at:gt(23)},smoke,marker,upload,step]},
  {...job,steps:[worker,alias,smoke,marker,upload,{...step,completed_at:gt(31)}]},
  {...job,steps:[{...worker,started_at:null},alias,smoke,marker,upload,step]},
  {...job,steps:[{...worker,number:40},alias,smoke,marker,upload,step]},
 ])assert.equal((await decision([wrong])).ok,false)
 const workflow=readFileSync('.github/workflows/deploy-cloudflare.yml','utf8')
 const smokeIndex=workflow.indexOf('Production public-surface smoke')
 const proof=workflow.indexOf('Record successfully verified production release')
 assert.ok(smokeIndex>0&&proof>smokeIndex)
 assert.match(workflow.slice(proof,proof+150),/\$\{\{ inputs\.release_sha \|\| github\.sha \}\}/)
})

test('God Mode never closes on an older production tag after an unverified rollout',async()=>{
 const saved={...run(SHA_A,'production'),head_branch:'main'}
 const later={...run(SHA_B,'production','2026-11-12T10:36:00.000Z'),
  id:12346,head_branch:'main',created_at:'2026-11-12T10:32:00.000Z'}
 const job=prodJob()
 const resolve=async attempts=>{
  const paths=[]
  const evidence=await readIncidentDeploymentEvidence('production',async path=>{
   paths.push(path)
   if(path.endsWith('/production-current'))return {object:{sha:SHA_A}}
   if(path===jobsPath)return {total_count:1,jobs:[job]}
   return {workflow_runs:attempts}
  })
  return {paths,decision:evaluateReleaseEvidence({environment:'production',sha:SHA_A,report,...evidence})}
 }
 const failed={...later,conclusion:'failure'}
 for(const unverified of [
  failed,{...later,conclusion:'cancelled'},{...later,status:'in_progress',conclusion:null},
  {...later,status:'queued',conclusion:null,created_at:'2026-11-12T10:19:00.000Z',updated_at:'2026-11-12T10:20:00.000Z'},
  {...failed,created_at:saved.created_at,updated_at:saved.updated_at}, // provider timestamp ties don't make an earlier run current
 ]){
  const result=await resolve([saved,unverified])
  assert.equal(result.decision.ok,false,`unverified attempt ${unverified.status}/${unverified.conclusion}`)
  assert.deepEqual(result.paths,['/actions/workflows/deploy-cloudflare.yml/runs?per_page=50'])
 }
 for(const unrelatedOrOlder of [
  {...failed,head_branch:'preview'},{...failed,event:'push'},
  {...failed,id:12344,created_at:'2026-11-12T10:10:00.000Z',updated_at:'2026-11-12T10:15:00.000Z'},
 ]){
  assert.deepEqual((await resolve([unrelatedOrOlder,saved])).decision,
   {ok:true,runId:saved.id,sha:SHA_A,environment:'production',runAttempt:1})
 }
})

test('God Mode never treats production verification finished after the report as a later rollout',async()=>{
 const happenedDuringRelease={...report,created_at:'2026-11-12T10:26:00Z'}
 const evidence=await readIncidentDeploymentEvidence('production',async path=>{
  if(path.endsWith('/production-current'))return {object:{sha:SHA_A}}
  if(path===jobsPath)return {total_count:1,jobs:[prodJob()]}
  return {workflow_runs:[{...run(SHA_B,'production'),head_branch:'main',run_attempt:1}]}
 })
 for(const created_at of [gt(23),happenedDuringRelease.created_at,gt(28),gt(29)])
  assert.equal(evaluateReleaseEvidence({environment:'production',sha:SHA_A,report:{...report,created_at,last_reported_at:created_at},...evidence}).ok,false)
 assert.equal(evaluateReleaseEvidence({environment:'production',sha:SHA_A,report:{...report,created_at:gt(22),last_reported_at:gt(22)},...evidence}).ok,true)
})


test('a long verification note does not erase the exact published SHA, job or attempt',()=>{
 const note=verifiedIncidentNote('a'.repeat(4000),{ok:true,environment:'production',sha:SHA_B,runId:123,runAttempt:2})
 assert.equal(note.length,4000)
 const suffix=' | production deployment verified: '+SHA_B+' / GitHub Actions #123 / attempt 2'
 assert.ok(note.endsWith(suffix))
 const unicode=verifiedIncidentNote('🙂'.repeat(2500),{ok:true,environment:'production',sha:SHA_B,runId:123,runAttempt:2})
 assert.equal(Array.from(unicode).length,2500+suffix.length)
 assert.ok(unicode.endsWith(suffix))
})


test('a later attempted Main publication blocks older evidence, but an audit-only skip does not',async()=>{
 const original={...run(),head_branch:'main'}
 const later={...original,id:12346,head_sha:SHA_B,created_at:gt(31),updated_at:gt(32)}
 for(const [status,conclusion,allowed] of [['completed','skipped',true],['completed','failure',false],['in_progress',null,false]]){
  const evidence=await readIncidentDeploymentEvidence('main',async path=>{
   if(path.includes('/workflows/'))return {workflow_runs:[{...later,status,conclusion:conclusion==='skipped'?'success':conclusion},original]}
   const isLater=path.includes('/12346/')
   return {jobs:[{run_id:isLater?later.id:original.id,name:'Publiceer Main',
    status:isLater?status:'completed',conclusion:isLater?conclusion:'success'}]}
  })
  assert.equal(check(evidence).ok,allowed)
 }
})

for(const environment of ['main','production']){
 test(environment+' incident evidence stops an interrupted lookup without a follow-up read',async t=>{
  const controller=new AbortController()
  if(environment==='main')t.mock.timers.enable({apis:['setTimeout']})
  const paths=[]
  let giveReply,signal
  let settled=false
  const listing={workflow_runs:[{...run(SHA_A,environment),head_branch:'main'}]}
  const result=readIncidentDeploymentEvidence(environment,(path,attempt)=>{
   paths.push(path)
   if(environment==='production'&&paths.length===1)return Promise.resolve(listing)
   signal=attempt
   return new Promise(resolve=>{giveReply=resolve})
  },controller.signal).catch(error=>error).then(value=>{settled=true;return value})
  await new Promise(setImmediate)
  assert.equal(typeof giveReply,'function')
  if(environment==='main')t.mock.timers.tick(10_000)
  else controller.abort()
  await new Promise(setImmediate)
  const endedWithoutNetwork=settled
  giveReply(environment==='main'?{workflow_runs:[]}:{object:{sha:SHA_A}})
  await new Promise(setImmediate)
  assert.equal(endedWithoutNetwork,true)
  assert.equal(signal?.aborted,true)
  assert.match((await result).message,/foutrapport blijft open/)
  assert.equal(paths.length,environment==='main'?1:2)
 })
}

test('Maker resolution rejects impossible report and rollout dates without silently picking another release',async()=>{
 const feb={...report,created_at:'2026-02-28T10:00:00Z',last_reported_at:'2026-02-29T10:00:00Z'}
 assert.equal(check({report:feb}).ok,false)
 const valid={...report,created_at:'2026-02-28T09:00:00Z',last_reported_at:'2026-02-28T10:00:00Z'}
 const impossible={...run(),created_at:'2026-02-29T10:20:00Z',updated_at:'2026-03-01T10:30:00Z'}
 assert.equal(check({report:valid,runs:[impossible]}).ok,false)
 assert.equal(check({report:valid,runs:[run(),{...impossible,id:12346,updated_at:'invalid'}]}).ok,false)
 const requests=[]
 await assert.rejects(readIncidentDeploymentEvidence('production',async path=>{
  requests.push(path)
  return {workflow_runs:[{...impossible,head_branch:'main',event:'workflow_dispatch'}]}
 }),/Deploymentbewijs is tijdelijk niet controleerbaar/)
 assert.deepEqual(requests,['/actions/workflows/deploy-cloudflare.yml/runs?per_page=50'])
})

test('incident closure compares persisted precision and rejects an impossible report history',()=>{
 const micro=(part)=>'2026-11-12T10:00:00.00000'+part+'Z'
 const first={...report,created_at:micro(1),last_reported_at:micro(2)}
 const later={...run(),created_at:micro(3)}
 assert.equal(check({report:first,runs:[later]}).ok,true)
 assert.equal(check({report:{...first,last_reported_at:micro(1),created_at:micro(2)}}).ok,false)
 assert.equal(check({report:first,runs:[{...later,created_at:micro(2)}]}).ok,false)
 assert.equal(check({report:first,runs:[{...later,created_at:micro(1)}]}).ok,false)
 assert.equal(check({report:first,runs:[{...later,updated_at:micro(2)}]}).ok,false)
})

test('verified release selection does not let a stale run win within a shared millisecond',()=>{
 const later='2026-11-12T10:30:00.000002Z',earlier='2026-11-12T10:30:00.000001Z'
 const stale={...run(SHA_B,'main',earlier),id:12344},active=run(SHA_A,'main',later)
 for(const runs of [[stale,active],[active,stale]]){
  assert.equal(check({runs}).ok,true)
  assert.equal(check({runs,sha:SHA_B}).ok,false)
 }
})

test('verified rollout steps cannot finish ahead of their exact start or overlap',async()=>{
 const completed={...prodJob(),steps:prodJob().steps.map(step=>({...step}))}
 completed.steps[0].completed_at='2026-11-12T10:24:00.000002Z'
 const query=async jobs=>readIncidentDeploymentEvidence('production',async path=>{
  if(path.endsWith('/production-current'))return {object:{sha:SHA_A}}
  if(path===jobsPath)return {jobs,total_count:jobs.length}
  return {workflow_runs:[{...run(SHA_B,'production'),head_branch:'main'}]}
 })
 assert.deepEqual((await query([completed])).runs,[])
 completed.steps[1].started_at='2026-11-12T10:24:00.000002Z'
 assert.equal((await query([completed])).runs.length,1)
 completed.steps[1].completed_at='2026-11-12T10:24:00.000001Z'
 assert.deepEqual((await query([completed])).runs,[])
})

import {releaseIncidentDecisionCases} from './support/release-incident-decision-cases.mjs'
releaseIncidentDecisionCases()

test('release evidence never closes an incident on repeated listings, incomplete job pages or an invalid readback',async()=>{
 const production={...run(SHA_B,'production'),head_branch:'main'}
 for(const [list,metadata,expectedPaths] of [
  [[production,{...production,head_sha:SHA_A}],{},1],
  [[production],{tag:{object:{sha:null}}},2],
  [[production],{tag:{object:{sha:'ab'}}},2],
  [[{...production,run_attempt:undefined}],{},2],
  [[production],{jobs:{total_count:2,jobs:[prodJob()]}},3],
  [[production],{jobs:{total_count:0,jobs:[prodJob()]}},3],
  [[production],{jobs:{total_count:1,jobs:null}},3],
 ]){
  const paths=[]
  await assert.rejects(readIncidentDeploymentEvidence('production',async path=>{
   paths.push(path)
   if(path.endsWith('/production-current'))return metadata.tag??{object:{sha:SHA_A}}
   if(path===jobsPath)return metadata.jobs??{total_count:1,jobs:[prodJob()]}
   return {workflow_runs:list}
  }),/foutrapport blijft open/)
  assert.equal(paths.length,expectedPaths)
 }
 const main={...run(),head_branch:'main'}
 const result=await readIncidentDeploymentEvidence('main',async path=>path.includes('/workflows/')?
  {workflow_runs:[main]}:{jobs:[{run_id:main.id,name:'Publiceer Main',status:'completed',conclusion:'success'}],total_count:1})
 assert.deepEqual(check(result),{ok:true,runId:main.id,sha:SHA_A,environment:'main'})
})
