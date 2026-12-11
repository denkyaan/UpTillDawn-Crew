import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = name => readFileSync('.github/workflows/' + name + '.yml', 'utf8')
const main = read('fast-change-validation')
const ci = read('ci')
const deploy = read('deploy-cloudflare')
const selected = 'a'.repeat(40)
const advanced = 'b'.repeat(40)

// Exercise the actual workflow commands, not a second implementation. Only
// bash builtins and the fake gh may run; no source checkout, token or API call.
function step(workflow, title) {
 const block = workflow.split('      - name: ' + title + '\n')[1]?.split('\n      - name: ')[0]
 assert.ok(block, 'Missing workflow step: ' + title)
 const lines = block.split('\n')
 const index = lines.findIndex(line => line === '        run: |')
 assert.notEqual(index, -1, 'Expected a multiline shell command')
 return lines.slice(index + 1).filter(line => line.startsWith('          ')).map(line => line.slice(10)).join('\n')
}
function bash(command, env = {}) {
 const fixture = `gh() {
  case "$1 $2" in
   "api -X") printf 'POST %s\\n' "$@";;
   "api repos/fixture/repository/git/ref/heads/main") printf '%s\\n' "$FAKE_MAIN";;
   *) return 55;;
  esac
 }`
 return spawnSync('/bin/bash', ['--noprofile', '--norc', '-c', fixture + '\n' + command], {
  env: { GITHUB_REPOSITORY: 'fixture/repository', FAKE_MAIN: selected,
   GITHUB_SHA: selected, GITHUB_REF: 'refs/heads/main', ...env },
  encoding: 'utf8',
 })
}

test('Main hands off the authorized SHA and full CI rejects a newer snapshot before checkout', () => {
 const handoff = step(main, 'Dispatch production CI after successful main CI')
 const dispatched = bash(handoff)
 assert.equal(dispatched.status, 0, dispatched.stderr)
 const sent = dispatched.stdout.match(/^POST inputs\[release_sha\]=([0-9a-f]{40})$/m)?.[1]
 assert.equal(sent, selected)
 const guard = step(ci, 'Require authorized snapshot before running production CI')
 assert.ok(ci.indexOf('Require authorized snapshot before running production CI') < ci.indexOf('- name: Checkout'))
 assert.equal(bash(guard, { REQUESTED_RELEASE_SHA: sent }).status, 0)
 for (const env of [
  { REQUESTED_RELEASE_SHA: sent, GITHUB_SHA: advanced },
  { REQUESTED_RELEASE_SHA: '' },
  { REQUESTED_RELEASE_SHA: selected, GITHUB_REF: 'refs/heads/another' },
  { REQUESTED_RELEASE_SHA: 'z'.repeat(40), GITHUB_SHA: 'z'.repeat(40) },
 ]) {
  const match = bash(guard, env)
  assert.equal(match.status, 1, match.stderr)
  assert.match(match.stdout, /Production CI blocked/)
 }
 const tooLate = bash(handoff, { FAKE_MAIN: advanced })
 assert.equal(tooLate.status, 1)
 assert.doesNotMatch(tooLate.stdout, /^POST/m)
 assert.match(ci, /ref: \$\{\{ github\.sha \}\}/)
})

test('only the authorized, tested SHA can be passed from full CI to deployment', () => {
 const handoff = step(ci, 'Start deployment for exact fully validated SHA')
 for (const bad of [advanced, '']) {
  const rejected = bash(handoff, { VALIDATED_SHA: bad })
  assert.equal(rejected.status, 1)
  assert.doesNotMatch(rejected.stdout, /^POST/m)
 }
 const dispatched = bash(handoff, { VALIDATED_SHA: selected, FAKE_MAIN: advanced })
 assert.equal(dispatched.status, 0, dispatched.stderr)
 assert.match(dispatched.stdout, new RegExp('inputs\\[release_sha\\]=' + selected))
 for (const workflow of [ci, deploy])
  assert.match(workflow, /release_sha:\s*\n\s*description:[^\n]+\n\s*type: string\n\s*required: true/)
 assert.match(deploy, /RELEASE_SHA: \$\{\{ inputs\.release_sha \}\}/)
 const guard = step(deploy, 'Validate release SHA input')
 assert.equal(bash(guard, { RELEASE_SHA: '' }).status, 1)
 assert.equal(bash(guard, { RELEASE_SHA: selected, GITHUB_SHA: advanced }).status, 0)
})

test('validation-only CI never requests deployment unless the operator opts in',()=>{
 assert.match(ci,/deploy_after_ci:\n[^\n]*\n\s*type: boolean\n\s*default: false/)
 const dispatch=ci.slice(ci.indexOf('  dispatch-production-deploy:'))
 assert.match(dispatch,/inputs\.deploy_after_ci == true/)
 assert.match(bash(step(main,'Dispatch production CI after successful main CI')).stdout,/^POST inputs\[deploy_after_ci\]=true$/m)
})
