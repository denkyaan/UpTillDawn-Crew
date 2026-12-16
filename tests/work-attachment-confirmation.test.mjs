import test from 'node:test'
import assert from 'node:assert/strict'
import {editWorkWithAttachments,WorkAttachmentUnconfirmed} from '../lib/crew/work-attachment-confirmation.ts'

const expectedRow={id:'synthetic-id',title:'Synthetic title',body:'Synthetic content'}

test('a lost edit response preserves uploads and does not retry the edit',async()=>{
 const lost=Error('fixture connection dropped')
 const calls=[]
 const edit=async()=>{calls.push('edit');throw lost}
 const cleanup=async()=>calls.push('cleanup')
 await assert.rejects(editWorkWithAttachments(['fixture/briefing.png'],expectedRow,edit,cleanup),WorkAttachmentUnconfirmed)
 assert.deepEqual(calls.splice(0),['edit'])
 await assert.rejects(editWorkWithAttachments([],expectedRow,edit,cleanup),WorkAttachmentUnconfirmed)
 assert.deepEqual(calls,['edit'])
})

test('only a definite rejected instruction edit may clean up its new uploads',async()=>{
 for(const [paths,error,expected] of [
  [['fixture/new.png'],{code:'23514'},['edit','cleanup']],
  [['fixture/new.png'],{code:'PGRST000'},['edit']],
  [[],{code:'23514'},['edit']],
  [['fixture/new.png'],null,['edit']],
 ]){
  const calls=[]
  const result=editWorkWithAttachments(paths,expectedRow,async()=>{calls.push('edit');return {error,data:error?null:expectedRow}},async()=>calls.push('cleanup'))
  if(!error)await result
  else if(error.code==='PGRST000')await assert.rejects(result,WorkAttachmentUnconfirmed)
  else await assert.rejects(result,/Instruction update failed/)
  assert.deepEqual(calls,expected)
 }
})

test('an empty receipt or stale payload does not confirm text-only edits',async()=>{
 for(const data of [null,[],{...expectedRow,title:'Older title'}]){
  let submits=0
  await assert.rejects(editWorkWithAttachments([],expectedRow,async signal=>{
   assert.ok(signal instanceof AbortSignal)
   submits++
   return {data,error:null}
  },async()=>assert.fail('No file to clean up')),WorkAttachmentUnconfirmed)
  assert.equal(submits,1)
 }
})
