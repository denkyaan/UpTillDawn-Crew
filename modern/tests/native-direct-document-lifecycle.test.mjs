import test from 'node:test'
import assert from 'node:assert/strict'
import {createClient} from '@supabase/supabase-js'
import {names,request,fields,fixture,receipt} from '../../tests/fixtures/event-document-write-fixtures.mjs'
import {nativeWaveNineResponse as nativeText} from '../src/api/native-wave-nine-safe-actions.ts'
import {finalCrewActionResponse as nativeFile} from '../src/api/native-final-crew-actions.ts'
import {megaOperationsResponse as nativeArchive} from '../src/api/native-mega-operations-actions.ts'

const operations=[
 ['archiveEventDocument','document_id',[
  ['archive-ok',200,null,['archive','archived-delete']],
  ['archive-missing',409,'document_archive_unconfirmed',['archive']],
  ['archive-invalid',409,'document_archive_unconfirmed',['archive']],
  ...['error','unexpected','empty','other'].map(kind=>['archive-cleanup-'+kind,409,'document_cleanup_unconfirmed',['archive','archived-delete']]),
 ]],
 ...['removeOperationalChecklistItem','reopenOperationalChecklistItem'].map(action=>[action,'item_id',[
  ['checklist-ok',200,null,['checklist-write','checklist-cleanup']],
  ['checklist-wrong-row',503,'checklist_item_read_unconfirmed',[]],
  ['checklist-rejected',422,null,['checklist-write']],
  ['checklist-unknown',409,'checklist_item_write_unconfirmed',['checklist-write']],
  ['checklist-wrong-photo',409,'checklist_item_cleanup_unconfirmed',['checklist-write']],
  ['checklist-cleanup-error',409,'checklist_item_cleanup_unconfirmed',['checklist-write','checklist-cleanup']],
  ['checklist-cleanup-empty',409,'checklist_item_cleanup_unconfirmed',['checklist-write','checklist-cleanup']],
 ]]),
 ['removeTaskAssignment','assignment_id',[
  ['remove-ok',200,null,['remove-assignment']],
  ['remove-unexpected',409,'task_removal_unconfirmed',['remove-assignment']],
  ['remove-unavailable',409,'task_removal_unconfirmed',['remove-assignment']],
  ['remove-read-unavailable',503,'task_removal_check_unavailable',[]],
  ['remove-stale',422,null,[]],
 ]],
]
for(const [action,field,cases] of operations)test('native Worker action '+action+' preserves exact durable state and localized recovery',async()=>{
 for(const [mode,status,code,log] of cases){
  for(const locale of ['nl','fr','en','de']){
   const {db,calls}=fixture(createClient,mode)
   const fd=new FormData();fd.set(field,receipt)
   const [req,id]=request(action,fd,locale)
   const response=await nativeArchive(req,db,id)
   assert.equal(response.status,status,mode)
   if(code){
    const body=await response.json()
    assert.equal(body.code,code,mode)
    assert.ok(body.error.length>20)
    assert.equal(response.headers.get('Cache-Control'),'private, no-store')
   }
   assert.deepEqual(calls.map(x=>x[0]),log,mode)
  }
 }
})

for(const action of names)test('native Worker '+action+' recovers only the exact committed document',async()=>{
 const handle=action.endsWith('Document')?nativeFile:nativeText
 for(const [mode,confirmed] of [
  ['ok',true],['lost-response',true],['broken-response',true],['nil-receipt',true],
  ['missing',false],['lookup-error',false],['wrong-scope',false],['wrong-object',false],['duplicated',false],['nil-lookup',false],
 ]){
  const {db,calls,uploads}=fixture(createClient,mode)
  const [req,id]=request(action,fields(action),'fr')
  const response=await handle(req,db,id)
  assert.equal(response.status,confirmed?200:409,mode)
  if(!confirmed)assert.equal((await response.json()).code,'document_unconfirmed')
  assert.equal(uploads.size,1,mode)
  assert.deepEqual(calls.map(x=>x[0]),mode==='ok'?['upload','register']:['upload','register','verify'])
 }
 const uploading=Promise.withResolvers(),release=Promise.withResolvers(),parent=new AbortController()
 const {db,calls}=fixture(createClient,'ok',()=>{uploading.resolve();return release.promise})
 const [req,id]=request(action,fields(action),'de',parent.signal)
 const pending=handle(req,db,id)
 try{
  await uploading.promise
  parent.abort()
  const response=await pending
  assert.equal(response.status,409)
  assert.equal((await response.json()).code,'document_unconfirmed')
 }finally{release.resolve()}
 await new Promise(resolve=>setImmediate(resolve))
 assert.deepEqual(calls.map(x=>x[0]),['upload'])
})
