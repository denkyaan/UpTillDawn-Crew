import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'
import {mainAuditLocale,mainAuditLocalePhase,mainAuditLocales,mainAuditRoleConcurrency,mainAuditSessionKey} from '../scripts/main-audit-session-matrix.mjs'
import {runRolePool,verifyExactCoverage} from '../modern/tests/qa-role-pool.mjs'

test('default Main audit keeps the fast 14-session selection unchanged',()=>{
 assert.deepEqual(mainAuditLocales,['nl','fr','en','de'])
 assert.equal(mainAuditLocalePhase(undefined,true),0)
 for(let role=0;role<7;role++)for(let viewport=0;viewport<2;viewport++)
  assert.equal(mainAuditLocale(role,viewport,0),mainAuditLocales[(role+viewport)%4])
})

test('four explicit read-only tranches can measure all 56 tuples exactly once',()=>{
 const seen=new Set()
 for(let phase=0;phase<4;phase++)for(let role=0;role<7;role++)for(let viewport=0;viewport<2;viewport++)
  seen.add([role,viewport,mainAuditLocale(role,viewport,phase)].join('/'))
 assert.equal(seen.size,56)
 assert.equal(mainAuditLocale(2,0,2),'nl') // right-hand admin, mobile
 assert.equal(mainAuditLocalePhase('2',true),2)
 for(const raw of ['','01','4','-1','1;','1\n'])assert.throws(()=>mainAuditLocalePhase(raw,true),/Invalid/)
 assert.throws(()=>mainAuditLocalePhase('1',false),/Invalid/)
})

test('manual locale selection stays owner read-only and unmarked deploys keep phase zero',()=>{
 const workflow=readFileSync('.github/workflows/deploy-main.yml','utf8')
 const script=readFileSync('scripts/e2e-seven-main-bots.mjs','utf8')
 assert.match(workflow,/options: \['0','1','2','3'\]/)
 assert.match(workflow,/github.actor == 'denkyaan' \&\&\s+inputs.audit_existing_main == true/)
 assert.match(workflow,/E2E_MAIN_QA_LOCALE_PHASE: \$\{\{ github.event_name == 'workflow_dispatch' \&\& inputs.audit_locale_phase \|\| needs.validate-trigger.outputs.audit_locale_phase \|\| '0' \}\}/)
 assert.match(workflow,/MAIN_MANUAL_READONLY_AUDIT_SHA_AT_END/)
 const readonly=workflow.slice(workflow.indexOf("echo 'published_standalone_audit_only=true'"),workflow.indexOf("echo 'Run the read-only audit"))
 assert.match(readonly,/main-locale-phase-2[\s\S]*audit_locale_phase=2/)
 assert.doesNotMatch(readonly,/standalone_eligible=true/)
 assert.match(script,/published&&localePhase===0&&process.env.E2E_MAIN_QA_ADDRESS_LOOKUP/)
 assert.match(script,/localePhase,\s+roleLocaleViewportSlots:/)
 assert.match(script,/does not itself attest to a Worker version/)
})


test('explicit release locale marker reuses the already scheduled publication audit',()=>{
 const workflow=readFileSync('.github/workflows/deploy-main.yml','utf8')
 // Use the outer selector rather than its two internal case statements.
 const selectorStart=workflow.lastIndexOf('          case "$commit_subject" in\n',workflow.indexOf("echo 'published_standalone_audit_only=true'"))
 const end=workflow.indexOf('\n      - name: Checkout only the verified Main commit',selectorStart)
 assert.ok(selectorStart>=0&&end>selectorStart)
 const selector=workflow.slice(selectorStart,end).trim()
 const run=subject=>{
  const dir=mkdtempSync(join(tmpdir(),'upt-main-audit-marker-'))
  const output=join(dir,'outputs')
  try{
   writeFileSync(output,'')
   execFileSync('bash',['-euc','commit_subject="$1"; GITHUB_OUTPUT="$2"; '+selector,'test',subject,output])
   return readFileSync(output,'utf8').trim().split('\n')
  }finally{rmSync(dir,{recursive:true,force:true})}
 }
 const standard=['standalone_eligible=true','published_standalone_audit=true']
 assert.deepEqual(run('[main-audit-standalone] ordinary repair'),standard)
 for(const phase of [1,2,3])
  assert.deepEqual(run('[main-audit-standalone] [main-locale-phase-'+phase+'] repair'),[...standard,'audit_locale_phase='+phase])
 assert.deepEqual(run('[main-audit-standalone] [main-locale-phase-4] ignored'),standard)
 const readonly=run('[main-audit-standalone-readonly] [main-locale-phase-3] control')
 assert.ok(readonly.includes('audit_locale_phase=3'))
 assert.ok(!readonly.includes('standalone_eligible=true'))
 assert.ok(!readonly.includes('published_standalone_audit=true'))
})


test('only the read-only Main release workflow uses two parallel role lanes',()=>{
 assert.equal(mainAuditRoleConcurrency(undefined,true),1)
 assert.equal(mainAuditRoleConcurrency('1',false),1)
 assert.equal(mainAuditRoleConcurrency('2',true),2)
 for(const raw of ['','0','3','7','02','2.0','2\n','2 '])assert.throws(()=>mainAuditRoleConcurrency(raw,true),/Invalid/)
 assert.throws(()=>mainAuditRoleConcurrency('2',false),/Invalid/)
 const workflow=readFileSync('.github/workflows/deploy-main.yml','utf8')
 const script=readFileSync('scripts/e2e-seven-main-bots.mjs','utf8')
 assert.match(workflow,/E2E_MAIN_QA_ROLE_CONCURRENCY: '2'[\s\S]*?e2e-seven-main-bots\.mjs --standalone-readonly/)
 assert.match(script,/runRolePool\(auditRoles,roleConcurrency,auditRole/)
 assert.match(script,/sessionCoverage=verifyExactCoverage\(expected,actual\)/)
 assert.match(script,/if\(!sessionCoverage\.complete\)/)
})

test('two lanes keep both devices serial per account and reach the same 14 unique sessions',async()=>{
 const accounts=Array.from({length:7},(_,i)=>'role-'+i)
 const devices=[{width:390,height:844},{width:1280,height:800}]
 const expected=accounts.flatMap((role,index)=>devices.map((screen,i)=>
  mainAuditSessionKey(role,mainAuditLocale(index,i,0),screen)))
 for(const concurrency of [1,2]){
  const active=new Set(),visited=[]
  const result=await runRolePool(accounts,concurrency,async role=>{
   for(const [i,screen] of devices.entries()){
    assert.equal(active.has(role),false,'no concurrent login for the same role account')
    active.add(role)
    await new Promise(resolve=>setImmediate(resolve))
    visited.push(mainAuditSessionKey(role,mainAuditLocale(accounts.indexOf(role),i,0),screen))
    active.delete(role)
   }
  })
  assert.equal(result.peak,concurrency)
  assert.deepEqual(result.errors,[])
  assert.equal(verifyExactCoverage(expected,visited).complete,true)
  assert.equal(verifyExactCoverage(expected,[...visited.slice(0,-1),visited[0]]).complete,false)
 }
})
