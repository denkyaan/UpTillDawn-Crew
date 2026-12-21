import test from 'node:test'
import assert from 'node:assert/strict'
import {evaluateReleaseEvidence, readIncidentDeploymentEvidence, verifiedIncidentNote} from '../../lib/god-mode-resolution-evidence.ts'

const sha='a'.repeat(40)
const time=minute=>`2026-12-20T08:${minute}:00Z`
const report={id:'synthetic-incident',status:'processing',created_at:time('00'),last_reported_at:time('01'),reported_count:1}
const run={id:4711,head_branch:'main',head_sha:sha,status:'completed',conclusion:'success',event:'workflow_dispatch',
 created_at:time('05'),updated_at:time('25'),run_attempt:2}
const markNames=[
 'Deploy production Worker','Deploy public Worker alias','Production public-surface smoke',
 'Verify exact live Production marker','Retain verified Production rollout evidence',
 'Record successfully verified production release '+sha,
]
const job={name:'deploy',run_id:run.id,run_attempt:run.run_attempt,status:'completed',conclusion:'success',
 steps:markNames.map((name,i)=>({name,number:i+12,status:'completed',conclusion:'success',started_at:time(String(10+i)),completed_at:time(String(11+i))}))}
const evaluate=(overrides={})=>evaluateReleaseEvidence({environment:'production',sha,report,
 runs:[{...run,rollout_started_at:time('10'),published_sha:sha}],productionCurrentSha:sha,...overrides})

export function releaseIncidentDecisionCases(){
 test('deployment evidence: malformed workflow listings never advance to tag or job reads',async()=>{
  for(const listing of [null,{},{workflow_runs:{}},...[null,[],{...run,id:0},{...run,head_sha:''},{...run,head_branch:undefined},
   {...run,event:42},{...run,status:null},{...run,conclusion:false},{...run,created_at:'unknown'},{...run,updated_at:'unknown'}]
   .map(item=>({workflow_runs:[run,item]}))]){
   const paths=[]
   await assert.rejects(readIncidentDeploymentEvidence('production',async path=>{
    paths.push(path)
    return listing
   }),/blijft open/)
   assert.deepEqual(paths,['/actions/workflows/deploy-cloudflare.yml/runs?per_page=50'])
  }
 })
 test('a newer deployment with impossible recorded time cannot cause an old deployment to close a fresh report',async()=>{
  for(const environment of ['main','production']){
   const workflow=environment==='main'?'deploy-main.yml':'deploy-cloudflare.yml'
   const latest={...run,id:4712,head_sha:'b'.repeat(40),created_at:time('28'),updated_at:time('03')}
   const attempts=[run,latest].map(row=>({...row,event:environment==='main'?'workflow_run':'workflow_dispatch'}))
   const paths=[]
   await assert.rejects(readIncidentDeploymentEvidence(environment,async path=>{
    paths.push(path)
    if(path.endsWith('/production-current'))return {object:{sha}}
    if(path.includes('/jobs'))return {jobs:[job],total_count:1}
    return {workflow_runs:attempts}
   }),/blijft open/)
   assert.deepEqual(paths,['/actions/workflows/'+workflow+'/runs?per_page=50'])
  }
 })
 test('deployment evidence: only the current attempt metadata and ordered verified markers suffice',async()=>{
  const read=async jobs=>readIncidentDeploymentEvidence('production',async path=>{
   if(path.endsWith('/production-current'))return {object:{sha}}
   if(path==='/actions/runs/4711/attempts/2/jobs?per_page=30')return {jobs,total_count:jobs.length}
   assert.equal(path,'/actions/workflows/deploy-cloudflare.yml/runs?per_page=50')
   return {workflow_runs:[run]}
  })
  assert.equal((await read([null,{name:'unrelated'},job])).runs[0].rollout_started_at,time('10'))
  const changeStep=(at,changes)=>({...job,steps:job.steps.map((step,i)=>i===at?{...step,...changes}:step)})
  for(const jobs of [[job,job],[{...job,run_id:4710}],[{...job,run_attempt:1}],[{...job,steps:null}],
   [changeStep(1,{number:12})],[changeStep(1,{number:12.5})],[changeStep(2,{conclusion:'skipped'})],
   [changeStep(4,{completed_at:time('28')})],[changeStep(5,{name:markNames[5].slice(0,-1)})]]){
   assert.deepEqual(await read(jobs),{runs:[],productionCurrentSha:sha})
  }
 })
 test('deployment evidence: incident provenance, current release and chronology must agree',()=>{
  assert.equal(evaluate().ok,true)
  for(const count of [0,1.5,1_000_001,NaN])assert.match(evaluate({report:{...report,reported_count:count}}).reason,/niet betrouwbaar/)
  assert.match(evaluate({report:{...report,status:'resolved'}}).reason,/afgesloten/)
  assert.match(evaluate({productionCurrentSha:null}).reason,/actuele productierelease/)
  for(const attempt of [undefined,0,1.5])assert.match(evaluate({runs:[{...run,run_attempt:attempt,published_sha:sha}]}).reason,/laatst succesvol/)
  for(const rollout_started_at of [time('01'),time('04'),time('26'),undefined]){
   assert.match(evaluate({runs:[{...run,rollout_started_at,published_sha:sha}]}).reason,/uitrol is niet aantoonbaar/)
  }
  assert.equal(verifiedIncidentNote('Gecontroleerd',{ok:true,runId:run.id,sha,environment:'main'}),
   'Gecontroleerd | main deployment verified: '+sha+' / GitHub Actions #4711')
 })
}
