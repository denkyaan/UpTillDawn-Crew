import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'

const workflow=readFileSync(new URL('../.github/workflows/deploy-main.yml',import.meta.url),'utf8')
const gate=workflow.split('      - name: Explain deployment eligibility')[1].split('        run: |\n')[1].split('\n  deploy:\n')[0]
const sha='a'.repeat(40)
function runGate(message,sourceEvent='push',sourceBranch='main',current=sha){
 const dir=mkdtempSync(join(tmpdir(),'utd-validate-binding-'))
 try{
  writeFileSync(join(dir,'gh'),["#!/bin/sh",'case "$2" in', '  */contents/modern*) printf "[]\\n"; exit 0;;', '  */commits/main) ;;', '  *) exit 99;;','esac',
   'case "$4" in', '  .sha) printf "%s\\n" "$FAKE_CURRENT";;', '  .commit.message) printf "%s\\n" "$FAKE_SUBJECT";;', '  *) exit 99;;','esac'].join('\n'),{mode:0o700})
  const output=join(dir,'output')
  const result=spawnSync('bash',['-c',gate],{env:{PATH:dir+':'+process.env.PATH,GITHUB_OUTPUT:output,
   SOURCE_SHA:sha,SOURCE_EVENT:sourceEvent,SOURCE_RESULT:'success',SOURCE_BRANCH:sourceBranch,REPO:'denkyaan/UpTillDawn-Crew',
   FAKE_SUBJECT:message,FAKE_CURRENT:current},encoding:'utf8'})
  assert.equal(result.status,0,result.stderr)
  return readFileSync(output,'utf8').trim().split('\n')
 }finally{rmSync(dir,{recursive:true,force:true})}
}

test('exact opt-in runs only the private inert proof and never sets Main eligible',()=>{
 assert.deepEqual(runGate('[main-native-private-binding-proof] private proof'),['eligible=false','modern_private_binding_eligible=true'])
 assert.deepEqual(runGate('[main-native-private-binding-proof] old ref','push','main','b'.repeat(40)),['eligible=false'])
 assert.deepEqual(runGate('[main-native-private-binding-proof] PR','pull_request'),['eligible=false'])
 assert.deepEqual(runGate('[main-native-private-binding-proof] branch','push','test'),['eligible=false'])
})

test('normal and full Main releases retain their original job gates',()=>{
 const normal=runGate('Routine change\n\n[main-native-private-binding-proof]')
 assert.ok(normal.includes('eligible=true'))
 assert.ok(!normal.some(line=>line.startsWith('modern_private_binding_eligible=')))
 const full=runGate('[modern-main-full-qa] full unchanged')
 assert.ok(full.includes('eligible=true'));assert.ok(full.includes('modern_qa_eligible=true'))
 const job=workflow.split('  qa-private-binding-transport:\n')[1].split(/\n  [a-z][a-z0-9-]+:/)[0]
 assert.match(job,/needs: validate-trigger/)
 assert.match(job,/persist-credentials: false/)
 assert.match(job,/run: node scripts\/main-private-zero-percent-drill\.mjs/)
 assert.doesNotMatch(job,/MAIN_QA_SUPABASE|SUPABASE_URL|npm run deploy|wrangler deploy/)
})

test('private Staff auth only runs on an exact opted-in Main SHA',()=>{
 assert.deepEqual(runGate('[main-native-private-staff-auth] internal'),['eligible=false','modern_private_staff_eligible=true'])
 assert.deepEqual(runGate('[main-native-private-staff-auth] old','push','main','b'.repeat(40)),['eligible=false'])
 const normal=runGate('[modern-main-full-qa] normal\n[main-native-private-staff-auth]')
 assert.ok(!normal.some(line=>line.startsWith('modern_private_staff_eligible=')))
})

test('private draft proof skips both app publications and has one Administration fixture',()=>{
 assert.deepEqual(runGate('[main-native-private-draft] internal'),['eligible=false','modern_private_draft_eligible=true'])
 assert.deepEqual(runGate('[main-native-private-draft] PR','pull_request'),['eligible=false'])
 const job=workflow.split('  qa-private-staff-auth:\n')[1].split('\n  # Exhaustive')[0]
 assert.match(job,/modern_private_draft_eligible[\s\S]*?fromJSON\([\s\S]*?\["administration"\]/)
})

test('private password recovery excludes live deploys and accepts only exact Main opts',()=>{
 assert.deepEqual(runGate('[main-native-private-recovery] internal'),['eligible=false','modern_private_recovery_eligible=true'])
 assert.deepEqual(runGate('[main-native-private-recovery] PR','pull_request'),['eligible=false'])
})

test('private Chromium optics keep both app publications disabled and add no privileges',()=>{
 assert.deepEqual(runGate('[main-native-private-browser] internal'),['eligible=false','modern_private_browser_eligible=true'])
 assert.deepEqual(runGate('[main-native-private-browser] PR','pull_request'),['eligible=false'])
 const job=workflow.split('  qa-private-staff-auth:\n')[1].split('\n  # Exhaustive')[0]
 assert.match(job,/modern_private_browser_eligible[\s\S]*?VITE_MIGRATION_ALLOW_WRITES: 'false'/)
})

test('historical Browser cleanup targets one fixed attempt and cannot deploy either Main app',()=>{
 const y=readFileSync(new URL('../.github/workflows/deploy-main.yml',import.meta.url),'utf8')
 const script=readFileSync(new URL('../modern/tests/hosted-native-staff-cloud.mjs',import.meta.url),'utf8')
 const marker=y.match(/if \[\[ "\$commit_subject" == '\[main-cleanup-private-browser-636-attempt-2\]'[^\n]*\n([\s\S]*?)\n\s*fi/)?.[1]
 assert.deepEqual(runGate('[main-cleanup-private-browser-636-attempt-2] recovery'),['eligible=false','modern_private_browser_636_cleanup=true'])
 assert.deepEqual(runGate('[main-cleanup-private-browser-636-attempt-2] PR','pull_request'),['eligible=false'])
 assert.match(marker,/echo 'eligible=false'/)
 assert.match(marker,/modern_private_browser_636_cleanup=true/)
 assert.doesNotMatch(marker,/modern_private_browser_eligible=true/)
 const job=y.split('  qa-recover-private-browser-636-attempt-2:')[1].split('  qa-private-staff-auth:')[0]
 assert.match(job,/--recover-browser-636-attempt-2/)
 assert.doesNotMatch(job,/deploy --|--publish|--dry-run/)
 assert.match(script,/recover\?'47070652344'/)
 assert.match(script,/attempt=recover\?'2'/)
 const recovery=script.split(" if(recover){")[1].split(" }else if(process.argv.includes('--cleanup'))")[0]
 assert.match(recovery,/await clean\(\)/)
 assert.doesNotMatch(recovery,/deploy\(|provisionHostedStaff\(|statuses\(wf,'PUT'/)
})

test('runner-native Chromium is private and does not publish or use Cloudflare credentials',()=>{
 assert.deepEqual(runGate('[main-native-private-runner-browser] exact QA'),['eligible=false','modern_private_runner_browser_eligible=true'])
 assert.deepEqual(runGate('[main-native-private-runner-browser] PR','pull_request'),['eligible=false'])
 const job=workflow.split('  qa-private-runner-staff-browser:\n')[1].split('\n  # Exhaustive')[0]
 assert.match(job,/qa-runner-private-staff-browser\.mjs --cleanup/)
 assert.doesNotMatch(job,/CLOUDFLARE_API_TOKEN|wrangler deploy/)
 const script=readFileSync(new URL('../modern/tests/qa-runner-private-staff-browser.mjs',import.meta.url),'utf8')
 assert.match(script,/--host-resolver-rules=MAP \* ~NOTFOUND, EXCLUDE /)
 assert.match(script,/cloudflareEdgeVerified:false,mainCutoverAllowed:false,productionTouched:false/)
 assert.match(script,/delete env\.MAIN_QA_SERVICE_KEY/)
 assert.match(script,/'--dry-run'/)
})

test('the private browser matrix covers the four run-owned operational roles, never a real Admin or Maker seat',()=>{
 const job=workflow.split('  qa-private-runner-staff-browser:\n')[1].split('\n  # Exhaustive')[0]
 assert.match(job,/\["staff", "responsible", "promotion", "administration"\]/)
 assert.match(job,/fail-fast: false/)
 assert.match(job,/max-parallel: 2/)
})

test('runner-native booking proof selects only the owned Administration fixture and never publishes',()=>{
 assert.deepEqual(runGate('[main-native-private-runner-booking] exact QA'),['eligible=false','modern_private_runner_booking_eligible=true'])
 assert.deepEqual(runGate('[main-native-private-runner-booking] PR','pull_request'),['eligible=false'])
 const job=workflow.split('  qa-private-runner-staff-browser:\n')[1].split('\n  # Exhaustive')[0]
 assert.match(job,/modern_private_runner_booking_eligible[\s\S]*?\["administration"\]/)
 const script=readFileSync(new URL('../modern/tests/qa-runner-private-staff-browser.mjs',import.meta.url),'utf8')
 assert.match(script,/!bookingMode\|\|portal==='administration'/)
 assert.match(script,/if\(bookingMode\)await cleanHostedQaDraft/)
 assert.match(script,/inspectHostedQaDraft\(\{binding:localApp/)
})

test('runner-native booking loads the actual Wrangler emitted entrypoint',()=>{
 const script=readFileSync(new URL('../modern/tests/qa-runner-private-staff-browser.mjs',import.meta.url),'utf8')
 assert.match(script,/basename\(bundle\.main\)\.replace/)
 assert.match(script,/fail\(existsSync\(compiled\),'BUNDLE_ENTRY'\)/)
 assert.match(script,/scriptPath:compiled/)
})

test('runner-native offline proof selects a private synthetic Staff pair and never publishes',()=>{
 assert.deepEqual(runGate('[main-native-private-runner-offline] exact QA'),['eligible=false','modern_private_runner_offline_eligible=true'])
 assert.deepEqual(runGate('[main-native-private-runner-offline] PR','pull_request'),['eligible=false'])
 const job=workflow.split('  qa-private-runner-staff-browser:\n')[1].split('\n  # Exhaustive')[0]
 assert.match(job,/modern_private_runner_offline_eligible[\s\S]*?\["staff"\]/)
 assert.match(job,/VITE_MIGRATION_ALLOW_WRITES: 'false'/)
 const script=readFileSync(new URL('../modern/tests/qa-runner-private-staff-browser.mjs',import.meta.url),'utf8')
 assert.match(script,/!offlineMode\|\|\(!bookingMode&&portal==='staff'\)/)
 assert.match(script,/receipt\.offlinePeerTag===offlinePeer\.tag[\s\S]*?await cleanHostedOfflineChat[\s\S]*?await cleanHostedStaff\(\{database:MAIN_QA_DATABASE,service:svc,fixture:offlinePeer\}/)
})

test('existing Head QA proof opts in without app publishers or global logout',()=>{
 assert.deepEqual(runGate('[main-native-private-runner-head] exact QA'),['eligible=false','modern_private_runner_head_eligible=true'])
 assert.deepEqual(runGate('[main-native-private-runner-head] PR','pull_request'),['eligible=false'])
 const script=readFileSync(new URL('../modern/tests/qa-runner-private-staff-browser.mjs',import.meta.url),'utf8')
 const arm=script.split("phase='signed-head'")[1].split('}else{')[0]
 assert.match(script,/redirect:request\.redirect[\s\S]*?worker\.dispatchFetch\(request\.url,options\)/)
 assert.match(arm,/expectedId=await inspectHeadFixture/)
 assert.match(arm,/logout\?scope=local/)
 assert.doesNotMatch(arm,/provisionHostedStaff|cleanHostedStaff|scope=global/)
})

test('standalone inactive preparation never starts either active deploy or exports private receipts',()=>{
 assert.deepEqual(runGate('[main-prepare-inactive-candidate] exact'),['eligible=false','private_inactive_candidate_eligible=true'])
 assert.deepEqual(runGate('[main-prepare-inactive-candidate] PR','pull_request'),['eligible=false'])
 const job=workflow.split('  qa-main-inactive-candidate:\n')[1].split('  qa-main-cutover-cloud-preflight:\n')[0]
 assert.match(job,/main-inactive-review\.mjs before[\s\S]*?main-standalone-upload-only\.mjs[\s\S]*?main-inactive-review\.mjs after/)
 assert.match(job,/UPT_MAIN_INACTIVE_REDACTED: '1'/)
 assert.match(job,/path: test-results\/main-inactive-review\/result\.json/)
 assert.doesNotMatch(job,/path:.*(?:upload-receipt|before-private|target\.json)|deploy --|zero-percent-proof\.mjs/)
})

test('private cloud acceptance bundles owned writes, Head login and isolated rollback without publishing',()=>{
 assert.deepEqual(runGate('[main-private-cloud-acceptance] exact'),['eligible=false','modern_private_draft_eligible=true','modern_private_runner_head_eligible=true','private_cutover_cloud_preflight=true'])
 assert.deepEqual(runGate('[main-private-cloud-acceptance] PR','pull_request'),['eligible=false'])
 const job=workflow.split('  qa-main-private-acceptance-summary:\n')[1].split('  validate-trigger:\n')[0]
 assert.match(job,/bothActivePublishersSkipped:suppressed,cloudMakerVerified:false,mainCutoverAllowed:false/)
 assert.match(job,/permissions: \{\}/)
 assert.doesNotMatch(job,/CLOUDFLARE_API_TOKEN|SERVICE_KEY|deploy --/)
})
