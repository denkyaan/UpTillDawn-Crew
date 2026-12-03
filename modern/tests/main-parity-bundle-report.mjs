import {execFileSync} from 'node:child_process'
import {mkdirSync,writeFileSync} from 'node:fs'
import {fileURLToPath,pathToFileURL} from 'node:url'

const localChecks={
 allSignedTransport:'PARITY_ACTIONS',
 databaseAlignmentRollback:'PARITY_ALIGNMENT',
 isolatedReleaseRehearsal:'PARITY_REHEARSAL',
 expandedScreensAndNavigation:'PARITY_SCREENS',
 roleLoginRecoveryAndSimulatedProviders:'PARITY_AUTH_PROVIDERS',
 standaloneBrowserAndOfflineFixture:'PARITY_STANDALONE',
 isolatedDatabaseDestroyed:'PARITY_DESTROY',
}
const allowedOutcomes=new Set(['success','failure','cancelled','skipped'])
export function assembleMainParityBundle({sha,run,attempt,outcomes}) {
 if(!/^[a-f0-9]{40}$/.test(sha)||!/^\d{1,18}$/.test(run)||!/^\d{1,4}$/.test(attempt))
  throw Error('MAIN_PARITY_BUNDLE_UNBOUND')
 const local=Object.fromEntries(Object.entries(localChecks).map(([name,key])=>
  [name,allowedOutcomes.has(outcomes[key])?outcomes[key]:'not-observed']))
 const hosted={
  privateBrowserRoleMatrix:'separate-hosted-evidence-required',
  persistedRoleOperations:'separate-hosted-evidence-required',
  realDeliveryAndEligibleProviderSandboxes:'separate-hosted-evidence-required',
  exactMainCandidateAndRestorableVersion:'separate-hosted-evidence-required',
 }
 return {version:1,scope:'local-disposable-acceptance-only',sha,run,attempt,local,hosted,
  isolatedBundlePassed:Object.values(local).every(x=>x==='success'),mainCutoverAllowed:false}
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 const sha=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim()
 const report=assembleMainParityBundle({sha,run:process.env.GITHUB_RUN_ID,attempt:process.env.GITHUB_RUN_ATTEMPT,outcomes:process.env})
 const dir=fileURLToPath(new URL('../../test-results/phase-two-three-local-native/',import.meta.url))
 mkdirSync(dir,{recursive:true})
 writeFileSync(dir+'/main-parity-bundle.json',JSON.stringify(report,null,2)+'\n')
 console.log('MAIN_PARITY_BUNDLE '+JSON.stringify(report))
 if(!report.isolatedBundlePassed)process.exitCode=1
}
