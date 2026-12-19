import test from 'node:test'
import assert from 'node:assert/strict'
import {readGodCodeProposal,readGodProposalSaveReceipt,readGodTextProposal} from '../lib/god-source-proposal-receipt.ts'
import {editablePath} from '../lib/god-studio.ts'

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

test('a Maker text proposal is accepted only with pinned, unique, readable source and a complete draft',()=>{
 const path='components/example.tsx', other='components/another.tsx'
 const change={path,content:'export const ready=true'}
 const valid={base:'a'.repeat(40),title:'Safe synthetic draft',answer:'No changes published',
  changes:[change],selectedFiles:[path],sourceSelection:'Exact context'}
 assert.deepEqual(readGodTextProposal(valid,editablePath),valid)
 assert.deepEqual(readGodTextProposal({...valid,changes:[{path,content:null},{path:other,content:'new'}]},editablePath)?.changes,
  [{path,content:null},{path:other,content:'new'}])
 for(const incomplete of [null, undefined, [], {}, ...[
  {base:'pending'},{title:null},{answer:[]},{changes:[]},
  {changes:[null]},{changes:[{path,content:12}]},{changes:[change,change]},
  {changes:[{path:'../outside.tsx',content:'no'}]},{selectedFiles:[]},{selectedFiles:[path,path]},
  {selectedFiles:[null]},{selectedFiles:['not-source.bin']},{sourceSelection:undefined},
 ].map(delta=>({...valid,...delta}))]){
  assert.equal(readGodTextProposal(incomplete,editablePath),null)
 }
})

test('God code proposal allows an explanation without edits and rejects broken or duplicate edits',()=>{
 const path='components/example.tsx',allow=file=>file===path
 assert.deepEqual(readGodCodeProposal({answer:'Open another file first.',changes:[]},allow),{answer:'Open another file first.',changes:[]})
 const change={path,content:'export const example = true'}
 assert.deepEqual(readGodCodeProposal({answer:'Proposal',changes:[change]},allow),{answer:'Proposal',changes:[change]})
 for(const input of [null,{answer:null,changes:[]},{answer:'Proposal',changes:null},{answer:'Proposal',changes:[change,change]},
  {answer:'Proposal',changes:[{...change,path:'other.ts'}]},{answer:'Proposal',changes:[{path}]},
  {answer:'Proposal',changes:[{...change,extra:true}]},{answer:'Proposal',changes:[{...change,content:'x'.repeat(500001)}]}])
  assert.equal(readGodCodeProposal(input,allow),null)
})
