import test from 'node:test'
import assert from 'node:assert/strict'
import {confirmWorkAttachment,confirmWorkInstructionCreation,editWorkWithAttachments,WorkAttachmentUnconfirmed} from '../lib/crew/work-attachment-confirmation.ts'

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

test('briefing evidence keeps a previously uploaded file when the follow-up read itself fails',async()=>{
 const proof={scope:'briefing_id',parent:'briefing',path:'fixture/briefing.png',actor:'editor',mime:'image/png'}
 const stages=[]
 const db={from(table){
  assert.equal(table,'work_attachments')
  return {select(fields){
   assert.equal(fields,'id,briefing_id,storage_path,uploaded_by,mime_type')
   const filters=[]
   const query={
    eq(key,value){filters.push([key,value]);return query},
    retry(flag){assert.equal(flag,false);return query},
    abortSignal(signal){assert.ok(signal instanceof AbortSignal);return query},
    maybeSingle(){
     stages.push(filters)
     return Promise.reject(TypeError('fixture connection was lost again'))
    },
   }
   return query
  }}
 }}
 let writes=0
 await assert.rejects(confirmWorkAttachment(db,proof,async()=>{
  writes++;return {error:{code:'PGRST000'}}
 }),WorkAttachmentUnconfirmed)
 assert.equal(writes,1)
 assert.deepEqual(stages,[[['briefing_id',proof.parent],['storage_path',proof.path],['uploaded_by',proof.actor]]])
})

test('an explicit duplicate parent rejection cannot trigger another briefing upload and a precise receipt can recover later',async()=>{
 let writes=0
 const id='00000000-0000-4000-8000-000000000001'
 await assert.rejects(confirmWorkInstructionCreation(id,async signal=>{
  assert.ok(signal instanceof AbortSignal)
  writes++;return {data:null,error:{code:'23505'}}
 }),{message:'Instruction insertion failed'})
 assert.equal(writes,1)
 await confirmWorkInstructionCreation(id,async()=>{writes++;return {data:{id},error:null}})
 assert.equal(writes,2)
})

test('a definite attachment-link rejection needs no recovery read, while an exact row recovers an interrupted acknowledgement',async()=>{
 const proof={scope:'briefing_id',parent:'briefing',path:'fixture/briefing.png',actor:'editor',mime:'image/png'}
 const row={id:'00000000-0000-4000-8000-000000000001',briefing_id:proof.parent,storage_path:proof.path,uploaded_by:proof.actor,mime_type:proof.mime}
 const noRead={from(){assert.fail('explicit rejection or confirmed save needs no recovery read')}}
 assert.equal(await confirmWorkAttachment(noRead,proof,async()=>({error:{code:'23505'}})),'rejected')
 assert.equal(await confirmWorkAttachment(noRead,proof,async()=>({error:null})),'saved')
 for(const [data,success] of [[row,true],[{...row,mime_type:'image/jpeg'},false],[null,false]]){
  const read={eq(){return read},retry(){return read},abortSignal(){return read},async maybeSingle(){return {data,error:null}}}
  const picked=confirmWorkAttachment({from:()=>({select:()=>read})},proof,async()=>{throw TypeError('fixture link timed out')})
  if(success)assert.equal(await picked,'saved')
  else await assert.rejects(picked,WorkAttachmentUnconfirmed)
 }
})
