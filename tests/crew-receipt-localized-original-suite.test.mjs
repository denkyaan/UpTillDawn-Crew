import test from 'node:test'
import assert from 'node:assert/strict'
import {confirmCrewAction,crewConfirmationUnconfirmedResponse,isCrewConfirmationRpc,CrewConfirmationUnconfirmed} from '../lib/crew/crew-confirmation-receipt.ts'
import {confirmEventTaskEdit,confirmTaskAssignmentRemoval,readTaskRemovalScope,saveTaskAssignments,taskRemovalUnconfirmed,taskWriteUnconfirmed,TaskSaveUnconfirmed} from '../lib/crew/task-assignment-confirmation.ts'

const key=n=>'d0000000-0000-4000-8000-'+String(n).padStart(12,'0')
const [task,event,assignment,recipient]=[1,2,3,4].map(key)
const ok=data=>({data,error:null})
const offline=()=>{throw new Error('Temporary fixture outage')}
const copy={
 nl:['Wijziging niet bevestigd. Controleer de status voordat je het opnieuw probeert.','Opslag niet bevestigd. Controleer Taken vóór je opnieuw probeert.','Verwijdering niet bevestigd. Controleer Taken vóór je opnieuw probeert.'],
 en:['The change was not confirmed. Check its status before trying again.','Save unconfirmed. Check Tasks before retrying.','Removal unconfirmed. Check Tasks before retrying.'],
 fr:['La modification n’est pas confirmée. Vérifiez son statut avant de réessayer.','Enregistrement non confirmé. Vérifiez les tâches avant de réessayer.','Suppression non confirmée. Vérifiez les tâches avant de réessayer.'],
 de:['Die Änderung ist nicht bestätigt. Prüfe den Status, bevor du es erneut versuchst.','Speichern nicht bestätigt. Prüfe die Aufgaben vor einem neuen Versuch.','Entfernung nicht bestätigt. Prüfe die Aufgaben vor einem neuen Versuch.'],
}
test('Original Crew and task retry messages give localized operator guidance without a cacheable response',async()=>{
 for(const [language,cookie,accept] of [
  ['fr','other=1; uptilldawn-language=fr','de-DE'],
  ['de','other=1; uptilldawn-language=bad','de-AT,fr;q=0.4'],
  ['en',null,'en-GB'],
  ['nl','other=1',null],
  ['nl',null,'pt-PT'],
 ]){
  const headers=new Headers()
  if(cookie)headers.set('cookie',cookie)
  if(accept)headers.set('accept-language',accept)
  const request=new Request('https://crew.fixture.invalid/tasks',{headers})
  const responses=[crewConfirmationUnconfirmedResponse(request),taskWriteUnconfirmed(request,'crew_task_edit_unconfirmed'),taskRemovalUnconfirmed(request)]
  for(const [i,response] of responses.entries()){
   assert.equal(response.status,409)
   assert.equal(response.headers.get('cache-control'),'private, no-store')
   assert.deepEqual(await response.json(),{
    code:['crew_confirmation_unconfirmed','crew_task_edit_unconfirmed','task_removal_unconfirmed'][i],
    error:copy[language][i],
   })
  }
 }
})

test('Original Crew acknowledgements use the exact signed return type; incomplete or lost receipts remain uncertain',async()=>{
 const voidActions=['upt_acknowledge_briefing','upt_mark_notification_read','upt_complete_event_onboarding_step']
 const instruction='upt_acknowledge_personal_instruction'
 for(const name of [...voidActions,instruction])assert.equal(isCrewConfirmationRpc(name),true)
 assert.equal(isCrewConfirmationRpc('upt_other_ordinary_action'),false)
 for(const name of voidActions){
  assert.equal(await confirmCrewAction(name,async()=>ok(null)),true)
  await assert.rejects(confirmCrewAction(name,async()=>ok(assignment)),CrewConfirmationUnconfirmed)
 }
 assert.equal(await confirmCrewAction(instruction,async()=>ok(assignment)),true)
 for(const value of [null,'','00000000-0000-0000-0000-000000000000',{},42])await assert.rejects(confirmCrewAction(instruction,async()=>ok(value)),CrewConfirmationUnconfirmed)
 assert.equal(await confirmCrewAction(instruction,async()=>({data:null,error:{code:'23514'}})),false)
 for(const reader of [offline,async()=>({data:null,error:{code:'PGRST000'}}),async()=>({data:null,error:{message:'unconfirmed'}})]){
  let calls=0
  await assert.rejects(confirmCrewAction(instruction,async()=>{calls++;return reader()}),CrewConfirmationUnconfirmed)
  assert.equal(calls,1)
 }
})

test('Original event task edits recover the exact description once and require confirmation before declaring a task removed',async()=>{
 const target={id:task,title:'Check crew entrance',description:'Before doors open'}
 const row={...target,event_id:event}
 for(const [stored,accepted] of [[row,true],[{...row,title:'Previous title'},false],[{...row,description:''},false],[{...row,event_id:null},false],[null,false],[offline,false]]){
  const calls=[]
  const pending=confirmEventTaskEdit(target,async()=>{calls.push('edit');return ok(assignment)},async()=>{
   calls.push('read')
   return typeof stored==='function'?stored():ok(stored)
  })
  if(accepted)assert.equal(await pending,true)
  else await assert.rejects(pending,TaskSaveUnconfirmed)
  assert.deepEqual(calls,['edit','read'])
 }
 assert.equal(await confirmTaskAssignmentRemoval(async()=>ok({id:assignment})).catch(error=>error.cause),'task_removal_unconfirmed')
 await assert.rejects(readTaskRemovalScope(offline),{cause:'task_removal_unconfirmed'})
})

test('Original leaving task attachments during upload stops confirmation without deleting or reassigning the task',async()=>{
 for(const attachmentFinished of [true,false]){
  const ctrl=new AbortController()
  const signals=[]
  const started=Promise.withResolvers(),attachment=Promise.withResolvers()
  const pending=saveTaskAssignments([recipient],{
   async create(signal){signals.push(signal.aborted);return ok(task)},
   async assign(id,user,signal){assert.deepEqual([id,user],[task,recipient]);signals.push(signal.aborted);return ok(assignment)},
   read:()=>assert.fail('confirmed assignment needs no follow-up read'),
   attach(id){assert.equal(id,task);started.resolve();return attachment.promise},
   remove:()=>assert.fail('closing the workspace must not delete an existing task'),
   retainOnAttachmentError:()=>assert.fail('closing the workspace is not an attachment refusal'),
  },8000,6000,ctrl.signal)
  await started.promise
  ctrl.abort()
  if(attachmentFinished)attachment.resolve()
  else attachment.reject(new Error('Fixture upload interrupted'))
  await assert.rejects(pending,TaskSaveUnconfirmed)
  assert.deepEqual(signals,[false,false])
 }
})
