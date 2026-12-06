import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {evaluateReleaseEvidence,readIncidentDeploymentEvidence} from '../lib/god-mode-resolution-evidence.ts'

const SHA_A='a'.repeat(40)
const SHA_B='b'.repeat(40)
const report={id:'00000000-0000-4000-8000-00000000e2e1',status:'failed',created_at:'2026-11-12T10:00:00.000Z'}
const run=(sha=SHA_A,env='main',updated='2026-11-12T10:30:00.000Z')=>({
 id:12345,head_sha:sha,status:'completed',conclusion:'success',
 event:env==='main'?'workflow_run':'workflow_dispatch',
 created_at:'2026-11-12T10:20:00.000Z',updated_at:updated,
})
function check(args={}){return evaluateReleaseEvidence({environment:'main',sha:SHA_A,report,runs:[run()],...args})}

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
 const candidate={environment:'production',sha:SHA_B,report,runs:[{...run(SHA_A,'production'),published_sha:SHA_B}],productionCurrentSha:SHA_B}
 assert.deepEqual(evaluateReleaseEvidence(candidate),{ok:true,runId:12345,sha:SHA_B,environment:'production'})
 for(const override of [
  {productionCurrentSha:SHA_A},
  {productionCurrentSha:null},
  {runs:[run(SHA_B,'main')]},
  {runs:[{...run(SHA_B,'production','2026-11-11T10:30:00.000Z'),published_sha:SHA_B}]},
 ]){
  assert.equal(evaluateReleaseEvidence({...candidate,...override}).ok,false)
 }
})

test('God Mode: resolving a report requires a real manually entered retest and verified release',()=>{
 const api=readFileSync('app/api/god/error-reports/route.ts','utf8')
 const ui=readFileSync('components/god-mode/god-studio.tsx','utf8')
 assert.match(api,/evaluateReleaseEvidence\(\{/)
 assert.match(api,/upt_god_error_reports/)
 assert.match(api,/body\.note\+' \| '\+environment\+' deployment verified:/)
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
  if(path.includes('/jobs'))return {jobs:[{name:'deploy',run_id:12345,status:'completed',conclusion:'success',steps:[]}]}
  return {workflow_runs:[{...run(SHA_B,'production'),head_branch:'main'}]}
 })
 assert.equal(evaluateReleaseEvidence({environment:'production',sha:SHA_A,report,...evidence}).ok,false)
 assert.deepEqual(paths,['/actions/workflows/deploy-cloudflare.yml/runs?per_page=50','/git/ref/tags/production-current','/actions/runs/12345/jobs?per_page=30'])
})
test('Maker opens a linked log diagnosis only in its own signed environment and surfaces write failure',()=>{
 const ui=readFileSync('components/god-mode/god-studio.tsx','utf8')
 const api=readFileSync('app/api/god/text-execution/route.ts','utf8')
 assert.match(ui,/<MakerLogs environment=\{environment\} onDiagnose=\{\(reportId,prompt\)=>\{\s*if\(environment===localEnvironment\)\{\s*if\(reportId\)selectErrorReport\(reportId,prompt\)/)
 assert.match(api,/const \{error\}=await context\.client\.rpc\('upt_god_error_report_mark_working',[\s\S]*?if\(error\)throw new StudioError\('Foutrapport kon niet worden bijgewerkt\.',503\)/)
})

test('verified production release is bound to the exact successful workflow step, not dispatch SHA or tag only',async()=>{
 const step={name:'Record successfully verified production release '+SHA_A,status:'completed',conclusion:'success'}
 const job={name:'deploy',run_id:12345,status:'completed',conclusion:'success',steps:[step]}
 const read=async jobs=>readIncidentDeploymentEvidence('production',async path=>{
  if(path.endsWith('/production-current'))return {object:{sha:SHA_A}}
  if(path.includes('/jobs'))return {jobs}
  return {workflow_runs:[{...run(SHA_B,'production'),head_branch:'main'}]}
 })
 const decision=async jobs=>evaluateReleaseEvidence({environment:'production',sha:SHA_A,report,...await read(jobs)})
 assert.deepEqual(await decision([job]),{ok:true,runId:12345,sha:SHA_A,environment:'production'})
 for(const wrong of [
  {...job,run_id:99999},{...job,conclusion:'failure'},{...job,steps:[{...step,conclusion:'skipped'}]},
  {...job,steps:[{...step,name:'Record successfully verified production release '+SHA_B}]},
  {...job,steps:[step,step]},
 ])assert.equal((await decision([wrong])).ok,false)
 const workflow=readFileSync('.github/workflows/deploy-cloudflare.yml','utf8')
 const smoke=workflow.indexOf('Production public-surface smoke')
 const proof=workflow.indexOf('Record successfully verified production release')
 assert.ok(smoke>0&&proof>smoke)
 assert.match(workflow.slice(proof,proof+150),/\$\{\{ inputs\.release_sha \|\| github\.sha \}\}/)
})

test('God Mode never closes on an older production tag after an unverified rollout',async()=>{
 const saved={...run(SHA_A,'production'),head_branch:'main'}
 const later={...run(SHA_B,'production','2026-11-12T10:36:00.000Z'),
  id:12346,head_branch:'main',created_at:'2026-11-12T10:32:00.000Z'}
 const job={name:'deploy',run_id:saved.id,status:'completed',conclusion:'success',
  steps:[{name:'Record successfully verified production release '+SHA_A,status:'completed',conclusion:'success'}]}
 const resolve=async attempts=>{
  const paths=[]
  const evidence=await readIncidentDeploymentEvidence('production',async path=>{
   paths.push(path)
   if(path.endsWith('/production-current'))return {object:{sha:SHA_A}}
   if(path.includes('/jobs'))return {jobs:[job]}
   return {workflow_runs:attempts}
  })
  return {paths,decision:evaluateReleaseEvidence({environment:'production',sha:SHA_A,report,...evidence})}
 }
 const failed={...later,conclusion:'failure'}
 for(const unverified of [
  failed,{...later,conclusion:'cancelled'},{...later,status:'in_progress',conclusion:null},
  {...later,status:'queued',conclusion:null,updated_at:'2026-11-12T10:20:00.000Z'},
  {...failed,updated_at:saved.updated_at}, // provider timestamp ties don't make an earlier run current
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
   {ok:true,runId:saved.id,sha:SHA_A,environment:'production'})
 }
})
