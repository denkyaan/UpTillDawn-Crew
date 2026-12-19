import test from 'node:test'
import assert from 'node:assert/strict'
import {godSessionState,signedReadAccess} from '../lib/god-session-check.ts'
import {readMakerReport} from '../lib/god-mode-error-triage.ts'
import {godGitHubConnectionStatus,godOverviewSavedGitHubRead} from '../lib/god-managed-github-read.ts'

const value='local-only-fixture-key'
const response=data=>Promise.resolve(data)
const stop=new AbortController().signal

test('an incomplete session reading never establishes access or expiry',async()=>{
 for(const evidence of [{data:true},{data:false},{data:true,error:false},{data:false,error:''}]){
  assert.equal(await godSessionState(()=>response(evidence)),'unavailable')
  assert.equal(await signedReadAccess(()=>response(evidence)),'unavailable')
 }
 assert.equal(await godSessionState(()=>response({data:true,error:null})),'active')
 assert.equal(await godSessionState(()=>response({data:false,error:null})),'expired')
})

test('incomplete incident packets do not establish status or confirmed absence',async()=>{
 for(const data of [null,[],{id:'incident-fixture'}]){
  assert.equal(await readMakerReport(()=>response({data}),stop),undefined)
  assert.deepEqual(await readMakerReport(()=>response({data,error:null}),stop),data)
 }
})

test('the Maker does not switch to a public lookup on an unconfirmed key-store response',async()=>{
 for(const data of [null,'',value]){
  await assert.rejects(godOverviewSavedGitHubRead(()=>response({data}),stop))
  assert.deepEqual(await godGitHubConnectionStatus(()=>response({data}),{},undefined),
   {credentialStored:null,managedReadStatus:'not-configured'})
 }
 assert.equal(await godOverviewSavedGitHubRead(()=>response({data:null,error:null}),stop),undefined)
 await assert.rejects(godOverviewSavedGitHubRead(()=>response({data:'',error:null}),stop))
 assert.equal(await godOverviewSavedGitHubRead(()=>response({data:value,error:null}),stop),value)
})
