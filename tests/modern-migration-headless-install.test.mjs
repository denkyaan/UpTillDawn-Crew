import test from "node:test"
import assert from "node:assert/strict"
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from "node:fs"
import {tmpdir} from "node:os"
import {join} from "node:path"
import {spawnSync} from "node:child_process"
test("fast CI installs only headless Chromium; authenticated QA remains a separate opt-in job",()=>{
 const _p=readFileSync('.github/workflows/deploy-main.yml','utf8')
 const _f=readFileSync('.github/workflows/fast-change-validation.yml','utf8')
 const active=_p.split('  qa-published-standalone-main:')[1].split('  validate-trigger:')[0]
 assert.match(active,/playwright install --with-deps chromium/)
 assert.match(_p,/e2e-seven-main-bots\.mjs --standalone-readonly/)
 assert.doesNotMatch(_f.split('  phase-two-three-local-acceptance:')[0],/E2E_MAIN_QA_PASSWORD/)
})

test("a stalled Main browser dependency install fails before any audit runs",()=>{
 const steps=readFileSync('.github/workflows/deploy-main.yml','utf8')
 const raw=steps.split('      - name: Install browser QA dependencies\n')[1].split('      - name:')[0].split('        run: |\n')[1]
 const setup=raw.split('\n').map(line=>line.slice(10)).join('\n')
 assert.match(setup,/timeout --kill-after=10s 150s bash -euo pipefail/)
 const dir=mkdtempSync(join(tmpdir(),'upt-main-audit-install-test-'))
 try{
  writeFileSync(join(dir,'npm'),'#!/bin/sh\nsleep 8\nexit 0\n',{mode:0o700})
  writeFileSync(join(dir,'npx'),'#!/bin/sh\necho BROWSER_INSTALL_UNEXPECTED\nexit 0\n',{mode:0o700})
  const outcome=spawnSync('bash',['-e'],{
   input:setup.replace('150s','1s'),encoding:'utf8',timeout:4500,
   env:{...process.env,PATH:dir+':'+process.env.PATH},
  })
  assert.equal(outcome.status,124)
  assert.equal(outcome.stdout.trim(),'MAIN_QA_SETUP root-lockfile')
 }finally{rmSync(dir,{recursive:true,force:true})}
})
