import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { isolatedReleaseReceipt } from '../modern/tests/isolated-release-receipt.mjs'
import { localizedBrowserShardLocales, localizedBrowserSuites } from '../modern/tests/localized-browser-suite.mjs'

const s = c => c.repeat(40)
const identity = {
  repository: 'owner/repo', pr: '580', run: '47502254907', attempt: '1',
  checkout: s('a'), tree: s('b'), base: s('c'), head: s('d'), parents: [s('c'), s('d')],
}
function files(i = identity) {
  return [
    { version: 1, scope: 'local-disposable-acceptance-only', sha: i.checkout, run: i.run, attempt: i.attempt,
      isolatedBundlePassed: true, mainCutoverAllowed: false,
      local: Object.fromEntries(['allSignedTransport', 'databaseAlignmentRollback', 'isolatedReleaseRehearsal',
        'expandedScreensAndNavigation', 'roleLoginAndRecovery', 'standaloneBrowserAndOfflineFixture',
        'isolatedDatabaseDestroyed'].map(key => [key, 'success'])),
      exactCandidate: { browserComparisons: { passed: 370, expected: 370 }, positiveWrites: { verified: 162, total: 163 },
        writableBrowserDraft: true, offlineReplay: true, packedRegisterWorkerd:true }, privateRow: 'fixture-must-not-be-copied' },
    { binding: { validatedSha: i.checkout, runId: i.run, runAttempt: i.attempt },
      artifactStatus: { screens: true, backendActions: true, interactive: true },
      counts: { controls: 1751, sourceControlsWithVerifiedInteraction: 18,
        sourceControlsWithoutVerifiedInteraction: 1733, verifiedRouteRoleControlCases: 51,
        signedBackendActionsWithPersistence: 162 }, privateRow: 'fixture-must-not-be-copied' },
    {version:1,scope:'disposable-localized-browser-controls',validatedSha:i.checkout,compiledSha:i.checkout,runId:i.run,runAttempt:i.attempt,
      suites:localizedBrowserSuites.map(({id})=>({id,status:'pass',durationMs:10,privateRow:'fixture-must-not-be-copied',
       ...(localizedBrowserShardLocales(id).length?{shards:localizedBrowserShardLocales(id).map(locale=>({locale,status:'pass',durationMs:10}))}:{})}))},
    {scope:'packed-main-workerd-disposable-cashier',validatedSha:i.checkout,runId:i.run,runAttempt:i.attempt,
      packagedWorkerSha256:'7'.repeat(64),releaseProfileSha256:'8'.repeat(64),stations:['tokens','bar','merch'],
      disabledSwitchesVerified:true,wrongOriginAndAnonymousDenied:true,lostResponseNoReplayVerified:true,
      fixturePermissionsRestored:true,externalRequestsSent:0,versionUploaded:false,privateRow:'fixture-must-not-be-copied'},
  ]
}
const mint = (i, data = files()) => isolatedReleaseReceipt(i, ...data.map(item => JSON.stringify(item)))

test('compact evidence preserves distinct counts but not raw rows or deployment authority', () => {
  const receipt = mint(identity)
  assert.deepEqual(receipt.screenComparisons, { passed: 370, expected: 370 })
  assert.deepEqual(receipt.persistedActions, { verified: 162, total: 163 })
  assert.deepEqual(receipt.controls, { inventoried: 1751, directlyVerified: 18, notDirectlyVerified: 1733, roleControlCases: 51 })
  assert.equal(receipt.productionVerified, false)
  assert.equal(receipt.localizedBrowserSuitesPassed,localizedBrowserSuites.length)
  assert.equal(receipt.packedRegisterStationsPassed,3)
  assert.equal(receipt.liveMainVerified, false)
  assert.equal(receipt.externalProvidersVerified, false)
  assert.doesNotMatch(JSON.stringify(receipt), /fixture-must-not-be-copied/)
  const twice = files()
  twice[0].privateRow = 'another discarded value'
  assert.notEqual(mint(identity, twice).reports.bundleSha256, receipt.reports.bundleSha256)
  assert.equal(mint(identity, twice).reports.controlLedgerSha256, receipt.reports.controlLedgerSha256)
})

test('cross-run, cross-attempt, wrong-merge, failed and incomplete evidence fails closed', () => {
  for (const patch of [{ checkout: s('f') }, { run: '999' }, { attempt: '2' },
    { parents: [identity.head, identity.base] }, { head: s('e') }, { base: s('e') }])
    assert.throws(() => mint({ ...identity, ...patch }), /ISOLATED_RELEASE_RECEIPT_/)
  for (const change of [
    (b, l) => { l.binding.runAttempt = '2' },
    (b, l) => { l.artifactStatus.interactive = false },
    (b) => { b.local.isolatedDatabaseDestroyed = 'failure' },
    (b) => { b.mainCutoverAllowed = true },
    (b) => { b.exactCandidate.browserComparisons.passed-- },
    (b, l) => { l.counts.signedBackendActionsWithPersistence-- },
    (b, l) => { l.counts.sourceControlsWithoutVerifiedInteraction++ },
    (b, l, controls) => { controls.runAttempt='2' },
    (b, l, controls) => { controls.suites.pop() },
    (b, l, controls) => { controls.suites[0]=controls.suites[1] },
    (b, l, controls) => { controls.suites[0].status='timeout' },
    (b) => { b.exactCandidate.packedRegisterWorkerd=false },
    (b,l,controls,packed) => { packed.runAttempt='2' },
    (b,l,controls,packed) => { packed.stations.pop() },
    (b,l,controls,packed) => { packed.externalRequestsSent=1 },
    (b,l,controls,packed) => { packed.versionUploaded=true },
  ]) {
    const data = files()
    change(...data)
    assert.throws(() => mint(identity, data), /ISOLATED_RELEASE_RECEIPT_/)
  }
})

test('CLI resolves real merge identity in a depth-one checkout and rejects a different head or repository', () => {
  const dir = mkdtempSync(join(tmpdir(), 'upt-receipt-'))
  try {
    const src = join(dir, 'source'), cwd = join(dir, 'checkout')
    const git = (args, where = src) => execFileSync('git', args, { cwd: where, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
    git(['init', '-q', src], dir)
    git(['config', 'user.email', 'receipt@example.invalid'])
    git(['config', 'user.name', 'isolated receipt fixture'])
    git(['commit', '-qm', 'base', '--allow-empty'])
    const base = git(['rev-parse', 'HEAD'])
    const tree = git(['rev-parse', 'HEAD^{tree}'])
    const head = git(['commit-tree', tree, '-p', base, '-m', 'head'])
    const checkout = git(['commit-tree', tree, '-p', base, '-p', head, '-m', 'merge'])
    git(['update-ref', 'refs/heads/proof', checkout])
    git(['clone', '-q', '--depth=1', '-b', 'proof', 'file://' + src, cwd], dir)
    assert.equal(git(['rev-parse', '--is-shallow-repository'], cwd), 'true')
    const actual = { ...identity, checkout, tree, base, head }
    const [bundle, ledger, localized, packed] = files(actual)
    const eventPath = join(dir, 'event.json'), output = join(dir, 'receipt.json')
    const [bundleFile, ledgerFile] = ['main-parity-bundle.json', 'control-ledger.json'].map(name => join(dir, name))
    writeFileSync(bundleFile, JSON.stringify(bundle))
    writeFileSync(ledgerFile, JSON.stringify(ledger))
    writeFileSync(join(dir,"localized-browser-suites.json"),JSON.stringify(localized))
    writeFileSync(join(dir,"packed-staff-register.json"),JSON.stringify(packed))
    const writeEvent = (candidate, repo = actual.repository) => writeFileSync(eventPath, JSON.stringify({
      repository: { full_name: actual.repository },
      pull_request: { number: 580, base: { ref: 'main', sha: base, repo: { full_name: actual.repository } },
        head: { sha: candidate, repo: { full_name: repo } } },
    }))
    const run = out => execFileSync(process.execPath, [
      fileURLToPath(new URL('../modern/tests/isolated-release-receipt.mjs', import.meta.url)), dir, out,
    ], { cwd, env: { ...process.env, GITHUB_EVENT_NAME: 'pull_request', GITHUB_EVENT_PATH: eventPath,
      GITHUB_REPOSITORY: actual.repository, GITHUB_SHA: checkout, GITHUB_RUN_ID: actual.run, GITHUB_RUN_ATTEMPT: actual.attempt },
      stdio: ['ignore', 'pipe', 'pipe'] }).toString()
    writeEvent(head)
    assert.match(run(output), /^ISOLATED_RELEASE_RECEIPT /)
    assert.deepEqual(JSON.parse(readFileSync(output)), mint({ ...actual, parents: [base, head] }, [bundle, ledger, localized, packed]))
    writeEvent(s('f'))
    assert.throws(() => run(join(dir, 'wrong-head')), /ISOLATED_RELEASE_RECEIPT_IDENTITY/)
    writeEvent(head, 'fork/repo')
    assert.throws(() => run(join(dir, 'wrong-repo')), /ISOLATED_RELEASE_RECEIPT_PR_SCOPE/)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})
