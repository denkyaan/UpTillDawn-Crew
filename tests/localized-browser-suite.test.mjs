import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {collectChecks,executeSuite,localizedBrowserSuites,validLocalizedEvidence} from '../modern/tests/localized-browser-suite.mjs'

test('parallel fixture lanes never overlap a shared local port and do not skip after a failure',async()=>{
 const entries=[{id:'one',portGroup:'55000'},{id:'same',portGroup:'55000'},{id:'independent',portGroup:null},{id:'timeout',portGroup:null}]
 const active=new Set(),begun=[]
 let overlap=false
 const done=await collectChecks(entries,2,async suite=>{
  assert.ok(active.size<2)
  assert.ok(!suite.portGroup||![...active].some(x=>x.portGroup===suite.portGroup))
  begun.push(suite.id);active.add(suite)
  if(active.size===2)overlap=true
  await new Promise(resolve=>setTimeout(resolve,suite.id==='one'?25:2))
  active.delete(suite)
  if(suite.id==='one')throw Error('fixture failed')
  return suite.id==='timeout'?'timeout':'pass'
 })
 assert.ok(overlap)
 assert.deepEqual(begun.slice(0,2),['one','independent'])
 assert.deepEqual(done.map(({id,status})=>[id,status]),[['independent','pass'],['one','fail'],['same','pass'],['timeout','timeout']])
 await assert.rejects(collectChecks(entries,10,assert.fail),/SCHEDULER/)
})

test('localized results require the exact fixtures, commit, run, attempt and successful execution',()=>{
 const binding={sha:'a'.repeat(40),run:'123',attempt:'2'}
 const record={version:1,scope:'disposable-localized-browser-controls',validatedSha:binding.sha,compiledSha:binding.sha,runId:binding.run,runAttempt:binding.attempt,
  suites:localizedBrowserSuites.map(({id})=>({id,status:'pass',durationMs:5}))}
 assert.equal(validLocalizedEvidence(record,binding),true)
 for(const rejected of [{...record,compiledSha:'b'.repeat(40)},{...record,runAttempt:'1'},{...record,scope:'other'},{...record,suites:record.suites.slice(1)},
  {...record,suites:[record.suites[1],...record.suites.slice(1)]},{...record,suites:[{...record.suites[0],status:'fail'},...record.suites.slice(1)]}])
  assert.equal(validLocalizedEvidence(rejected,binding),false)
})

test('an actually hung child cannot block the browser test queue',async()=>{
 const folder=await mkdtemp(join(tmpdir(),'upt-local-browser-timeout-'))
 try{
  const file=join(folder,'fixture.mjs')
  await writeFile(file,'setTimeout(()=>{},30000)')
  const result=await collectChecks([{id:'wait',file,portGroup:null},{id:'next',portGroup:null}],1,
   suite=>suite.id==='wait'?executeSuite(suite,85):'pass')
  assert.deepEqual(result.map(({id,status})=>[id,status]),[['next','pass'],['wait','timeout']])
 }finally{await rm(folder,{recursive:true,force:true})}
})
