import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
test('canonical publication retains its public smoke and has no legacy diagnostic job',()=>{
 const _p=readFileSync('.github/workflows/deploy-main.yml','utf8')
 assert.match(_p,/publish-main-writable-release\.mjs/)
 assert.match(_p,/published-main-smoke\.mjs/)
 assert.doesNotMatch(_p,/qa-main-runtime-diagnostic|qa-main-anonymous-acceptance|continue-on-error/)
})
