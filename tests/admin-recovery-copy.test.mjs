import test from 'node:test'
import assert from 'node:assert/strict'
import {platformSettingsCopy,platformOperationCopy,platformOperationFailure,PlatformOperationFailure} from '../lib/administration/platform-operation-receipts.ts'
import {qrResourceRegistrationMessages,qrRegistrationFailure,QrRegistrationFailure,qrRegistrationFields} from '../lib/qr-resource-registration.ts'
import {shiftPlanCopy,shiftPlanUnknown} from '../lib/crew/shift-plan-copy.ts'

for(const locale of ['nl','fr','en','de']){
 test('recovery messages match the active settings and QR form in '+locale,async()=>{
  const request=new Request('https://crew.example.invalid/admin',{
   headers:{Cookie:'uptilldawn-language='+locale,'Accept-Language':locale==='en'?'nl':'en'},
  })
  const platform=platformSettingsCopy(locale),event=platformOperationCopy(locale)
  const qr=qrResourceRegistrationMessages(locale)
  const rejected=[
   [platformOperationFailure(request,new PlatformOperationFailure('rejected',true)),'platform_operation_rejected',platform.errors.platform_operation_rejected],
   [qrRegistrationFailure(request,new QrRegistrationFailure('rejected')),'qr_registration_rejected',qr.errors.qr_registration_rejected],
  ]
  const unknown=[
   [platformOperationFailure(request,new PlatformOperationFailure('unknown',true)),'platform_operation_unknown',platform.unknown],
   [qrRegistrationFailure(request,new QrRegistrationFailure('unknown')),'qr_registration_unknown',qr.unknown],
  ]
  for(const [status,responses] of [[422,rejected],[409,unknown]])for(const [response,code,error] of responses){
   assert.equal(response.status,status)
   assert.equal(response.headers.get('cache-control'),'private, no-store')
   assert.equal(response.headers.get('location'),null)
   assert.deepEqual(await response.json(),{code,error})
  }
  assert.notEqual(platform.errors.platform_operation_rejected,event.errors.platform_operation_rejected)
  assert.equal(platform.refresh,event.refresh)
  assert.ok(qrRegistrationFields[locale].help.includes('/inventory'))
  assert.equal(qrRegistrationFields[locale].types.length,6)
  const shift=shiftPlanCopy(locale)
  assert.equal(shift.unknown,shiftPlanUnknown[locale])
  assert.equal(new Set([shift.saved,shift.refresh,shift.unknown,shift.errors.action_failed,shift.errors.workplace_capacity_exceeded]).size,5)
 })
}
