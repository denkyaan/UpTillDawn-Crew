import test from 'node:test'
import assert from 'node:assert/strict'
import {inspectMainPublications} from '../lib/main-publication-evidence.ts'
const first={id:10,event:'workflow_run',head_branch:'main',head_sha:'a'.repeat(40),status:'completed',conclusion:'success'}
const next={...first,id:11,head_sha:'b'.repeat(40)}
const job=(run_id,conclusion='success',status='completed')=>({run_id,name:'Publiceer Main',conclusion,status})
test('green audit-only runs are not counted as public deployment',async()=>{
 const res=await inspectMainPublications([first,next],async path=>({jobs:[
  path.includes('/11/')?job(11,'skipped'):job(10),
 ]}))
 assert.deepEqual(res.successful,[first])
 assert.equal(res.latest.id,10)
})
test('failed or pending workflow and mismatched job identity cannot attest publication',async()=>{
 for(const bad of [{...first,status:'in_progress',conclusion:null},{...first,status:'completed',conclusion:'failure'}]){
  assert.deepEqual((await inspectMainPublications([bad],async()=>({jobs:[job(bad.id)]}))).successful,[])
 }
 const mismatched=await inspectMainPublications([first],async()=>({jobs:[job(999)]}))
 assert.equal(mismatched.available,false)
 assert.deepEqual(mismatched.successful,[])
})
test('query outages leave verified deployment unknown, even if an older run responds',async()=>{
 const result=await inspectMainPublications([first,next],async path=>{
  if(path.includes('/11/'))throw Error('GitHub temporarily unavailable')
  return {jobs:[job(10)]}
 })
 assert.equal(result.available,false)
 assert.deepEqual(result.successful,[])
})

test('a malformed publication receipt is not a known status or proof of deployment',async()=>{
 for(const bad of [
  {...job(11),status:null}, {...job(11),status:''}, {...job(11),status:'not-a-state'},
  {...job(11),conclusion:[]},{...job(11),status:'in_progress',conclusion:'skipped'},
 ]){
  const result=await inspectMainPublications([first,next],async path=>({jobs:[path.includes('/11/')?bad:job(10)]}))
  assert.equal(result.available,false)
  assert.deepEqual(result.successful,[])
  assert.equal(result.latest.id,10)
 }
 const stillRunning={...next,status:'in_progress',conclusion:null}
 const result=await inspectMainPublications([stillRunning],async()=>({jobs:[job(11,null,'in_progress')]}))
 assert.equal(result.available,true)
 assert.equal(result.latest.status,'in_progress')
 assert.deepEqual(result.successful,[])
})

test('Main does not present a partial job page or repeated run as a confirmed rollout',async()=>{
 const extra={run_id:next.id,name:'Workflow validation',status:'completed',conclusion:'success'}
 for(const page of [
  {jobs:[job(next.id)],total_count:2},
  {jobs:[job(next.id)],total_count:0},
  {jobs:[job(next.id)],total_count:'1'},
  {jobs:[job(next.id),...Array(30).fill(extra)],total_count:31},
 ]){
  const result=await inspectMainPublications([first,next],async path=>path.includes('/11/')?page:{jobs:[job(first.id)],total_count:1})
  assert.equal(result.available,false)
  assert.deepEqual(result.successful,[])
 }
 for(const runs of [[next,next],[next,{...first,id:next.id}],[first,next,{...next,status:'in_progress',conclusion:null}]]){
  let lookups=0
  const result=await inspectMainPublications(runs,async()=>{lookups++;return {jobs:[]}})
  assert.equal(lookups,0,'duplicate run stops the job lookup')
  assert.deepEqual(result,{latest:null,successful:[],available:false})
 }
 const complete=await inspectMainPublications([first,next],async path=>path.includes('/11/')?
  {jobs:[job(next.id),extra],total_count:2}:{jobs:[job(first.id)],total_count:1})
 assert.equal(complete.available,true)
 assert.equal(complete.latest.id,next.id)
 assert.deepEqual(complete.successful,[next,first])
})
