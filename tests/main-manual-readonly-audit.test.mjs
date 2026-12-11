import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import test from 'node:test'

const workflow = readFileSync(new URL('../.github/workflows/deploy-main.yml', import.meta.url), 'utf8')
const job = name => workflow.split('  '+name+':\n')[1].split(/\n  [a-z][\w-]+:\n/,1)[0]
const audit = job('qa-published-standalone-main')

test('manual Main audit can only run the existing read-only check, not publish or provision', () => {
  assert.match(audit, /github\.repository == 'denkyaan\/UpTillDawn-Crew'[\s\S]*github\.ref == 'refs\/heads\/main'/)
  assert.match(audit, /github\.event_name == 'workflow_dispatch' && github\.actor == 'denkyaan' &&\s*inputs\.audit_existing_main == true && inputs\.provision_qa_bots != true &&\s*inputs\.stage_scoped_staff_trial != true/)
  assert.match(audit, /e2e-seven-main-bots\.mjs --standalone-readonly/)
  assert.match(audit, /github\.event\.workflow_run\.head_sha \|\| github\.sha/)
  assert.doesNotMatch(audit, /CLOUDFLARE_API_TOKEN|SERVICE_ROLE_KEY|ROOT_PEM|publish-main-writable/)
  assert.match(job('publish-standalone-main'), /github\.event_name == 'workflow_run' &&\s*needs\.validate-trigger\.outputs\.standalone_eligible == 'true'/)
  assert.match(job('provision-qa-bots'), /inputs\.audit_existing_main != true/)
  assert.match(job('validate-trigger'), /inputs\.stage_scoped_staff_trial == true && inputs\.provision_qa_bots != true && inputs\.audit_existing_main != true/)
  assert.match(workflow, /cancel-in-progress: .*github\.event_name != 'workflow_dispatch' \|\| inputs\.audit_existing_main != true/)
  assert.match(workflow, /audit_existing_main:[\s\S]*?type: boolean\s*required: false\s*default: false/)
})

test('the actual preflight rejects absent or mismatched Main SHA and API failures', () => {
  const match = audit.match(/Require the exact existing Main commit for manual audit\n[\s\S]+?        run: \|\n([\s\S]+?)\n      - name: Checkout the audited/)
  assert.ok(match)
  const guard = match[1].replace(/^ {10}/gm,'')
  const dir = mkdtempSync(join(tmpdir(),'upt-main-audit-'))
  try {
    const gh = join(dir,'gh')
    writeFileSync(gh,'#!/bin/sh\n[ "$*" = "api /repos/denkyaan/UpTillDawn-Crew/commits/main --jq .sha" ] || exit 7\n[ "${MOCK_FAIL:-}" != 1 ] || exit 1\nprintf "%s\\n" "$MOCK_CURRENT"\n')
    chmodSync(gh,0o700)
    const source = '1'.repeat(40)
    const base = {PATH:dir+':'+process.env.PATH, REPO:'denkyaan/UpTillDawn-Crew',GITHUB_SHA:source,EXPECTED_MAIN_SHA:source,MOCK_CURRENT:source}
    const run = env=>spawnSync('bash',['-c',guard],{env:{...base,...env},encoding:'utf8'})
    for (const mismatch of [{EXPECTED_MAIN_SHA:''},{EXPECTED_MAIN_SHA:'main'},{GITHUB_SHA:'2'.repeat(40)},{MOCK_CURRENT:'2'.repeat(40)},{MOCK_FAIL:'1'},{REPO:'other/repo'}]) {
      const result = run(mismatch)
      assert.notEqual(result.status,0,JSON.stringify(mismatch))
      assert.doesNotMatch(result.stdout,/MAIN_MANUAL_READONLY_AUDIT_SHA/)
    }
    const result = run({})
    assert.equal(result.status,0,result.stderr)
    assert.equal(result.stdout.trim(),'MAIN_MANUAL_READONLY_AUDIT_SHA='+source)
  } finally { rmSync(dir,{recursive:true,force:true}) }
})
