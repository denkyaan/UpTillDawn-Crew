import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {isDisposableWritableBrowserJob} from '../modern/tests/disposable-writable-browser-gate.mjs'

const repo='denkyaan/UpTillDawn-Crew',branch='automation/main-cross-portal'
const env={GITHUB_ACTIONS:'true',GITHUB_EVENT_NAME:'pull_request',GITHUB_REPOSITORY:repo,GITHUB_HEAD_REF:branch}
const event=(ref=branch,draft=false,origin=repo,target='main')=>({pull_request:{draft,head:{ref,repo:{full_name:origin}},base:{ref:target,repo:{full_name:repo}}}})
test('the approved app-wide release candidate can use the existing disposable browser fixture',()=>{
 assert.equal(isDisposableWritableBrowserJob(env,event()),true)
 for(const ref of ['migration/phase-2-3-writable-main-readiness','migration/phase-2-3-post-cutover-main-audit'])
  assert.equal(isDisposableWritableBrowserJob({...env,GITHUB_HEAD_REF:ref},event(ref)),true)
})
test('untrusted, draft, mismatched and live-event contexts cannot enable the local writable fixture',()=>{
 for(const [e,p] of [
  [env,event(branch,true)],[env,event(branch,false,'fork/UpTillDawn-Crew')],
  [env,event(branch,false,repo,'other')],[env,event('other')],
  [{...env,GITHUB_HEAD_REF:'other'},event('other')],
  [{...env,GITHUB_REPOSITORY:'other/UpTillDawn-Crew'},event()],
  [{...env,GITHUB_EVENT_NAME:'push'},event()],
  [{...env,GITHUB_EVENT_NAME:'workflow_dispatch'},event()],
  [{...env,GITHUB_ACTIONS:'false'},event()],[env,{}],
 ])assert.equal(isDisposableWritableBrowserJob(e,p),false)
})
test('the browser runtime still requires isolated transport, a fake hosted key and a local Worker',()=>{
 const script=readFileSync(new URL('../modern/tests/qa-local-standalone-browser.mjs',import.meta.url),'utf8')
 for(const boundary of [
  "assert.equal(process.env.BOT_SUPABASE_URL,db)",
  "assert.equal(process.env.BOT_DB_URL,'postgresql://postgres:postgres@127.0.0.1:54322/postgres')",
  "assert.equal(process.env.VITE_SUPABASE_ANON_KEY,fake)",
  "assert.ok(isDisposableWritableBrowserJob(process.env,event)",
  "COMPATIBLE_LOCAL_WORKERD_REQUIRED",
  "if(new URL(request.url).origin!==MAIN_QA_DATABASE)",
  "request.method!==",
  "return originalFetch(new Request(db+url.pathname+url.search",
 ])assert.ok(script.includes(boundary),boundary)
})

test('the exact combined candidate only unlocks its non-draft same-repo fixture',()=>{
 const head='automation/production-no-live-provider-probe'
 const env={GITHUB_ACTIONS:'true',GITHUB_EVENT_NAME:'pull_request',GITHUB_REPOSITORY:repo,GITHUB_HEAD_REF:head}
 const pull_request={head:{ref:head,repo:{full_name:repo}},base:{ref:'main',repo:{full_name:repo}},draft:false}
 assert.equal(isDisposableWritableBrowserJob(env,{pull_request}),true)
 assert.equal(isDisposableWritableBrowserJob(env,{pull_request:{...pull_request,draft:true}}),false)
 assert.equal(isDisposableWritableBrowserJob(env,{pull_request:{...pull_request,base:{ref:'production',repo:{full_name:repo}}}}),false)
})

test('the exact #580 same-repository candidate is bound in both workflow and local browser gate',()=>{
 const head='automation/production-release-guard'
 const e={...env,GITHUB_HEAD_REF:head}
 const accepted=event(head,false)
 accepted.pull_request.number=580
 assert.equal(isDisposableWritableBrowserJob(e,accepted),true)
 for(const rejected of [{...accepted.pull_request,number:579},{...accepted.pull_request,draft:true},
  {...accepted.pull_request,head:{ref:head,repo:{full_name:'fork/UpTillDawn-Crew'}}}]){
  assert.equal(isDisposableWritableBrowserJob(e,{pull_request:rejected}),false)
 }
})

test('Main completion can exercise writes only in the exact same-repository local fixture',()=>{
 const head='dot/main-completion-audit', e={...env,GITHUB_HEAD_REF:head}
 const accepted=event(head,true)
 accepted.pull_request.number=606
 assert.equal(isDisposableWritableBrowserJob(e,accepted),true)
 for(const rejected of [{...accepted.pull_request,number:605},
  {...accepted.pull_request,head:{ref:head,repo:{full_name:'fork/UpTillDawn-Crew'}}},
  {...accepted.pull_request,base:{ref:'production',repo:{full_name:repo}}}]){
  assert.equal(isDisposableWritableBrowserJob(e,{pull_request:rejected}),false)
 }
})
