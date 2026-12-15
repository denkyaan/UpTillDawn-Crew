import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {collectChecks,collectLocalizedBrowserSuites,executeSuite,localizedBrowserShardLocales,localizedBrowserSuites,localizedSalesLocales,validLocalizedEvidence} from '../modern/tests/localized-browser-suite.mjs'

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
  suites:localizedBrowserSuites.map(({id})=>({id,status:'pass',durationMs:5,...(localizedBrowserShardLocales(id).length?
   {shards:localizedBrowserShardLocales(id).map(locale=>({locale,status:'pass',durationMs:5}))}:{})}))}
 assert.equal(validLocalizedEvidence(record,binding),true)
 for(const rejected of [{...record,compiledSha:'b'.repeat(40)},{...record,runAttempt:'1'},{...record,scope:'other'},{...record,suites:record.suites.slice(1)},
  {...record,suites:[record.suites[1],...record.suites.slice(1)]},{...record,suites:[{...record.suites[0],status:'fail'},...record.suites.slice(1)]}])
  assert.equal(validLocalizedEvidence(rejected,binding),false)
})

test('each Sales locale uses a separate port, and all four outcomes are required',async()=>{
 const started=[]
 const count=await collectLocalizedBrowserSuites(4,async suite=>{
  if(suite.parentId!=='qa-sales-filter-retry-browser.mjs')return 'pass'
  started.push([suite.locale,suite.portGroup])
  return suite.locale==='fr'?'fail':'pass'
 })
 assert.deepEqual(started,localizedSalesLocales.map((locale,index)=>[locale,String(55326+index)]))
 assert.equal(count.length,localizedBrowserSuites.length)
 const sale=count.find(row=>row.id==='qa-sales-filter-retry-browser.mjs')
 assert.equal(sale.status,'fail')
 assert.equal(sale.shards.filter(x=>x.status==='pass').length,3)
 const binding={sha:'b'.repeat(40),run:'456',attempt:'1'}
 const input={version:1,scope:'disposable-localized-browser-controls',validatedSha:binding.sha,
  compiledSha:binding.sha,runId:binding.run,runAttempt:binding.attempt,suites:count}
 assert.equal(validLocalizedEvidence(input,binding),false)
 sale.status='pass'
 assert.equal(validLocalizedEvidence(input,binding),false,'a green aggregate does not excuse a failed case group')
 sale.shards[2].status='pass'
 assert.equal(validLocalizedEvidence(input,binding),true)
 sale.shards[2].locale='nl'
 assert.equal(validLocalizedEvidence(input,binding),false,'a duplicate locale cannot replace French')
 sale.shards.pop()
 assert.equal(validLocalizedEvidence(input,binding),false)
})

test('a Sales process that exits zero needs all four fixed-locale case markers',async()=>{
 const folder=await mkdtemp(join(tmpdir(),'upt-local-sales-proof-'))
 try{
  const file=join(folder,'fixture.mjs')
  const suite={id:'qa-sales-filter-retry-browser.mjs/fr',parentId:'qa-sales-filter-retry-browser.mjs',locale:'fr',portGroup:'55328',file}
  const marker=(device,portal)=>"console.log('LOCAL_SALES_CASE fr "+device+" "+portal+" pass');"
  const first=marker('desktop','admin')+marker('desktop','office')+marker('mobile','office')
  await writeFile(file,first)
  // This case checks marker validation, not subprocess startup speed.
  const fixtureDeadlineMs=10_000
  assert.equal(await executeSuite(suite,fixtureDeadlineMs),'fail')
  await writeFile(file,first+marker('mobile','admin'))
  assert.equal(await executeSuite(suite,fixtureDeadlineMs),'pass')
 }finally{await rm(folder,{recursive:true,force:true})}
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
