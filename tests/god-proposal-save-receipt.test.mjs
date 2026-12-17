import test from 'node:test'
import assert from 'node:assert/strict'
import {readGodProposalSaveReceipt} from '../lib/god-source-proposal-receipt.ts'

const repository='denkyaan/UpTillDawn-Crew'
const proposal={number:55,url:`https://github.com/${repository}/pull/55`,sha:'a'.repeat(40),branch:'god-mode/1780000000000-1234abcd'}

test('App Studio clears a draft only after a complete proposal from its configured repository',()=>{
 assert.deepEqual(readGodProposalSaveReceipt({ok:true,proposal},repository),proposal)
 for(const input of [null,{}, {ok:false,proposal},{ok:true,proposal:[proposal]},...[
  {number:0},{number:'55'},{url:'https://example.invalid/pull/55'},
  {url:`https://github.com/${repository}/pull/56`},{sha:'pending'},
  {branch:'main'},{branch:'god-mode/1780000000000-1234abcd/extra'},
 ].map(delta=>({ok:true,proposal:{...proposal,...delta}}))])
  assert.equal(readGodProposalSaveReceipt(input,repository),null)
})
