import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const workflow=readFileSync('.github/workflows/ci.yml','utf8')
const step=name=>{
 const start=workflow.indexOf('      - name: '+name+'\n')
 assert.ok(start>=0,name)
 return {start,body:workflow.slice(start).split('\n      - name: ').shift()}
}

test('each Head-dependent production SQL suite runs on the isolated DB only after the designated Head exists',()=>{
 const early=step('Run SQL regression suites')
 const seed=step('Prepare isolated authentication fixtures')
 const head=step('Establish the designated local Head and deputy identities')
 const headDeps=step('Run Head-dependent Administration and role suites')
 const life=step('Full event lifecycle release gate')
 assert.ok(early.start<seed.start&&seed.start<head.start&&head.start<headDeps.start&&head.start<life.start)
 for(const name of ['administration-workflow-isolated-e2e','event-command-financial-privacy','main-administration-finance-head-acceptance','storage-security','v21-portal-role-lifecycle','main-seven-role-permission-matrix']){
  assert.ok(early.body.includes('tests/sql/'+name+'.sql'),name+' must not run early')
  assert.ok((name==='storage-security'?life.body:headDeps.body).includes(name),name+' must still run')
 }
 assert.match(head.body,/upt_leadership_assign\('head'/)
 assert.match(head.body,/select count\(\*\) FROM public\.upt_organization_leadership/i)
 assert.match(headDeps.body,/PHASE23_LOCAL_ROLE_FIXTURES=1/)
 assert.match(life.body,/15-bot-full-event\.sql/)
 assert.match(seed.body,/127\.0\.0\.1:54321/)
 assert.doesNotMatch(seed.body,/DROP TRIGGER|DISABLE TRIGGER/)
})

test('security audits remain active and build tooling resolves the reviewed patched branches',()=>{
 assert.match(workflow,/npm audit --omit=dev --audit-level=high/)
 assert.match(workflow,/npm audit --audit-level=high/)
 const lock=JSON.parse(readFileSync('package-lock.json','utf8')).packages
 for(const [name,version] of Object.entries({'body-parser':'2.4.0','cross-spawn':'7.1.2','undici':'7.30.3','ws':'8.23.1'})){
  const installed=Object.entries(lock).filter(([k])=>k.endsWith('/node_modules/'+name)||k==='node_modules/'+name)
  assert.ok(installed.length)
  for(const [path,pkg] of installed)assert.equal(pkg.version,version,path)
 }
})

test('lifecycle suites use the existing Head without creating or changing an Admin',()=>{
 const main=readFileSync('.github/workflows/fast-change-validation.yml','utf8')
 const earlyMain=main.split('- name: Run SQL regression suites')[1].split('- name: Verify generated database types')[0]
 const lateMain=main.split('- name: Exercise actual local database RLS, offline replay and role lifecycles')[1].split('- name: Verify positive native actions')[0]
 assert.ok(main.indexOf('- name: Establish the designated local Head')<
   main.indexOf('- name: Exercise actual local database RLS'))
 for(const name of ['operational-security','responsible-event-selection-guard','new-feature-security']){
  const path='tests/sql/'+name+'.sql'
  const sql=readFileSync(path,'utf8')
  assert.match(sql,/FROM public\.upt_organization_leadership l/)
  assert.match(sql,/WHERE l\.slot='head' AND p\.role='admin' AND p\.approved/)
  assert.match(sql,/RAISE EXCEPTION 'Isolated release test requires an active designated Head'/)
  const actors=sql.split('INSERT INTO auth.users')[1].split('INSERT INTO public.events')[0]
  assert.doesNotMatch(actors,/'admin'/)
  assert.ok(earlyMain.includes(path)&&lateMain.includes(name),name+' Main CI fixture order')
  assert.ok(step('Run SQL regression suites').body.includes(path)&&step('Full event lifecycle release gate').body.includes(path),name+' production CI fixture order')
  assert.match(sql,/ROLLBACK;\s*$/)
 }
})
