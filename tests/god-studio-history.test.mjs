import test from 'node:test'
import assert from 'node:assert/strict'
import {readGodStudioHistory} from '../lib/god-studio-history.ts'

const sha='a'.repeat(40)
const commit={sha,html_url:'https://github.com/example/repo/commit/'+sha,
 commit:{message:'Retain the earlier version',author:{date:'2026-12-13T16:00:00Z'}}}
const pull={number:1,html_url:'https://github.com/example/repo/pull/1',title:'Review',head:{sha,ref:'work'}}
test('confirmed history preserves the exact commit and PR and distinguishes a genuinely empty result',()=>{
 assert.deepEqual(readGodStudioHistory({commits:[commit],pulls:[pull]}),{commits:[commit],pulls:[pull]})
 assert.deepEqual(readGodStudioHistory({commits:[],pulls:[]}),{commits:[],pulls:[]})
})
test('unverified or duplicate records do not become an actionable release list',()=>{
 for(const data of [null,[],{commits:[],pulls:null},
  {commits:[{}],pulls:[]},{commits:[{...commit,sha:'a'}],pulls:[]},
  {commits:[{...commit,commit:{...commit.commit,author:{date:'unavailable'}}}],pulls:[]},
  {commits:[commit,commit],pulls:[pull]},{commits:[commit],pulls:[pull,pull]},
  {commits:[],pulls:[{...pull,head:null}]},{commits:[],pulls:[{...pull,number:0}]},
 ])assert.equal(readGodStudioHistory(data),null)
})
