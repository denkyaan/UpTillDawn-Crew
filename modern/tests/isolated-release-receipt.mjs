import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import {localizedBrowserSuites,validLocalizedEvidence} from './localized-browser-suite.mjs'
import {packedRegisterStations,validPackedRegisterEvidence} from './packed-staff-register-evidence.mjs'

const sha = value => typeof value === 'string' && /^[a-f0-9]{40}$/.test(value)
const id = value => typeof value === 'string' && /^[1-9][0-9]{0,17}$/.test(value)
const count = value => Number.isSafeInteger(value) && value >= 0
const hash = data => createHash('sha256').update(data).digest('hex')

/** A minimal record of the isolated exercise, not a signature or release approval. */
export function isolatedReleaseReceipt(identity, bundleBytes, ledgerBytes, localizedBytes, packedRegisterBytes) {
  const { repository, pr, run, attempt, checkout, tree, base, head, parents } = identity
  if (typeof repository !== 'string' || !/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(repository) ||
      ![pr, run, attempt].every(id) || ![checkout, tree, base, head].every(sha) ||
      base === head || !Array.isArray(parents) || parents.length !== 2 ||
      parents[0] !== base || parents[1] !== head) throw Error('ISOLATED_RELEASE_RECEIPT_IDENTITY')
  const bundle = JSON.parse(bundleBytes)
  const ledger = JSON.parse(ledgerBytes)
  const { exactCandidate: exact, local } = bundle ?? {}
  if (bundle?.version !== 1 || bundle.scope !== 'local-disposable-acceptance-only' ||
      bundle.sha !== checkout || bundle.run !== run || bundle.attempt !== attempt ||
      bundle.isolatedBundlePassed !== true || bundle.mainCutoverAllowed !== false ||
      !['allSignedTransport', 'databaseAlignmentRollback', 'isolatedReleaseRehearsal',
        'expandedScreensAndNavigation', 'roleLoginAndRecovery', 'standaloneBrowserAndOfflineFixture',
        'isolatedDatabaseDestroyed'].every(key => local?.[key] === 'success') ||
      ledger?.binding?.validatedSha !== checkout || ledger.binding.runId !== run ||
      ledger.binding.runAttempt !== attempt ||
      !['screens', 'backendActions', 'interactive'].every(key => ledger.artifactStatus?.[key] === true))
    throw Error('ISOLATED_RELEASE_RECEIPT_UNBOUND')
  if (!localizedBytes||!validLocalizedEvidence(JSON.parse(localizedBytes),{sha:checkout,run,attempt}))
    throw Error('ISOLATED_RELEASE_RECEIPT_LOCALIZED_CONTROLS')
  if(exact?.packedRegisterWorkerd!==true||!packedRegisterBytes||
    !validPackedRegisterEvidence(JSON.parse(packedRegisterBytes),{sha:checkout,run,attempt}))
    throw Error('ISOLATED_RELEASE_RECEIPT_PACKED_REGISTER')
  const { passed, expected } = exact?.browserComparisons ?? {}
  const { verified, total } = exact?.positiveWrites ?? {}
  const { controls, sourceControlsWithVerifiedInteraction: direct,
    sourceControlsWithoutVerifiedInteraction: untested,
    verifiedRouteRoleControlCases: cases, signedBackendActionsWithPersistence: writes } = ledger.counts ?? {}
  if (![passed, expected, verified, total, controls, direct, untested, cases, writes].every(count) ||
      expected === 0 || passed !== expected || verified === 0 || verified > total ||
      direct === 0 || direct + untested !== controls || direct > cases || writes !== verified)
    throw Error('ISOLATED_RELEASE_RECEIPT_COUNTS')
  // Only fixed fields and counts. Do not copy route values, browser rows or logs.
  return {
    version: 1, scope: 'isolated-pr-evidence-not-release-approval',
    repository, pr, run, attempt, checkout, tree, base, head,
    screenComparisons: { passed, expected },
    persistedActions: { verified, total },
    localizedBrowserSuitesPassed:localizedBrowserSuites.length,
    packedRegisterStationsPassed:packedRegisterStations.length,
    controls: { inventoried: controls, directlyVerified: direct, notDirectlyVerified: untested, roleControlCases: cases },
    writableDraftVerified: exact.writableBrowserDraft === true,
    offlineReplayVerified: exact.offlineReplay === true,
    reports: { bundleSha256: hash(bundleBytes), controlLedgerSha256: hash(ledgerBytes), localizedBrowserSha256:hash(localizedBytes),
      packedRegisterSha256:hash(packedRegisterBytes) },
    liveMainVerified: false, productionVerified: false, externalProvidersVerified: false,
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const [dir, output] = process.argv.slice(2)
  if (!dir || !output || process.argv.length !== 4 || process.env.GITHUB_EVENT_NAME !== 'pull_request')
    throw Error('ISOLATED_RELEASE_RECEIPT_USAGE')
  const { pull_request: pr, repository } = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH))
  const git = args => execFileSync('git', args, { encoding: 'utf8' })
  const checkout = git(['rev-parse', 'HEAD']).trim()
  // The actual parents remain in the commit object even at depth=1.
  const [headers] = git(['cat-file', 'commit', checkout]).split('\n\n', 1)
  const tree = /^tree ([a-f0-9]{40})$/m.exec(headers)?.[1]
  const parents = [...headers.matchAll(/^parent ([a-f0-9]{40})$/gm)].map(match => match[1])
  if (!Number.isSafeInteger(pr?.number) || pr.head?.repo?.full_name !== process.env.GITHUB_REPOSITORY ||
      pr.base?.repo?.full_name !== process.env.GITHUB_REPOSITORY || pr.base?.ref !== 'main' ||
      repository?.full_name !== process.env.GITHUB_REPOSITORY || checkout !== process.env.GITHUB_SHA)
    throw Error('ISOLATED_RELEASE_RECEIPT_PR_SCOPE')
  const record = isolatedReleaseReceipt({
    repository: repository.full_name, pr: String(pr.number), run: process.env.GITHUB_RUN_ID,
    attempt: process.env.GITHUB_RUN_ATTEMPT, checkout, tree, parents, base: pr.base.sha, head: pr.head.sha,
  }, readFileSync(dir + '/main-parity-bundle.json'), readFileSync(dir + '/control-ledger.json'),
    readFileSync(dir + '/localized-browser-suites.json'), readFileSync(dir + '/packed-staff-register.json'))
  const serialized = JSON.stringify(record) + '\n'
  writeFileSync(output, serialized, { mode: 0o600, flag: 'wx' })
  console.log('ISOLATED_RELEASE_RECEIPT ' + serialized.trimEnd())
}
