import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,readFileSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'

// Execute the actual Actions shell gate with a local gh stub. No credentials,
// network access or deployment commands are involved in this regression test.
const workflow=readFileSync('.github/workflows/deploy-main.yml','utf8')
const section=workflow.match(/- name: Explain deployment eligibility([\s\S]*?)\n  deploy:/)?.[1]
assert.ok(section,'Deployment eligibility step missing')
const run=section.match(/        run: \|\n([\s\S]*)/)?.[1].split('\n').map(line=>line.replace(/^ {10}/,'')).join('\n')
assert.ok(run,'Deployment eligibility shell missing')
const current='a'.repeat(40),older='b'.repeat(40)
for(const scenario of [
 {name:'successful current push deploys',sha:current,result:'success',eligible:'true',exit:0},
 {name:'ordinary standalone Main cannot recreate the retired Worker',sha:current,result:'success',eligible:'false',standalone:true,exit:0},
 {name:'audit-only marker never grants deployment',sha:current,result:'success',eligible:'false',standalone:true,auditOnly:true,commitMessage:'[main-audit-standalone-readonly] audit existing live app',exit:0},
 {name:'audit-only marker cannot start a publisher for legacy Main',sha:current,result:'success',eligible:'false',commitMessage:'[main-audit-standalone-readonly]',exit:1},
 {name:'explicit standalone audit prefix enables read-only post-publish QA',sha:current,result:'success',eligible:'false',standalone:true,publishedAudit:true,commitMessage:'[main-audit-standalone] audit exact Main',exit:0},
 {name:'standalone audit mentioned in prose is not an opt-in',sha:current,result:'success',eligible:'false',standalone:true,commitMessage:'docs: explain [main-audit-standalone]',exit:0},
 {name:'failed folder lookup cannot fall back to publishing the retired Worker',sha:current,result:'success',listingError:true,eligible:'false',exit:1},
 {name:'malformed folder lookup cannot fall back to publishing the retired Worker',sha:current,result:'success',listing:'not JSON',eligible:'false',exit:1},
 {name:'successful current push with explicit QA marker deploys and enables isolated QA',sha:current,result:'success',eligible:'true',qa:'true',commitMessage:'test(main): authorized QA [main-qa-e2e]',exit:0},
 {name:'successful current push with explicit modern release marker runs full parity',sha:current,result:'success',eligible:'true',modernQa:'true',commitMessage:'[modern-main-full-qa] test(main): cutover parity',exit:0},
 {name:'successful current push with both QA markers requests both QA gates',sha:current,result:'success',eligible:'true',qa:'true',modernQa:'true',commitMessage:'[modern-main-full-qa] test(main): complete QA [main-qa-e2e]',exit:0},
 {name:'mention of modern QA marker in subject must not authorize long QA',sha:current,result:'success',eligible:'true',modernQa:'false',commitMessage:'fix(ci): prevent accidental [modern-main-full-qa] trigger',exit:0},
 {name:'mention of modern QA marker in merge body must not authorize long QA',sha:current,result:'success',eligible:'true',modernQa:'false',commitMessage:'ci(main): keep automatic deploy fast and require explicit full modern QA (#419)\n\nKeep strict acceptance only on a [modern-main-full-qa] commit; normal Main remains fast',exit:0},
 {name:'exact isolated QA prefix authorizes full parity',sha:current,result:'success',eligible:'true',modernQa:'true',commitMessage:'[modern-main-full-qa]',exit:0},
 {name:'dedicated signed QA prefix alone requests narrow HTTP acceptance',sha:current,result:'success',eligible:'true',nativeQa:'true',commitMessage:'[native-admin-http-qa] test(main): safe signed QA',exit:0},
 {name:'exact signed QA marker without a suffix authorizes narrow acceptance',sha:current,result:'success',eligible:'true',nativeQa:'true',commitMessage:'[native-admin-http-qa]',exit:0},
 {name:'marker mentioned later in subject cannot authorize signed QA',sha:current,result:'success',eligible:'true',nativeQa:'false',commitMessage:'fix(main): mention [native-admin-http-qa] but no opt-in',exit:0},
 {name:'marker mentioned in merge body cannot authorize signed QA',sha:current,result:'success',eligible:'true',nativeQa:'false',commitMessage:'ci(main): default safe\n\nExample opt-in marker [native-admin-http-qa] only',exit:0},
 {name:'exact inactive upload prefix authorizes only the upload',sha:current,result:'success',eligible:'true',inactiveUpload:'true',commitMessage:'[main-native-inactive-upload] verify the inactive version',exit:0},
 {name:'exact inactive upload marker alone authorizes only the upload',sha:current,result:'success',eligible:'true',inactiveUpload:'true',commitMessage:'[main-native-inactive-upload]',exit:0},
 {name:'inactive upload marker mentioned later cannot authorize upload',sha:current,result:'success',eligible:'true',commitMessage:'docs: describe [main-native-inactive-upload]',exit:0},
 {name:'inactive upload marker in merge body cannot authorize upload',sha:current,result:'success',eligible:'true',commitMessage:'docs: explain upload\n\nExample [main-native-inactive-upload]',exit:0},
 {name:'a failed CI cannot authorize upload even with exact marker',sha:current,result:'failure',eligible:'false',commitMessage:'[main-native-inactive-upload]',exit:1},
 {name:'exact zero-percent proof marker uploads but never authorizes other release gates',sha:current,result:'success',eligible:'true',inactiveUpload:'true',zeroProof:true,commitMessage:'[main-native-zero-proof] zero traffic',exit:0},
 {name:'a mention cannot authorize zero-percent proof',sha:current,result:'success',eligible:'true',commitMessage:'docs: explain [main-native-zero-proof]',exit:0},
 {name:'signed zero proof is possible only with the leading signed marker',sha:current,result:'success',eligible:'true',inactiveUpload:'true',zeroProof:true,signedProof:true,commitMessage:'[main-native-signed-zero-proof] read only',exit:0},
 {name:'merely mentioning signed zero proof cannot give the runner test credentials',sha:current,result:'success',eligible:'true',commitMessage:'docs: describe [main-native-signed-zero-proof]',exit:0},
 {name:'superseded success is skipped',sha:older,result:'success',eligible:'false',exit:0},
 {name:'superseded cancellation is skipped',sha:older,result:'cancelled',eligible:'false',exit:0},
 {name:'superseded failure is skipped',sha:older,result:'failure',eligible:'false',exit:0},
 {name:'current failure still blocks release',sha:current,result:'failure',eligible:'false',exit:1},
 {name:'current cancellation still blocks release',sha:current,result:'cancelled',eligible:'false',exit:1},
 {name:'manual CI cannot trigger main deployment',sha:current,result:'success',event:'workflow_dispatch',eligible:'false',exit:0},
 {name:'another branch cannot trigger main deployment',sha:current,result:'success',branch:'feature/test',eligible:'false',exit:0},
 {name:'missing commit cannot trigger main deployment',sha:'',result:'failure',eligible:'false',exit:0},
])test('main eligibility: '+scenario.name,()=>{
 const dir=mkdtempSync(join(tmpdir(),'upt-main-eligibility-'))
 try{
  writeFileSync(join(dir,'gh'),`#!/bin/bash
if [[ "$*" == *"/contents/modern?"* ]]; then
  [[ "$FAKE_LIST_ERROR" != '1' ]] || exit 78
  printf '%s\n' "$FAKE_LIST"
elif [[ "$*" == *".commit.message"* ]]; then
  printf '%s\n' "$CURRENT_MAIN_COMMIT_MESSAGE"
else
  printf '%s\n' "$CURRENT_MAIN_SHA"
fi
`,{mode:0o700})
  const output=join(dir,'output')
  const result=spawnSync('/bin/bash',['-euo','pipefail','-c',run],{encoding:'utf8',env:{...process.env,PATH:dir+':'+process.env.PATH,REPO:'test/repository',CURRENT_MAIN_SHA:current,CURRENT_MAIN_COMMIT_MESSAGE:scenario.commitMessage??'',FAKE_LIST_ERROR:scenario.listingError?'1':'0',FAKE_LIST:scenario.listing??(scenario.standalone?'[{"name":"main-standalone.enabled","type":"file"}]':'[]'),SOURCE_SHA:scenario.sha,SOURCE_RESULT:scenario.result,SOURCE_EVENT:scenario.event??'push',SOURCE_BRANCH:scenario.branch??'main',GITHUB_OUTPUT:output}})
  assert.ifError(result.error)
  assert.equal(result.status,scenario.exit,result.stdout+result.stderr)
  const expected='eligible='+scenario.eligible+(scenario.eligible==='true'?'\nqa_eligible='+(scenario.qa??'false')+'\nmodern_inactive_upload_eligible='+(scenario.inactiveUpload??'false')+(scenario.zeroProof?'\nmodern_zero_proof_eligible=true':'')+(scenario.signedProof?'\nmodern_signed_zero_eligible=true':'')+'\nnative_admin_qa_eligible='+(scenario.nativeQa??'false')+'\nmodern_qa_eligible='+(scenario.modernQa??'false'):'')
  const actual=existsSync(output)?readFileSync(output,'utf8').trim():''
  if(scenario.listingError||scenario.listing){assert.doesNotMatch(actual,/eligible=true/);return}
  assert.equal(actual,expected+(scenario.auditOnly?'\npublished_standalone_audit_only=true':scenario.standalone?'\nstandalone_eligible=true':'')+(scenario.publishedAudit?'\npublished_standalone_audit=true':''))
 }finally{rmSync(dir,{recursive:true,force:true})}
})

test('one-time transition jobs no longer appear in CI, but canonical publication remains in Deploy main',()=>{
 const ci=readFileSync(new URL('../.github/workflows/fast-change-validation.yml',import.meta.url),'utf8')
 const deploy=readFileSync(new URL('../.github/workflows/deploy-main.yml',import.meta.url),'utf8')
 assert.doesNotMatch(ci,/^  (retire-temporary-main|publish-standalone-main):/m)
 assert.match(deploy,/^  publish-standalone-main:/m)
 assert.match(deploy,/published-main-smoke\.mjs/)
})

test('CI and Deploy show the real Main job names without changing workflow links',()=>{
 const ci=readFileSync(new URL('../.github/workflows/fast-change-validation.yml',import.meta.url),'utf8')
 const deploy=readFileSync(new URL('../.github/workflows/deploy-main.yml',import.meta.url),'utf8')
 assert.match(ci,/^name: CI main$/m)
 assert.match(ci,/^  fast:\n    name: Snelle Main-controle$/m)
 assert.match(ci,/^  phase-two-three-local-acceptance:\n    name: Uitgebreide Main-eindtest$/m)
 assert.match(deploy,/^name: Deploy main$/m)
 assert.match(deploy,/^    workflows: \["CI main"\]$/m)
 assert.match(deploy,/^  publish-standalone-main:\n    name: Publiceer Main$/m)
 assert.match(deploy,/^  qa-published-standalone-main:\n    name: Controleer Main met testaccounts$/m)
})
