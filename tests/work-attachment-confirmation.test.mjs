import test from 'node:test'
import assert from 'node:assert/strict'
import {editWorkWithAttachments,WorkAttachmentUnconfirmed} from '../lib/crew/work-attachment-confirmation.ts'

test('a lost edit response preserves uploads and does not retry the edit',async()=>{
 const lost=Error('fixture connection dropped')
 const calls=[]
 const edit=async()=>{calls.push('edit');throw lost}
 const cleanup=async()=>calls.push('cleanup')
 await assert.rejects(editWorkWithAttachments(['fixture/briefing.png'],edit,cleanup),WorkAttachmentUnconfirmed)
 assert.deepEqual(calls.splice(0),['edit'])
 await assert.rejects(editWorkWithAttachments([],edit,cleanup),error=>error===lost)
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
  const result=editWorkWithAttachments(paths,async()=>{calls.push('edit');return {error}},async()=>calls.push('cleanup'))
  if(!error)await result
  else if(error.code==='PGRST000')await assert.rejects(result,WorkAttachmentUnconfirmed)
  else await assert.rejects(result,/Instruction update failed/)
  assert.deepEqual(calls,expected)
 }
})
