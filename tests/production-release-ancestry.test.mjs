import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync, spawnSync} from 'node:child_process'
import {mkdtempSync, readFileSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'

const guard=fileURLToPath(new URL('../scripts/verify-production-release-ancestry.sh',import.meta.url))
const workflow=readFileSync(new URL('../.github/workflows/deploy-cloudflare.yml',import.meta.url),'utf8')
test('production ancestry precedes all Cloudflare mutations, including the secret-bearing Worker release',()=>{
 const gate=workflow.indexOf('bash "$gate" "$RELEASE_SHA" "$DISPATCH_MAIN_SHA"')
 assert.ok(gate>0&&workflow.includes('fetch-depth: 0'))
 assert.doesNotMatch(workflow,/wrangler (?:versions )?secret\s+(?:put|bulk|delete)/)
 for(const mutation of [/bash scripts\/deploy-production-worker-with-secrets\.sh/g,/npx wrangler deploy --config/g,/gh api -X (PATCH|POST)/g]){
  const matches=[...workflow.matchAll(mutation)]
  assert.ok(matches.length>0&&matches.every(x=>x.index>gate))
 }
})

test('release accepts Main history but fails closed on off-Main, rollback and stale tag',()=>{
 const cwd=mkdtempSync(join(tmpdir(),'upt-release-ancestry-'))
 const git=(...args)=>execFileSync('git',args,{cwd,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim()
 const verify=(candidate,main)=>spawnSync('bash',[guard,candidate,main],{cwd,encoding:'utf8'})
 try{
  git('init','-b','main')
  git('config','user.name','Local fixture')
  git('config','user.email','fixture@example.test')
  git('init','--bare','origin.git')
  git('remote','add','origin',join(cwd,'origin.git'))
  const commit=name=>{git('commit','--allow-empty','-m',name);return git('rev-parse','HEAD')}
  const before=commit('before')
  const deployed=commit('deployed')
  const candidate=commit('candidate')
  const main=commit('later Main')
  git('tag','production-current',deployed)
  git('push','origin','main','refs/tags/production-current')
  git('checkout','--detach',candidate)
  assert.equal(verify(candidate,main).status,0)
  assert.match(verify(main,main).stderr,/checkout does not match/)
  git('checkout','--detach',before)
  assert.match(verify(before,main).stderr,/roll back or diverge/)
  git('checkout','--detach',deployed)
  const offMain=commit('independent commit')
  assert.match(verify(offMain,main).stderr,/not part of Main/)
  git('checkout','--detach',candidate)
  git('push','origin',main+':refs/tags/production-current','--force')
  assert.match(verify(candidate,main).stderr,/roll back or diverge/)
  git('push','origin',':refs/tags/production-current')
  assert.match(verify(candidate,main).stderr,/could not read current production tag/)
 }finally{rmSync(cwd,{recursive:true,force:true})}
})
