import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {productionMarker,verifyServedProductionMarker} from '../scripts/production-rollout-marker.mjs'

const identity={releaseSha:'a'.repeat(40),runId:'47830123456',runAttempt:'2'}
const asset=(payload,opts)=>new Response(JSON.stringify(payload)+'\n',{
 headers:{'content-type':'application/json; charset=utf-8'},...opts,
})

test('only the exact deployed snapshot, workflow run and attempt count',async()=>{
 const proof=await verifyServedProductionMarker(identity,{read:async(url,request)=>{
  assert.equal(url.href,'https://crew.uptilldawn.workers.dev/uptilldawn-release.json?proof=47830123456-2')
  assert.equal(request.method,'GET')
  assert.equal(request.redirect,'error')
  assert.equal(request.cache,'no-store')
  return asset(productionMarker(identity))
 }})
 assert.deepEqual(proof,{...productionMarker(identity),origin:'https://crew.uptilldawn.workers.dev',publicMarkerVerified:true})
 for(const wrong of [
  {...identity,releaseSha:'b'.repeat(40)},{...identity,runId:'7'},{...identity,runAttempt:'1'},
 ])await assert.rejects(verifyServedProductionMarker(identity,{read:async()=>asset(productionMarker(wrong))}),/does not prove/)
 for(const response of [
  new Response('<title>Up Till Dawn</title>'),asset(productionMarker(identity),{status:503}),
  asset({...productionMarker(identity),somethingElse:true}),
  new Response(' '.repeat(2048),{headers:{'content-type':'application/json'}}),
 ])await assert.rejects(verifyServedProductionMarker(identity,{read:async()=>response}),/does not prove/)
})

test('prepare and packaged checks bind the marker to the exact Git checkout and never fetch',()=>{
 const script=resolve('scripts/production-rollout-marker.mjs'),cwd=mkdtempSync(join(tmpdir(),'upt-marker-'))
 try{
  const git=(...args)=>execFileSync('git',args,{cwd,encoding:'utf8'}).trim()
  git('init','-q')
  git('-c','user.name=Fixture','-c','user.email=fixture@example.invalid','commit','-qm','release','--allow-empty')
  const releaseSha=git('rev-parse','HEAD')
  mkdirSync(join(cwd,'public'))
  mkdirSync(join(cwd,'.open-next/assets'),{recursive:true})
  const env={PATH:process.env.PATH,GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_REF:'refs/heads/main',
   GITHUB_REPOSITORY:'denkyaan/UpTillDawn-Crew',NEXT_PUBLIC_APP_URL:'https://crew.uptilldawn.workers.dev',
   RELEASE_SHA:releaseSha,GITHUB_RUN_ID:identity.runId,GITHUB_RUN_ATTEMPT:identity.runAttempt}
  const run=(action,vars=env)=>execFileSync(process.execPath,[script,action],{cwd,env:vars,stdio:'pipe'})
  assert.throws(()=>run('--prepare',{...env,RELEASE_SHA:identity.releaseSha}),/does not prove/)
  run('--prepare')
  const content=readFileSync(join(cwd,'public/uptilldawn-release.json'))
  assert.deepEqual(JSON.parse(content),productionMarker({...identity,releaseSha}))
  assert.throws(()=>run('--verify-build'),/ENOENT/)
  const packaged=join(cwd,'.open-next/assets/uptilldawn-release.json')
  writeFileSync(packaged,Buffer.from(content.toString().replace(env.GITHUB_RUN_ATTEMPT+'"}','3"}')))
  assert.throws(()=>run('--verify-build'),/does not prove/)
  writeFileSync(packaged,content)
  assert.doesNotThrow(()=>run('--verify-build'))
 }finally{rmSync(cwd,{recursive:true,force:true})}
})

test('public marker before cloud changes, exact alias proof and artifact before moving tag',()=>{
 const workflow=readFileSync('.github/workflows/deploy-cloudflare.yml','utf8')
 const step=name=>workflow.indexOf('- name: '+name)
 const order=['Stamp the exact release','Build Cloudflare Worker','Check release marker is packaged',
  'Deploy production Worker','Production public-surface smoke','Verify exact live Production marker',
  'Retain verified Production rollout evidence','Record successfully verified production release'].map(step)
 assert.ok(order.every((pos,i)=>pos>=0&&(i===0||pos>order[i-1])))
 assert.match(workflow,/git show "\$GITHUB_SHA:scripts\/production-rollout-marker\.mjs"/)
 assert.match(workflow,/path: test-results\/production-rollout\/verified-release\.json\s+if-no-files-found: error/)
})
