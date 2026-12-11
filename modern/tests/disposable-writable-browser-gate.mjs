const repo='denkyaan/UpTillDawn-Crew'
const branches=new Set([
 'migration/phase-2-3-writable-main-readiness',
 'migration/phase-2-3-post-cutover-main-audit',
 'automation/main-cross-portal',
 'automation/production-no-live-provider-probe',
])

// Keep scope checks at the runner as well as in the workflow. This predicate
// does not grant transport: the caller still enforces the fixture key,
// disposable loopback database, local workerd and blocked outbound traffic.
export function isDisposableWritableBrowserJob(env,event){
 const pull=event?.pull_request
 const head=env.GITHUB_HEAD_REF
 const completion=head==='dot/main-completion-audit'&&pull?.number===606
 const approvedBranch=branches.has(head)||completion||(head==='automation/production-release-guard'&&pull?.number===580)
 return env.GITHUB_ACTIONS==='true'&&env.GITHUB_EVENT_NAME==='pull_request'&&
  env.GITHUB_REPOSITORY===repo&&approvedBranch&&
  pull?.head?.repo?.full_name===repo&&pull?.base?.repo?.full_name===repo&&
  pull.head.ref===head&&pull.base.ref==='main'&&
  (!head.startsWith('automation/')||pull.draft===false)
}
