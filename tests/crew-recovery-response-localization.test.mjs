import test from 'node:test'
import assert from 'node:assert/strict'
import {ChecklistCompletionFailure,checklistCompletionFailure,checklistCompletionMessages} from '../lib/crew/checklist-completion-result.ts'
import {ResponsibleAssignmentFailure,responsibleAssignmentFailure,responsibleAssignmentFormCopy} from '../lib/crew/responsible-assignment-result.ts'
import {workAttachmentCountUnavailableResponse} from '../lib/crew/work-attachment-confirmation.ts'

const endpoint='http://127.0.0.1/api/crew-action'
const otherLocales={nl:'en-US',fr:'nl-BE',en:'de-DE',de:'fr-BE'}
const attachmentCount={
 nl:'Het aantal bijlagen kon niet worden gecontroleerd. Probeer opnieuw.',
 fr:'Impossible de vérifier le nombre de pièces jointes. Réessayez.',
 en:'Could not check the attachment count. Please try again.',
 de:'Die Anzahl der Anhänge konnte nicht geprüft werden. Versuche es erneut.',
}
async function assertResponse(response,status,code,error){
 assert.equal(response.status,status)
 assert.equal(response.headers.get('Cache-Control'),'private, no-store')
 assert.deepEqual(await response.json(),{code,error})
}

for(const locale of Object.keys(attachmentCount)){
 test('crew recovery distinguishes rejection, uncertain save, and unavailable count in '+locale,async()=>{
  const request=new Request(endpoint,{headers:{
   cookie:'unrelated=fr; uptilldawn-language='+locale,
   'accept-language':otherLocales[locale],
  }})
  const checklist=checklistCompletionMessages(locale)
  const role=responsibleAssignmentFormCopy(locale)
  await assertResponse(checklistCompletionFailure(request,new ChecklistCompletionFailure('rejected')),422,'checklist_completion_rejected',checklist.errors.checklist_completion_rejected)
  await assertResponse(checklistCompletionFailure(request,new ChecklistCompletionFailure('unknown')),409,'checklist_completion_unknown',checklist.unknown)
  await assertResponse(responsibleAssignmentFailure(request,new ResponsibleAssignmentFailure('conflict')),422,'responsible_assignment_conflict',role.errors.responsible_assignment_conflict)
  await assertResponse(responsibleAssignmentFailure(request,new ResponsibleAssignmentFailure('unknown')),409,'responsible_assignment_unknown',role.unknown)
  await assertResponse(workAttachmentCountUnavailableResponse(request),503,'work_attachment_count_unavailable',attachmentCount[locale])
 })
}
test('missing or unsupported recovery preferences use the accepted browser language, then Dutch',async()=>{
 for(const [cookie,accept,locale] of [
  ['theme=dark','de-DE, en;q=0.8','de'],
  ['uptilldawn-language=unknown','fr-BE, en;q=0.6','fr'],
  ['uptilldawn-language=unknown','es-ES','nl'],
 ]){
  const request=new Request(endpoint,{headers:{cookie,'accept-language':accept}})
  await assertResponse(workAttachmentCountUnavailableResponse(request),503,'work_attachment_count_unavailable',attachmentCount[locale])
  await assertResponse(checklistCompletionFailure(request,new ChecklistCompletionFailure('unknown')),409,'checklist_completion_unknown',checklistCompletionMessages(locale).unknown)
  await assertResponse(responsibleAssignmentFailure(request,new ResponsibleAssignmentFailure('unknown')),409,'responsible_assignment_unknown',responsibleAssignmentFormCopy(locale).unknown)
 }
})
