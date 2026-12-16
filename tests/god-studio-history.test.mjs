import test from 'node:test'
import assert from 'node:assert/strict'
import {readGodStudioHistory,readGodProviderHistory} from '../lib/god-studio-history.ts'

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

const repo='example/repo'
const head={...pull.head,ref:'god-mode/review',repo:{full_name:'Example/Repo'}}
const providerPull={...pull,head}
test('provider history exposes only presentation fields, with genuine empty and irrelevant pulls preserved as empty',()=>{
 const commitWithMetadata={...commit,commit:{...commit.commit,author:{...commit.commit.author,email:'fixture@example.test'}}}
 assert.deepEqual(readGodProviderHistory([commitWithMetadata],[providerPull,
  {head:{ref:'feature/example'}},{head:{ref:head.ref,repo:null}},
  {head:{ref:head.ref,repo:{full_name:'other/fork'}}}],repo),
  {commits:[commit],pulls:[{...pull,head:{sha,ref:head.ref}}]})
 assert.deepEqual(readGodProviderHistory([],[],repo),{commits:[],pulls:[]})
})
test('provider history rejects partial or noncanonical relevant data and invalid collection bounds',()=>{
 for(const [commits,pulls] of [
  [null,[]],[[],{}],[Array(31).fill(commit),[]],[[],Array(101).fill(providerPull)],
  [[commit,{...commit,html_url:commit.html_url+'?unsigned'}],[]],
  [[{...commit,html_url:commit.html_url+'?unsigned'}],[]],
  [[],[{...providerPull,html_url:pull.html_url+'/files'}]],
  [[],[{...providerPull,head:{...head,repo:undefined}}]],
  [[],[{...providerPull,title:null}]],
 ])assert.equal(readGodProviderHistory(commits,pulls,repo),null)
})
