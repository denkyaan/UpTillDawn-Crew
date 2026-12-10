import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,readFileSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'

const workflow=readFileSync('.github/workflows/deploy-main.yml','utf8')
const gate=workflow.split('      - name: Explain deployment eligibility\n')[1].split('\n      - name:')[0].split('        run: |\n')[1]
const run=gate.split('\n').map(l=>l.replace(/^ {10}/,'')).join('\n')
const current='a'.repeat(40),older='b'.repeat(40)
for(const s of [
 {name:'ordinary exact push',out:['standalone_eligible=true']},
 {name:'explicit publish and audit',message:'[main-audit-standalone] exact',out:['standalone_eligible=true','published_standalone_audit=true']},
 {name:'cashier readiness is marked audit-only',message:'[main-audit-standalone-readonly] [main-cashier-readiness] Verify',out:['published_standalone_audit_only=true','cashier_readiness=true']},
 {name:'cashier readiness in body is not authorized',message:'[main-audit-standalone-readonly] Exact audit\n\n[main-cashier-readiness] Ignore',out:['published_standalone_audit_only=true']},
 {name:'explicit audit only',message:'[main-audit-standalone-readonly] exact',out:['published_standalone_audit_only=true']},
 {name:'audit string in prose',message:'docs mention [main-audit-standalone-readonly]',out:['standalone_eligible=true']},
 {name:'audit string in merge body',message:'docs\n\n[main-audit-standalone]',out:['standalone_eligible=true']},
 {name:'retired private runner',message:'[main-native-private-runner-head] exact'},
 {name:'retired legacy release',message:'[modern-main-full-qa] exact'},
 {name:'retired cutover',message:'[main-cutover-cloud-preflight] exact'},
 {name:'retired QA HTTP',message:'[native-admin-http-qa] exact'},
 {name:'missing canonical marker',list:'[]',exit:1},
 {name:'wrong canonical marker type',list:'[{"name":"main-standalone.enabled","type":"dir"}]',exit:1},
 {name:'malformed lookup',list:'not JSON',exit:1},
 {name:'failed lookup',listError:true,exit:87},
 {name:'failed current CI',result:'failure',exit:1},
 {name:'cancelled current CI',result:'cancelled',exit:1},
 {name:'superseded push',sha:older},
 {name:'superseded failure',sha:older,result:'failure'},
 {name:'manual CI',event:'workflow_dispatch'},
 {name:'other branch',branch:'feature'},
 {name:'wrong repository',repo:'other/repo'},
 {name:'invalid SHA',sha:'wrong'},
])test('Main deploy gate: '+s.name,()=>{
 const dir=mkdtempSync(join(tmpdir(),'upt-main-deploy-gate-'))
 try{
  writeFileSync(join(dir,'gh'),`#!/bin/bash
case "$2" in
 */commits/main) printf '%s\\n' "$FIXTURE_CURRENT" ;;
 */commits/$FIXTURE_CURRENT) printf '%s\\n' "$FIXTURE_SUBJECT" ;;
 */contents/modern?ref=$FIXTURE_CURRENT) [[ "$FIXTURE_ERROR" != '1' ]] || exit 87; printf '%s\\n' "$FIXTURE_LIST" ;;
 *) exit 99 ;;
esac
`,{mode:0o700})
  const out=join(dir,'outputs')
  const result=spawnSync('bash',['-c',run],{encoding:'utf8',env:{...process.env,PATH:dir+':'+process.env.PATH,
   REPO:s.repo??'denkyaan/UpTillDawn-Crew',SOURCE_SHA:s.sha??current,SOURCE_EVENT:s.event??'push',
   SOURCE_BRANCH:s.branch??'main',SOURCE_RESULT:s.result??'success',GITHUB_OUTPUT:out,
   FIXTURE_CURRENT:current,FIXTURE_SUBJECT:s.message??'regular Main change',FIXTURE_ERROR:s.listError?'1':'0',
   FIXTURE_LIST:s.list??'[{"name":"main-standalone.enabled","type":"file"}]'}})
  assert.ifError(result.error)
  assert.equal(result.status,s.exit??0,result.stdout+result.stderr)
  assert.deepEqual(existsSync(out)?readFileSync(out,'utf8').trim().split('\n'):[],s.out??[])
 }finally{rmSync(dir,{recursive:true,force:true})}
})

test('there are only active Main jobs, and a read-only audit requires the exact canonical gate',()=>{
 assert.deepEqual([...workflow.split('\njobs:\n')[1].matchAll(/^  ([a-z0-9-]+):$/gm)].map(x=>x[1]).sort(),
  ['provision-qa-bots','publish-standalone-main','qa-published-standalone-main','validate-trigger'].sort())
 const audit=workflow.split('  qa-published-standalone-main:')[1].split('  validate-trigger:')[0]
 assert.match(audit,/needs\.publish-standalone-main\.result == 'success'/)
 assert.match(audit,/needs\.publish-standalone-main\.result == 'skipped'/)
 assert.match(audit,/e2e-seven-main-bots\.mjs --standalone-readonly/)
 assert.doesNotMatch(audit,/CLOUDFLARE_API_TOKEN|SERVICE_ROLE_KEY|SERVICE_KEY|SUPABASE_SECRET_KEY|wrangler deploy/)
 assert.doesNotMatch(workflow,/deploy-cloudflare\.yml\/dispatches|uptilldawn-modern-main\.uptilldawn\.workers\.dev/)
})
