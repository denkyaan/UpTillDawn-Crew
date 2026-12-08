import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { collectRollbackBaseline,confirmAliasBaseline,productionDeploymentReader,readExactWranglerDeployment,releaseIdentity,verifyExactActiveProduction } from '../scripts/production-worker-rollback-baseline.mjs'

const account='a'.repeat(32),token='synthetic-token-not-live'
const identity={GITHUB_REPOSITORY:'denkyaan/UpTillDawn-Crew',GITHUB_EVENT_NAME:'workflow_dispatch',
 GITHUB_REF:'refs/heads/main',RELEASE_SHA:'e'.repeat(40),GITHUB_RUN_ID:'2000',GITHUB_RUN_ATTEMPT:'2'}
const release=releaseIdentity(identity)
const id=num=>'00000000-0000-4000-8000-'+String(num).padStart(12,'0')
const receipt=(worker,version,args=['deploy'])=>[
  {type:'wrangler-session',version:1,command_line_args:args},
  {type:'deploy',version:1,worker_name:worker,worker_name_overridden:false,version_id:version},
].map(row=>JSON.stringify(row)).join('\n')+'\n'

function mockCloudflare(){
  const db=new Map([['crew',{deployment:id(11),version:id(12),previous:id(13)}],
    ['uptilldawn-crew',{deployment:id(21),version:id(22),previous:id(23)}]])
  const calls=[]
  const read=productionDeploymentReader({account,token,fetchImpl:async(url,request)=>{
    assert.equal(request.method,'GET')
    assert.equal(request.redirect,'error')
    assert.equal(request.headers.Authorization,'Bearer '+token)
    const parsed=new URL(url)
    assert.equal(parsed.origin,'https://api.cloudflare.com')
    const match=new RegExp('^/client/v4/accounts/'+account+'/workers/scripts/([^/]+)/(deployments|versions)$').exec(parsed.pathname)
    assert.ok(match)
    const [,worker,endpoint]=match
    const row=db.get(worker)
    assert.ok(row)
    calls.push(worker+'/'+endpoint)
    if(row.status)return new Response('untrusted body must not surface',{status:row.status})
    if(row.invalid)return new Response('invalid cloud response')
    let result
    if(endpoint==='versions'){
      assert.equal(parsed.search,'?deployable=true')
      const items=(row.versions??[row.version,row.previous]).map(id=>({id}))
      result={items}
    }else{
      assert.equal(parsed.search,'')
      row.deploymentReads=(row.deploymentReads??0)+1
      result={deployments:[
        {id:row.drift&&row.deploymentReads===2?id(990):row.deployment,strategy:'percentage',
         versions:row.split?[{version_id:row.version,percentage:95},{version_id:row.previous,percentage:5}]
          :[{version_id:row.version,percentage:100}]},
        {id:id(101),strategy:'percentage',versions:[{version_id:row.previous,percentage:100}]}
      ]}
    }
    return Response.json({success:true,result})
  }})
  return {db,read,calls}
}

test('capture pins both current deployment IDs, not the latest uploaded version or historical rollout',async()=>{
  const {db,read,calls}=mockCloudflare()
  db.get('crew').versions=[id(90),id(12),id(13)]
  const baseline=await collectRollbackBaseline({read,release})
  assert.deepEqual(baseline,{contract:1,...release,workers:{'uptilldawn-crew':{deployment:id(21),version:id(22)},crew:{deployment:id(11),version:id(12)}}})
  assert.equal(calls.length,6)
})

test('split traffic, a changed active deployment or a full rollback window blocks capture',async()=>{
  for(const [changes,expected] of [
    [{split:true},/AMBIGUOUS_ACTIVE/],
    [{drift:true},/ACTIVE_CHANGED/],
    [{versions:[id(999),id(13)]},/PREVIOUS_VERSION_NOT_DEPLOYABLE/],
    [{versions:[...Array.from({length:99},(_,i)=>id(100+i)),id(12)]},/PREVIOUS_VERSION_NOT_DEPLOYABLE/],
    [{versions:[id(12),id(12)]},/VERSION_LIST/],
  ]){
    const {db,read}=mockCloudflare()
    Object.assign(db.get('crew'),changes)
    await assert.rejects(collectRollbackBaseline({read,release}),expected)
  }
  const {db,read}=mockCloudflare()
  db.get('crew').versions=[...Array.from({length:98},(_,i)=>id(100+i)),id(12)]
  await collectRollbackBaseline({read,release})
})

test('alias guard permits the freshly released upstream but not another alias deploy or another workflow attempt',async()=>{
  const {db,read,calls}=mockCloudflare()
  const baseline=await collectRollbackBaseline({read,release})
  db.get('uptilldawn-crew').version=id(24)
  await confirmAliasBaseline({read,release,baseline})
  assert.deepEqual(calls.slice(6),['crew/versions','crew/deployments'])
  await assert.rejects(confirmAliasBaseline({read,release:{...release,attempt:'3'},baseline}),/BASELINE_IDENTITY/)
  assert.equal(calls.length,8)
  db.get('crew').deployment=id(16)
  await assert.rejects(confirmAliasBaseline({read,release,baseline}),/ALIAS_CHANGED_SINCE_BASELINE/)
})

test('malformed provider response and denied read fail closed without provider content',async()=>{
  for(const [changes,expected] of [[{status:403},/^PRODUCTION_ROLLBACK_HTTP_403$/],[{invalid:true},/^PRODUCTION_ROLLBACK_READ_FAILED$/]]){
    const {db,read}=mockCloudflare()
    Object.assign(db.get('crew'),changes)
    await assert.rejects(collectRollbackBaseline({read,release}),{message:expected})
    await assert.rejects(read('unknown','/deployments'),/API_SCOPE/)
    await assert.rejects(read('crew','/secrets'),/API_SCOPE/)
  }
  for(const change of [{GITHUB_REF:'refs/heads/other'},{GITHUB_EVENT_NAME:'pull_request'},{RELEASE_SHA:''}]){
    assert.throws(()=>releaseIdentity({...identity,...change}),/RELEASE_IDENTITY/)
  }
})

test('the production workflow requires the read-only capture before release and rechecks alias in its write step',()=>{
  const workflow=readFileSync(new URL('../.github/workflows/deploy-cloudflare.yml',import.meta.url),'utf8')
  const preflight=workflow.indexOf('node scripts/verify-production-live-preflight.mjs')
  const capture=workflow.indexOf('run: node scripts/production-worker-rollback-baseline.mjs --capture')
  const push=workflow.indexOf('bash scripts/deploy-production-worker-with-secrets.sh')
  const checkAlias=workflow.indexOf('node scripts/production-worker-rollback-baseline.mjs --verify-alias')
  const pushAlias=workflow.indexOf('npx wrangler deploy --config wrangler.alias.jsonc')
  const candidate=workflow.indexOf('node scripts/production-worker-rollback-baseline.mjs --verify-candidate')
  const evidence=workflow.indexOf('name: Retain verified Production rollout evidence')
  assert.ok(preflight>0&&preflight<capture&&capture<push&&push<checkAlias&&checkAlias<pushAlias&&pushAlias<candidate&&candidate<evidence)
  for(const name of ['uptilldawn-crew','crew']){
    assert.ok(workflow.includes(`WRANGLER_OUTPUT_FILE_PATH="$RUNNER_TEMP/upt-prod-${name}-$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT.jsonl"`))
  }
  assert.equal(workflow.split('set -o noclobber; : > "$WRANGLER_OUTPUT_FILE_PATH"').length,3)
  assert.match(workflow.slice(workflow.indexOf('name: Deploy public Worker alias'),pushAlias),/set -euo pipefail/)
})

test('the actual runner writes one owner-only loadable snapshot, never prints identifiers and refuses overwrite',()=>{
  const work=mkdtempSync(join(tmpdir(),'upt-rollback-baseline-'))
  const preload=join(work,'cloud-fixture.mjs')
  const baseline=join(work,'upt-production-rollback-'+release.runId+'-'+release.attempt+'.json')
  const cli=fileURLToPath(new URL('../scripts/production-worker-rollback-baseline.mjs',import.meta.url))
  try{
    writeFileSync(preload,`
globalThis.fetch=async (target,{method,headers})=>{
  if(method!=='GET'||headers.Authorization!=='Bearer '+process.env.CLOUDFLARE_API_TOKEN)throw Error('wrong fixture request')
  const url=new URL(target),alias=url.pathname.split('/').at(-2)==='crew'
  const version=alias?'${id(12)}':'${id(22)}'
  const deployment=alias?'${id(11)}':'${id(21)}'
  return Response.json({success:true,result:url.pathname.endsWith('/versions')?{items:[{id:version}]}:
    {deployments:[{id:deployment,strategy:'percentage',versions:[{version_id:version,percentage:100}]}]}})
}
`)
    const invoke=(mode,env={})=>spawnSync(process.execPath,['--import',preload,cli,mode],{
      env:{...identity,RUNNER_TEMP:work,CLOUDFLARE_ACCOUNT_ID:account,CLOUDFLARE_API_TOKEN:token,...env},encoding:'utf8'})
    assert.equal(invoke('--verify-alias').status,1)
    assert.equal(existsSync(baseline),false)
    const result=invoke('--capture')
    assert.equal(result.status,0,result.stderr)
    assert.ok(!result.stdout.includes(id(11))&&!result.stdout.includes(token))
    assert.equal(statSync(baseline).mode&0o777,0o600)
    const contents=readFileSync(baseline,'utf8')
    assert.ok(contents.includes(id(11))&&!contents.includes(token))
    assert.equal(invoke('--capture').status,1)
    assert.equal(readFileSync(baseline,'utf8'),contents)
    assert.equal(invoke('--verify-alias').status,0)
    assert.equal(invoke('--verify-alias',{RELEASE_SHA:'f'.repeat(40)}).status,1)
  }finally{rmSync(work,{force:true,recursive:true})}
})

test('receipt binds candidate UUID to the production command and expected Worker; dry-run, duplicate and foreign outputs fail closed',()=>{
  const candidate=receipt('crew',id(14),['deploy','--config','wrangler.alias.jsonc'])
  assert.equal(readExactWranglerDeployment(candidate,'crew'),id(14))
  for(const invalid of [
    '',
    candidate+candidate,
    candidate.replace('false','true'),
    candidate.replace('"version":1,"worker_name"', '"version":2,"worker_name"'),
    receipt('crew',null,['deploy','--dry-run']),
    receipt('crew',id(14),['deploy','--dry-run=false']),
    receipt('crew',id(14),['versions','upload']),
    receipt('uptilldawn-crew',id(22)),
    receipt('crew',null),
    candidate.replace('"version_id"', '"wrangler_environment":"staging","version_id"'),
  ])assert.throws(()=>readExactWranglerDeployment(invalid,'crew'),/DEPLOY_RECEIPT/)
})

test('post-deploy verification trusts only the attempt receipt and both exact 100% current versions',async()=>{
  const {db,read,calls}=mockCloudflare()
  const baseline=await collectRollbackBaseline({read,release})
  const receipts={crew:receipt('crew',id(14)),'uptilldawn-crew':receipt('uptilldawn-crew',id(24))}
  await assert.rejects(verifyExactActiveProduction({read,release,baseline,receipts:{}}),/DEPLOY_RECEIPT/)
  assert.equal(calls.length,6)
  await assert.rejects(verifyExactActiveProduction({read,release,baseline,receipts}),/RELEASE_VERSION_NOT_ACTIVE/)
  Object.assign(db.get('crew'),{deployment:id(15),version:id(14)})
  Object.assign(db.get('uptilldawn-crew'),{deployment:id(25),version:id(24)})
  const observed=await verifyExactActiveProduction({read,release,baseline,receipts})
  assert.deepEqual(observed.workers,{crew:{deployment:id(15),version:id(14)},'uptilldawn-crew':{deployment:id(25),version:id(24)}})
  db.get('crew').version=id(99)
  await assert.rejects(verifyExactActiveProduction({read,release,baseline,receipts}),/RELEASE_VERSION_NOT_ACTIVE/)
  Object.assign(db.get('crew'),{version:id(14),split:true})
  await assert.rejects(verifyExactActiveProduction({read,release,baseline,receipts}),/AMBIGUOUS_ACTIVE_VERSION/)
})
