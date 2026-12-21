'use server'

import {EventCreateFormError,parseEventDuplicate} from '../../modern/src/shared/event-create-form.ts'
import {rosterControl,rosterReasonLength} from '@/lib/crew/roster-form-control'
import {confirmCrewAction,CrewConfirmationUnconfirmed} from '@/lib/crew/crew-confirmation-receipt'
import {confirmHandoverWrite,handoverSaveCopy} from '@/lib/operations/handover-save-receipt'
import {handoverSaveFields,handoverAcceptFields} from '@/lib/operations/handover-form'
import {insertWorkplace,saveWorkplace} from '@/lib/crew/workplace-maintenance'
import {parseWorkplaceCreation,parseWorkplaceUpdate} from '@/modern/src/shared/workplace-update-form'
import {parseEventUpdate} from '@/modern/src/shared/event-update-form'
import {confirmPlatformRow,PlatformOperationFailure} from '@/lib/administration/platform-operation-receipts'
import {confirmEmergencySave} from '@/lib/events/emergency-save-confirmation'

import {priceListDocumentTitle,workplaceTextDocumentFileName,eventDocumentDescriptionPreview} from '@/lib/crew/price-list-document-title'
import {mutateChecklistItem} from '@/lib/crew/checklist-item-mutation'

import {confirmInventoryWrite,confirmVoidInventoryWrite} from '@/lib/crew/inventory-write-receipt'
import {inventoryFormQuantity,inventoryFormText,inventoryFormValue} from "@/lib/crew/inventory-form-fields"
import {confirmChecklistLifecycle} from '@/lib/crew/checklist-lifecycle-receipt'
import {readChecklistWorkplaceEvent,requireChecklistCreation} from '@/lib/crew/checklist-creation-receipt'
import {confirmEventConfiguration,confirmEventLifecycle} from '@/lib/events/event-configuration-receipt'
import {uploadChecklistEvidence,confirmChecklistCompletion,ChecklistCompletionFailure} from '@/lib/crew/checklist-completion-result'
import {confirmAssignedTaskCreation,confirmedTaskCleanup,confirmTaskAssignmentRemoval,readTaskRemovalScope,saveTaskAssignments} from '@/lib/crew/task-assignment-confirmation'
import {confirmDriverTripSave,driverTripSaveCopy} from '@/lib/operations/driver-trip-save-receipt'
import {parseDriverRoutePoint} from '@/lib/operations/driver-route-estimate'
import {driverTripShiftEligibility} from '@/lib/operations/driver-trip-shift-observation'
import {getCurrentUser} from '@/lib/actions/auth'
import {CREW_ATTACHMENT_BATCH_LIMIT,CREW_BRIEFING_BODY_LIMIT} from '@/lib/crew-briefing-template'
import {parseBrusselsRosterTime} from '@/lib/administration/roster-local-time'
import {ADMINISTRATION_PERSONNEL_PATH,confirmPersonnelApproval,isAdministrationPersonnelAction,nextPendingPersonnelWithinDeadline,personnelActionReturn} from '@/lib/personnel-workspace'
import {confirmedNotificationInboxCount,notificationInboxIntent,NotificationInboxWriteUnconfirmed,requestNotificationInboxUpdate} from '@/lib/notification-inbox-intent'
import { createClient } from '@/lib/supabase/crew-server'
import {requireConfirmedAdminAction} from '../administration/confirmed-action-admin.ts'
import {confirmEventMemberWrite,eventMemberReceiptFields,eventMemberRole,planAvailableEventMembers} from '../crew/event-member-receipt.ts'
import {availabilityUnconfirmed,confirmEventAvailability} from '../crew/event-availability-receipt.ts'
import {qrSignedSession} from '../qr-entry-read.ts'
import {requestQueryOnce,withRequestDeadline} from '../request-deadline.ts'
import { markSaveSuccess, revalidatePath } from '@/lib/save-success'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { drivingRouteGeoapify, geocodeGeoapify } from '@/lib/geoapify'
import { fetchFacebookEventInfo } from '@/lib/facebook-event'
import {confirmResponsibleAssignment,ResponsibleAssignmentFailure} from '@/lib/crew/responsible-assignment-result'
import {declineRequiresReason} from '@/lib/crew-self-service'
import { workplaceCapacityError } from '@/lib/workplace-capacity'
import {checklistFormCheckbox,checklistFormText,selectedBriefingDocument} from '@/lib/crew/checklist-form-fields'
import {confirmShiftDecision,confirmShiftPlan,confirmShiftRequest} from '@/lib/crew/shift-change-request-receipt'
import {emergencyDialNumber} from '@/lib/emergency-mode'
import {parseEmergencyForm} from '@/lib/events/emergency-form-fields'
import { safeUploadName, validateUploadSecurity } from '@/lib/upload-security'
import {archiveEventDocumentAndCleanup,confirmedDocumentWorkplace,confirmUploadedEventDocument,eventDocumentUploadField,uploadEventDocumentOnce,type DocumentDb} from '@/lib/crew/event-document-write-confirmation'
import {confirmWorkAttachment,confirmWorkInstructionCreation,editWorkWithAttachments,requireWorkAttachmentCapacity,WorkAttachmentUnconfirmed,type WorkAttachmentDb} from '@/lib/crew/work-attachment-confirmation'
const uuid=z.string().uuid()
const text=z.string().trim().min(1).max(200)
async function adminClient(){
  return requireConfirmedAdminAction(createClient)
}

async function approvedClient(){
 const access=await withRequestDeadline(6500,async signal=>{
  const s=await createClient()
  signal.throwIfAborted()
  const actor=qrSignedSession(await s.auth.getUser())
  signal.throwIfAborted()
  if(actor.status!=='ready')return {status:actor.status} as const
  const {data:rows,error}=await requestQueryOnce(s.rpc('upt_current_profile'),signal)
  signal.throwIfAborted()
  if(error||!Array.isArray(rows)||rows.length>1)return {status:'unavailable'} as const
  const profile=rows[0]
  if(!profile||profile.approved===false||profile.account_blocked===true)return {status:'restricted'} as const
  // Never borrow the permanent profile role when the selected role read fails.
  if(profile.approved!==true)return {status:'unavailable'} as const
  const {data:role,error:roleError}=await requestQueryOnce(s.rpc('upt_current_effective_role'),signal)
  signal.throwIfAborted()
  if(roleError||typeof role!=='string'||!role.trim())return {status:'unavailable'} as const
  return {status:'ready',s,user:actor.user,profile:{...profile,role}} as const
 }).catch(()=>({status:'unavailable'} as const))
 if(access.status==='signIn')throw Error('Aanmelden vereist.')
 if(access.status==='restricted')throw Error('ACCOUNT NOG NIET GOEDGEKEURD')
 if(access.status!=='ready')throw Error('De aanvraag kon niet worden verwerkt. Probeer opnieuw.')
 return {s:access.s,user:access.user,profile:access.profile}
}
function check(error:{code?:string}|null){if(error){console.error('[Crew mutation]',{code:error.code});throw new Error('Opslaan mislukt. Controleer je invoer en probeer opnieuw.')}}
function requireManager(role:string){if(!['admin','responsible_lead'].includes(role))throw new Error('Geen toegang.')}
function crewPreflight<T>(read:(signal:AbortSignal)=>PromiseLike<T>){
 return withRequestDeadline(3500,read).catch(()=>{throw new Error('De aanvraag kon niet worden verwerkt. Probeer opnieuw.')})
}
async function requireEventManager(
 s: Awaited<ReturnType<typeof createClient>>,
 userId: string,
 role: string,
 eventId: string,
){
 if(role==='admin')return
 if(role!=='responsible_lead')throw new Error('Geen toegang.')
 const {data,error}=await crewPreflight(signal=>requestQueryOnce(s.from('event_members')
  .select('event_id')
  .eq('event_id',eventId)
  .eq('user_id',userId)
  .in('event_role',['responsible_lead','admin'])
  .maybeSingle(),signal))
 check(error)
 if(!data)throw new Error('Je bent niet als verantwoordelijke aan dit evenement toegewezen.')
}
async function requireFeature(
 s: Awaited<ReturnType<typeof createClient>>,
 role: string,
 feature: string,
 eventId: string | null,
 workplaceId: string | null = null,
){
 if(role==='admin')return
 const {data,error}=await crewPreflight(signal=>requestQueryOnce(s.rpc('upt_feature_allowed',{
  p_feature:feature,
  p_event:eventId ?? undefined,
  p_workplace:workplaceId ?? undefined,
 }),signal))
 if(error||!data)throw new Error('Deze functie is voor jouw rol op dit moment niet beschikbaar.')
}
type WorkPhotoTarget = { type: 'briefing' | 'instruction' | 'task'; id: string }
const eventDocumentTypes=new Map([
 ['image/jpeg','jpg'],
 ['image/png','png'],
 ['image/webp','webp'],
 ['application/pdf','pdf'],
 ['text/plain','txt'],
 ['text/csv','csv'],
 ['application/vnd.openxmlformats-officedocument.wordprocessingml.document','docx'],
 ['application/vnd.openxmlformats-officedocument.presentationml.presentation','pptx'],
 ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','xlsx'],
])
const photoTypes = new Map([
 ['image/jpeg','jpg'],
 ['image/png','png'],
 ['image/webp','webp'],
 ['video/mp4','mp4'],
 ['video/webm','webm'],
 ['video/quicktime','mov'],
 ['application/pdf','pdf'],
 ['text/plain','txt'],
 ['text/csv','csv'],
 ['application/vnd.openxmlformats-officedocument.wordprocessingml.document','docx'],
 ['application/vnd.openxmlformats-officedocument.presentationml.presentation','pptx'],
 ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','xlsx'],
])
async function workPhotoFiles(fd: FormData,document:FormDataEntryValue|null=fd.get('briefing_document')) {
 const files=[...fd.getAll('photos'),document].filter((value):value is File=>value instanceof File&&value.size>0)
 if(files.length>CREW_ATTACHMENT_BATCH_LIMIT)throw new Error('Je kunt maximaal 6 bijlagen toevoegen.')
 for(const file of files)await validateUploadSecurity(file)
 return files
}
async function rollbackWorkPhotos(s:Awaited<ReturnType<typeof createClient>>,paths:string[]){
 if(!paths.length)return
 try{
  const receipt=await s.from('work_attachments').delete().in('storage_path',paths).select('storage_path')
  if(receipt?.error!==null||!Array.isArray(receipt.data))return
  const requested=new Set(paths)
  const removed=[...new Set(receipt.data.map(row=>row?.storage_path)
   .filter((path):path is string=>typeof path==='string'&&requested.has(path)))]
  if(removed.length)await s.storage.from('work-media').remove(removed)
 }catch{/* Preserve files unless metadata deletion was confirmed. */}
}
async function uploadWorkPhotos(
 s:Awaited<ReturnType<typeof createClient>>,
 userId:string,
 target:WorkPhotoTarget,
 files:File[],
){
 if(!files.length)return [] as string[]
 const key=target.type==='briefing'?'briefing_id':target.type==='instruction'?'personal_instruction_id':'task_id'
 await requireWorkAttachmentCapacity(files.length,signal=>s.from('work_attachments')
  .select('id',{count:'exact',head:true}).eq(key,target.id).retry(false).abortSignal(signal))
 const uploaded:string[]=[]
 try{
  for(const file of files){
   const ext=photoTypes.get(file.type)!
   const storagePath=`${userId}/${target.type}/${target.id}/${crypto.randomUUID()}.${ext}`
   const {error:uploadError}=await s.storage.from('work-media').upload(storagePath,file,{contentType:file.type,upsert:false})
   if(uploadError) throw new Error('Media uploaden mislukt.')
   const parent=target.type==='briefing'
    ? {briefing_id:target.id}
    : target.type==='instruction'
      ? {personal_instruction_id:target.id}
      : {task_id:target.id}
   const proof={scope:key,parent:target.id,path:storagePath,actor:userId,mime:file.type} as const
   const status=await confirmWorkAttachment(s as unknown as WorkAttachmentDb,proof,()=>s.from('work_attachments').insert({
    ...parent,storage_path:storagePath,mime_type:file.type,uploaded_by:userId,
   }))
   if(status==='rejected'){
    try{await s.storage.from('work-media').remove([storagePath])}catch{/* Fresh unlinked object only. */}
    throw new Error('Media koppelen mislukt.')
   }
   uploaded.push(storagePath)
  }
  return uploaded
 }catch(error){
  if(!(error instanceof WorkAttachmentUnconfirmed))await rollbackWorkPhotos(s,uploaded)
  throw error
 }
}
function shiftMutationCheck(error:{code?:string;message?:string}|null){
 const notice=workplaceCapacityError(error)
 if(notice)throw new Error(notice)
 check(error)
}
function dates(fd:FormData,start:string,end:string,read=(data:FormData,name:string)=>data.get(name)){
 const a=z.string().datetime({offset:true}).parse(read(fd,start)),b=z.string().datetime({offset:true}).parse(read(fd,end))
 if(Date.parse(b)<=Date.parse(a)) throw new Error('Einde moet na begin liggen.')
 return [a,b]
}
async function eventLocation(fd:FormData,override?:{venue?:string|null;address?:string|null}){
 const venue=String(override?.venue??fd.get('venue')??'').trim().slice(0,200)
 const address=String(override?.address??fd.get('address')??'').trim().slice(0,500)
 const rawLatitude=override?.address||override?.venue?'':String(fd.get('latitude')||'').trim()
 const rawLongitude=override?.address||override?.venue?'':String(fd.get('longitude')||'').trim()
 const latitude=rawLatitude?z.coerce.number().min(-90).max(90).parse(rawLatitude):null
 const longitude=rawLongitude?z.coerce.number().min(-180).max(180).parse(rawLongitude):null
 if((latitude===null)!==(longitude===null)){
  throw new Error('Selecteer een geldige locatie of adres uit de suggesties.')
 }
 // Manual address entry never invokes a provider automatically.
 // Unknown GPS coordinates remain null, not a fabricated or guessed location.
 return {venue,address,latitude,longitude}
}
function optionalIso(fd:FormData,name:string){
 const raw=String(fd.get(name)||'').trim()
 return raw?z.string().datetime({offset:true}).parse(raw):null
}

function optionalPositiveInt(fd:FormData,name:string){
 const raw=String(fd.get(name)||'').trim()
 return raw?z.coerce.number().int().min(1).max(10000).parse(raw):null
}
export async function createEvent(fd:FormData){
 const {s,user}=await adminClient()
 const facebookUrl=String(fd.get('facebook_event_url')||'').trim()
 const imported=facebookUrl?await fetchFacebookEventInfo(facebookUrl):null
 const manualName=String(fd.get('name')||'').trim()
 const name=text.parse(imported?.name||manualName)
 const start=imported?.startAt||optionalIso(fd,'start_at')
 const end=imported?.endAt||optionalIso(fd,'end_at')
 const maxJoiners=optionalPositiveInt(fd,'max_joiners')
 if(!start||!end)throw new Error('Vul start- en einduur in wanneer Facebook deze niet openbaar meegeeft.')
 const registrationDeadline=optionalIso(fd,'registration_deadline')||start
 if(Date.parse(end)<=Date.parse(start))throw new Error('Einde moet na begin liggen.')
 if(Date.parse(registrationDeadline)>Date.parse(start))throw new Error('De aanmelddeadline moet vóór of op de start van het evenement liggen.')
 const location=await eventLocation(fd,{
  venue:imported?.venue||undefined,
  address:imported?.address||undefined,
 })
 const {error}=await s.from('events').insert({
  name,
  venue:location.venue,
  address:location.address,
  latitude:location.latitude,longitude:location.longitude,
  start_at:start,end_at:end,start_date:start,end_date:end,
  registration_deadline:registrationDeadline,
  max_joiners:maxJoiners,
  facebook_event_url:facebookUrl?(imported?.sourceUrl||facebookUrl):null,
  checkin_radius_m:z.coerce.number().int().min(10).max(10000).parse(fd.get('radius')||100),
  created_by:user.id,
 })
 check(error);await revalidatePath('/events')
}
export async function addWorkplace(fd:FormData){
 const {s}=await adminClient()
 const input=parseWorkplaceCreation(fd)
 if('code' in input)return {code:input.code}
 const result=await insertWorkplace(input.values.sort_order,
  signal=>s.from('workplaces').select('sort_order').eq('event_id',input.event).order('sort_order',{ascending:false})
   .limit(1).retry(false).abortSignal(signal).maybeSingle(),
  (id,order,signal)=>s.from('workplaces').insert({...input.values,id,event_id:input.event,sort_order:order})
   .select('id').retry(false).abortSignal(signal).maybeSingle())
 if('saved' in result){await revalidatePath('/events');await revalidatePath('/workplaces');await revalidatePath('/shifts')}
 return result
}
export async function updateWorkplace(fd:FormData){
 const {s}=await adminClient()
 const input=parseWorkplaceUpdate(fd)
 if('code' in input)return {code:input.code}
 const result=await saveWorkplace(input.id,
  signal=>s.from('workplaces').select('event_id').eq('id',input.id).retry(false).abortSignal(signal).single(),
  (id,eventId,signal)=>s.from('workplaces').update(input.values).eq('id',id).eq('event_id',eventId)
   .select('id').retry(false).abortSignal(signal).maybeSingle())
 if('saved' in result){await revalidatePath('/workplaces');await revalidatePath('/shifts')}
 return result
}
export async function setEventAvailability(fd:FormData){
 const {s}=await approvedClient()
 const eventId=uuid.parse(rosterControl(fd,'event_id'))
 const response=z.enum(['can','cannot']).parse(rosterControl(fd,'response'))
 const setup=z.enum(['yes','no']).parse(rosterControl(fd,'setup_available'))==='yes'
 const breakdown=z.enum(['yes','no']).parse(rosterControl(fd,'breakdown_available'))==='yes'
 const reason=(rosterControl(fd,'reason')??'').trim()||undefined
 if(reason&&rosterReasonLength(reason)>1000)throw new Error('Gebruik maximaal 1.000 tekens voor de reden.')
 const saved=await confirmEventAvailability(signal=>requestQueryOnce(s.rpc('upt_set_event_availability_with_reason',{
  p_event:eventId,
  p_response:response,
  p_setup:setup,
  p_breakdown:breakdown,
  p_reason:reason,
 }),signal))
 if(saved.state==='unconfirmed')return availabilityUnconfirmed
 if(saved.state==='rejected'){
  if(saved.message?.includes('Geef een reden')||saved.message?.includes('Afmeldreden'))
   throw Error('Geef een reden waarom je niet meer kunt deelnemen.')
  check({code:saved.code})
 }
 await revalidatePath('/events')
 return {saved:true} as const
}
export async function addEventMember(fd:FormData){
 const {s}=await adminClient()
 const eventId=uuid.parse(checklistFormText(fd,'event_id'))
 const userId=uuid.parse(checklistFormText(fd,'user_id'))
 const [{data:p,error:profileError},{data:availability,error:availabilityError}]=await crewPreflight(signal=>Promise.all([
  requestQueryOnce(s.rpc('upt_admin_profiles').select('approved,role').eq('id',userId).single(),signal),
  requestQueryOnce(s.from('event_availability').select('response').eq('event_id',eventId).eq('user_id',userId).maybeSingle(),signal),
 ]))
 if(profileError||availabilityError)throw new Error('De aanvraag kon niet worden verwerkt. Probeer opnieuw.')
 if(p?.approved!==true)throw new Error('Account niet goedgekeurd.')
 if(availability?.response!=='can')throw new Error('Selecteer iemand die heeft aangeduid dat die kan.')
 const row={event_id:eventId,user_id:userId,event_role:eventMemberRole(p.role)}
 await confirmEventMemberWrite([row],signal=>requestQueryOnce(s.from('event_members')
  .upsert(row,{onConflict:'event_id,user_id'}).select(eventMemberReceiptFields),signal))
 await revalidatePath('/events');await revalidatePath('/tasks');await revalidatePath('/briefings');await revalidatePath('/shifts');await revalidatePath('/workplaces')
}
export async function addAvailableEventMembers(fd:FormData){
 const {s}=await adminClient()
 const eventId=uuid.parse(checklistFormText(fd,'event_id'))
 const userIds=[...new Set(fd.getAll('user_id').map(value=>uuid.parse(value)))]
 if(!userIds.length)throw new Error('Selecteer minstens één persoon.')
 const [availability,profiles]=await crewPreflight(signal=>Promise.all([
  requestQueryOnce(s.from('event_availability').select('user_id').eq('event_id',eventId).eq('response','can').in('user_id',userIds),signal),
  requestQueryOnce(s.rpc('upt_admin_profiles').select('id,role').eq('approved',true).in('id',userIds),signal),
 ]))
 const plan=planAvailableEventMembers(eventId,userIds,availability,profiles)
 if(plan.status==='unavailable')throw new Error('Opslaan mislukt. Beschikbaarheid kon niet worden gecontroleerd. Probeer opnieuw.')
 if(plan.status!=='ready')throw new Error('Een selectie is niet langer beschikbaar voor dit evenement.')
 await confirmEventMemberWrite(plan.rows,signal=>requestQueryOnce(s.from('event_members')
  .upsert(plan.rows,{onConflict:'event_id,user_id'}).select(eventMemberReceiptFields),signal))
 await revalidatePath('/events');await revalidatePath('/tasks');await revalidatePath('/briefings');await revalidatePath('/shifts');await revalidatePath('/workplaces')
}
export async function assignAvailableCrewShift(fd:FormData){
 const {s}=await adminClient()
 const eventId=uuid.parse(rosterControl(fd,'event_id'))
 const userId=uuid.parse(rosterControl(fd,'user_id'))
 const workplaceId=uuid.parse(rosterControl(fd,'workplace_id'))
 const [start,end]=dates(fd,'start','end',rosterControl)
 const roleName=text.parse(rosterControl(fd,'role_name')||'Personeel')
 const shiftKind=z.enum(['event','setup','breakdown']).parse(rosterControl(fd,'shift_kind')||'event')
 const result=await confirmShiftPlan(()=>s.rpc('upt_assign_available_crew_shift',{
  p_event:eventId,p_workplace:workplaceId,p_user:userId,p_role_name:roleName,
  p_start:start,p_end:end,p_overlap_allowed:rosterControl(fd,'overlap_allowed')==='on',p_shift_kind:shiftKind,
 }),'created')
 if(!result.confirmed)return {code:workplaceCapacityError(result.error)?'workplace_capacity_exceeded':'action_failed'}
 await revalidatePath('/events');await revalidatePath('/shifts');await revalidatePath('/workplaces');await revalidatePath('/operations');await revalidatePath('/tasks');await revalidatePath('/briefings')
 return {saved:true}
}
async function setResponsibleAssignment(fd:FormData,assign:boolean){
 const {s}=await adminClient()
 const workplace=uuid.parse(rosterControl(fd,'workplace_id'))
 const user=uuid.parse(rosterControl(fd,'user_id'))
 try{
  await confirmResponsibleAssignment(signal=>s.rpc('upt_admin_set_responsible_assignment',{
   p_workplace:workplace,p_user:user,p_assign:assign,
  }).retry(false).abortSignal(signal))
 }catch(error){
  if(error instanceof ResponsibleAssignmentFailure)return {code:'responsible_assignment_'+error.kind}
  throw error
 }
 await revalidatePath('/workplaces')
 await revalidatePath('/events')
 await revalidatePath('/operations')
 await revalidatePath('/tasks')
 await revalidatePath('/briefings')
 await revalidatePath('/personnel')
 if(!assign)await revalidatePath('/')
 return {saved:true} as const
}
export async function assignResponsible(fd:FormData){
 return await setResponsibleAssignment(fd,true)
}
export async function demoteResponsibleToStaff(fd:FormData){
 return await setResponsibleAssignment(fd,false)
}
export async function createShift(fd:FormData){
 const {s}=await adminClient()
 const [start,end]=dates(fd,'start','end',rosterControl)
 const args={
  p_workplace:uuid.parse(rosterControl(fd,'workplace_id')),
  p_user:uuid.parse(rosterControl(fd,'user_id')),
  p_role_name:text.parse(rosterControl(fd,'role_name')||'Personeel'),
  p_start:start,
  p_end:end,
  p_overlap_allowed:rosterControl(fd,'overlap_allowed')==='on',
  p_shift_kind:z.enum(['event','setup','breakdown']).parse(rosterControl(fd,'shift_kind')||'event'),
 }
 const result=await confirmShiftPlan(()=>s.rpc('upt_create_shift',args),'created')
 if(!result.confirmed)return {code:workplaceCapacityError(result.error)?'workplace_capacity_exceeded':'action_failed'}
 await revalidatePath('/shifts');await revalidatePath('/workplaces');await revalidatePath('/operations')
 return {saved:true} as const
}
export async function updateShift(fd:FormData){
 const {s}=await adminClient()
 const [start,end]=dates(fd,'start','end',rosterControl)
 const args={
  p_shift:uuid.parse(rosterControl(fd,'shift_id')),
  p_role_name:text.parse(rosterControl(fd,'role_name')||'Personeel'),
  p_start:start,
  p_end:end,
  p_overlap_allowed:rosterControl(fd,'overlap_allowed')==='on',
  p_shift_kind:z.enum(['event','setup','breakdown']).parse(rosterControl(fd,'shift_kind')||'event'),
 }
 const result=await confirmShiftPlan(()=>s.rpc('upt_update_shift',args),'void')
 if(!result.confirmed)return {code:workplaceCapacityError(result.error)?'workplace_capacity_exceeded':'action_failed'}
 await revalidatePath('/shifts');await revalidatePath('/workplaces');await revalidatePath('/operations')
 return {saved:true} as const
}
export async function confirmShift(fd:FormData){
 const {s}=await approvedClient()
 const shift=uuid.parse(fd.get('shift_id'))
 const result=await confirmShiftPlan(()=>s.rpc('upt_confirm_shift',{p_shift:shift}),'void')
 if(!result.confirmed)shiftMutationCheck(result.error)
 await revalidatePath('/shifts');await revalidatePath('/workplaces');await revalidatePath('/operations')
}
export async function declineShift(fd:FormData){
 const {s,user}=await approvedClient()
 const shiftId=uuid.parse(rosterControl(fd,'shift_id'))
 const reason=(rosterControl(fd,'reason')??'').trim()
 const reasonLength=rosterReasonLength(reason)
 if(declineRequiresReason({shiftId,userId:user.id,response:'declined',reason,updatedAt:Date.now()}))
  throw new Error('Geef een reden waarom je deze dienst niet kunt uitvoeren.')
 if(reasonLength>500)throw new Error('Gebruik maximaal 500 tekens voor de reden.')
 const result=await confirmShiftPlan(()=>s.rpc('upt_respond_shift',{
  p_shift:shiftId,
  p_response:'declined',
  p_reason:reason,
 }),'void')
 if(!result.confirmed)check(result.error)
 await revalidatePath('/shifts');await revalidatePath('/workplaces');await revalidatePath('/operations');await revalidatePath('/notifications')
}
export async function reassignShift(fd:FormData){
 const {s}=await adminClient()
 const reason=z.string().trim().min(3).max(500).parse(fd.get('reason'))
 const args={p_shift:uuid.parse(fd.get('shift_id')),p_user:uuid.parse(fd.get('user_id')),p_reason:reason}
 const result=await confirmShiftPlan(()=>s.rpc('upt_reassign_shift',args),'void')
 if(!result.confirmed)shiftMutationCheck(result.error)
 await revalidatePath('/shifts');await revalidatePath('/workplaces');await revalidatePath('/operations');await revalidatePath('/notifications')
}
export async function requestShiftReplacement(fd:FormData){
 const {s}=await approvedClient()
 const args={
  p_type:'replacement',
  p_shift:uuid.parse(rosterControl(fd,'shift_id')),
  p_replacement:uuid.parse(rosterControl(fd,'replacement_user_id')),
  p_reason:z.string().trim().min(3).max(500).parse(rosterControl(fd,'reason')),
 }
 const result=await confirmShiftRequest(signal=>s.rpc('upt_request_shift_change',args).retry(false).abortSignal(signal))
 if(result==='rejected')check({code:'SHIFT_REQUEST_REJECTED'})
 await revalidatePath('/shifts');await revalidatePath('/notifications')
}
export async function requestShiftSwap(fd:FormData){
 const {s}=await approvedClient()
 const args={
  p_type:'swap',
  p_shift:uuid.parse(rosterControl(fd,'shift_id')),
  p_replacement:uuid.parse(rosterControl(fd,'replacement_user_id')),
  p_target_shift:uuid.parse(rosterControl(fd,'target_shift_id')),
  p_reason:z.string().trim().min(3).max(500).parse(rosterControl(fd,'reason')),
 }
 const result=await confirmShiftRequest(signal=>s.rpc('upt_request_shift_change',args).retry(false).abortSignal(signal))
 if(result==='rejected')check({code:'SHIFT_REQUEST_REJECTED'})
 await revalidatePath('/shifts');await revalidatePath('/notifications')
}
export async function claimOpenShift(fd:FormData){
 const {s}=await approvedClient()
 const args={
  p_type:'claim-open-shift',
  p_shift:uuid.parse(rosterControl(fd,'shift_id')),
  p_reason:z.string().trim().min(3).max(500).parse(rosterControl(fd,'reason')),
 }
 const result=await confirmShiftRequest(signal=>s.rpc('upt_request_shift_change',args).retry(false).abortSignal(signal))
 if(result==='rejected')check({code:'SHIFT_REQUEST_REJECTED'})
 await revalidatePath('/shifts');await revalidatePath('/notifications')
}
const decisionFields='id,status,replacement_response,replacement_user_id,requester_id,decision_reason' as const
const observeShiftDecision=(s:Awaited<ReturnType<typeof createClient>>,id:string,signal:AbortSignal)=>
 s.rpc('upt_shift_change_requests').select(decisionFields).eq('id',id).retry(false).abortSignal(signal)

export async function respondShiftChange(fd:FormData){
 const {s,user}=await approvedClient()
 const id=uuid.parse(rosterControl(fd,'request_id'))
 const response=z.enum(['accepted','declined']).parse(rosterControl(fd,'response'))
 const result=await confirmShiftDecision(id,{kind:'respond',actorId:user.id,response},
  signal=>s.rpc('upt_respond_shift_change',{p_request:id,p_response:response}).retry(false).abortSignal(signal),
  signal=>observeShiftDecision(s,id,signal))
 if(!result.confirmed)check(result.error)
 await revalidatePath('/shifts');await revalidatePath('/notifications')
}
export async function cancelShiftChange(fd:FormData){
 const {s,user}=await approvedClient()
 const id=uuid.parse(rosterControl(fd,'request_id'))
 const result=await confirmShiftDecision(id,{kind:'cancel',actorId:user.id},
  signal=>s.rpc('upt_cancel_shift_change',{p_request:id}).retry(false).abortSignal(signal),
  signal=>observeShiftDecision(s,id,signal))
 if(!result.confirmed)check(result.error)
 await revalidatePath('/shifts');await revalidatePath('/notifications')
}
export async function decideShiftChange(fd:FormData){
 const {s}=await adminClient()
 const id=uuid.parse(rosterControl(fd,'request_id'))
 const decision=z.enum(['approved','rejected']).parse(rosterControl(fd,'decision'))
 const reason=String(rosterControl(fd,'reason')||'').trim().slice(0,500)
 if(decision==='rejected'&&reason.length<3)throw new Error('Geef een reden voor de afwijzing.')
 const result=await confirmShiftDecision(id,{kind:'decide',status:decision,reason},
  signal=>s.rpc('upt_decide_shift_change',{p_request:id,p_decision:decision,...(reason?{p_reason:reason}:{})}).retry(false).abortSignal(signal),
  signal=>observeShiftDecision(s,id,signal))
 if(!result.confirmed)shiftMutationCheck(result.error)
 await revalidatePath('/shifts');await revalidatePath('/workplaces');await revalidatePath('/operations');await revalidatePath('/notifications')
}

export async function cancelShift(fd:FormData){
 const {s}=await adminClient()
 const reason=String(fd.get('reason')||'').trim().slice(0,500)
 const args={p_shift:uuid.parse(fd.get('shift_id')),...(reason?{p_reason:reason}:{})}
 const result=await confirmShiftPlan(()=>s.rpc('upt_cancel_shift',args),'void')
 if(!result.confirmed)check(result.error)
 await revalidatePath('/shifts');await revalidatePath('/workplaces');await revalidatePath('/operations')
}
export async function approvePersonnelAccount(fd:FormData){
 const origin=fd.get('personnel_origin')
 if(isAdministrationPersonnelAction(origin)&&!(await getCurrentUser())?.isAdmin)throw new Error('Geen toegang.')
 const {s,user}=await adminClient()
 const id=uuid.parse(fd.get('user_id'))
 const role=z.enum(['responsible_lead','staff']).parse(fd.get('role')||'staff')
 if(id===user.id)throw new Error('Je eigen beheeraccount is al goedgekeurd.')
 const issue=await confirmPersonnelApproval(
  signal=>s.rpc('upt_admin_set_account',{p_user:id,p_approved:true,p_role:role}).retry(false).abortSignal(signal),
  signal=>s.rpc('upt_require_first_profile',{p_user:id}).retry(false).abortSignal(signal),
 )
 if(issue)redirect(personnelActionReturn(origin,issue))
 const next=await nextPendingPersonnelWithinDeadline(signal=>s.rpc('upt_admin_pending_profiles')
  .select('id').neq('id',id).order('updated_at').limit(1).retry(false).abortSignal(signal).maybeSingle(),id)
 await revalidatePath('/personnel')
 await revalidatePath(ADMINISTRATION_PERSONNEL_PATH)
 await revalidatePath('/crew')
 await revalidatePath('/notifications')
 redirect(personnelActionReturn(origin,'approved',next))
}

export async function setAccountStatus(fd:FormData){
 let feedback='role_saved'
 try{
  const {s,user}=await adminClient()
  const id=uuid.parse(fd.get('user_id'))
  const status=z.enum(['pending','approved']).parse(fd.get('status'))
  const approved=status==='approved'
  const role=z.enum(['admin','responsible_lead','staff']).parse(fd.get('role')||'staff')
  if(id===user.id && (!approved||role!=='admin'))throw new Error('Je kunt je eigen beheerderstoegang hier niet intrekken.')
  const confirmed=await confirmCrewAction('upt_admin_set_account',signal=>
   s.rpc('upt_admin_set_account',{p_user:id,p_approved:approved,p_role:role}).retry(false).abortSignal(signal))
  if(!confirmed)feedback='role_error'
 }catch{
  feedback='role_error'
 }
 await revalidatePath('/personnel')
 await revalidatePath('/notifications')
 redirect(`/personnel?feedback=${feedback}`)
}
export async function acknowledgeBriefing(fd:FormData){
 const s=await createClient(),id=uuid.parse(fd.get('id'))
 const saved=await confirmCrewAction('upt_acknowledge_briefing',signal=>s.rpc('upt_acknowledge_briefing',{p_briefing:id}).retry(false).abortSignal(signal))
 check(saved?null:{code:'CREW_CONFIRMATION_REJECTED'});await revalidatePath('/briefings')
}
export async function acknowledgeInstruction(fd:FormData){
 const s=await createClient(),id=uuid.parse(fd.get('id'))
 const saved=await confirmCrewAction('upt_acknowledge_personal_instruction',signal=>s.rpc('upt_acknowledge_personal_instruction',{p_instruction:id}).retry(false).abortSignal(signal))
 check(saved?null:{code:'CREW_CONFIRMATION_REJECTED'});await revalidatePath('/briefings')
}
export async function createBriefing(fd:FormData){
 const {s,user,profile}=await approvedClient()
 requireManager(profile.role)
 const selectedEventField=checklistFormText(fd,'event_id')
 const rawWorkplace=String(checklistFormText(fd,'workplace_id')||'').trim()
 const title=text.parse(checklistFormText(fd,'title'))
 const body=z.string().trim().min(1).max(CREW_BRIEFING_BODY_LIMIT).parse(checklistFormText(fd,'body'))
 const files=await workPhotoFiles(fd,selectedBriefingDocument(fd))
 const workplaceId=rawWorkplace?uuid.parse(rawWorkplace):null
 let eventId:string
 if(workplaceId){
  const {data:w,error:wError}=await crewPreflight(signal=>requestQueryOnce(s.from('workplaces').select('event_id').eq('id',workplaceId).single(),signal))
  if(wError!==null)check(wError||{code:'BRIEFING_SCOPE_UNCONFIRMED'})
  if(!w)throw new Error('Werkplek niet gevonden.')
  eventId=uuid.parse(w.event_id)
  const selectedEvent=String(selectedEventField??'').trim()
  if(selectedEvent&&uuid.parse(selectedEvent)!==eventId)throw new Error('De gekozen werkplek hoort niet meer bij dit evenement.')
 }else{
  eventId=uuid.parse(selectedEventField)
 }
 await requireEventManager(s,user.id,profile.role,eventId)
 await requireFeature(s,profile.role,'briefings',eventId,workplaceId)
 const id=crypto.randomUUID()
 await confirmWorkInstructionCreation(id,signal=>s.from('briefings').insert({
  id,
  event_id:eventId,
  workplace_id:workplaceId,
  title,
  body,
  created_by:user.id,
 }).select('id').retry(false).abortSignal(signal).single())
 try{await uploadWorkPhotos(s,user.id,{type:'briefing',id},files)}
 catch(error){if(!(error instanceof WorkAttachmentUnconfirmed))await s.from('briefings').delete().eq('id',id);throw error}
 await revalidatePath('/briefings')
}
export async function createPersonalInstruction(fd:FormData){
 const {s,user,profile}=await approvedClient()
 requireManager(profile.role)
 const selectedEventField=checklistFormText(fd,'event_id')
 const rawWorkplace=String(checklistFormText(fd,'workplace_id')||'').trim()
 const title=text.parse(checklistFormText(fd,'title'))
 const body=z.string().trim().min(1).max(CREW_BRIEFING_BODY_LIMIT).parse(checklistFormText(fd,'body'))
 const targetUser=uuid.parse(checklistFormText(fd,'user_id'))
 const files=await workPhotoFiles(fd,selectedBriefingDocument(fd))
 const workplaceId=rawWorkplace?uuid.parse(rawWorkplace):null
 let eventId:string
 if(workplaceId){
  const {data:w,error:wError}=await crewPreflight(signal=>requestQueryOnce(s.from('workplaces').select('event_id').eq('id',workplaceId).single(),signal))
  if(wError!==null)check(wError||{code:'BRIEFING_SCOPE_UNCONFIRMED'})
  if(!w)throw new Error('Werkplek niet gevonden.')
  eventId=uuid.parse(w.event_id)
  const selectedEvent=String(selectedEventField??'').trim()
  if(selectedEvent&&uuid.parse(selectedEvent)!==eventId)throw new Error('De gekozen werkplek hoort niet meer bij dit evenement.')
 }else{
  eventId=uuid.parse(selectedEventField)
 }
 await requireEventManager(s,user.id,profile.role,eventId)
 await requireFeature(s,profile.role,'briefings',eventId,workplaceId)
 const {data:member,error:memberError}=await crewPreflight(signal=>requestQueryOnce(s.from('event_members')
  .select('user_id')
  .eq('event_id',eventId)
  .eq('user_id',targetUser)
  .maybeSingle(),signal))
 if(memberError!==null)check(memberError||{code:'BRIEFING_SCOPE_UNCONFIRMED'})
 if(member?.user_id!==targetUser)throw new Error('Selecteer personeel dat aan dit evenement is toegewezen.')
 const id=crypto.randomUUID()
 await confirmWorkInstructionCreation(id,signal=>s.from('personal_instructions').insert({
  id,
  event_id:eventId,
  workplace_id:workplaceId,
  user_id:targetUser,
  title,
  body,
  created_by:user.id,
 }).select('id').retry(false).abortSignal(signal).single())
 try{await uploadWorkPhotos(s,user.id,{type:'instruction',id},files)}
 catch(error){if(!(error instanceof WorkAttachmentUnconfirmed))await s.from('personal_instructions').delete().eq('id',id);throw error}
 await revalidatePath('/briefings')
}
export async function updateBriefing(fd:FormData){
 const {s,user,profile}=await approvedClient()
 requireManager(profile.role)
 const id=uuid.parse(checklistFormText(fd,'id'))
 const files=await workPhotoFiles(fd,selectedBriefingDocument(fd))
 const changes={
  title:text.parse(checklistFormText(fd,'title')),
  body:z.string().trim().min(1).max(CREW_BRIEFING_BODY_LIMIT).parse(checklistFormText(fd,'body')),
 }
 const {data:current,error:currentError}=await crewPreflight(signal=>requestQueryOnce(s.from('briefings').select('event_id,workplace_id').eq('id',id).single(),signal))
 if(currentError!==null)check(currentError||{code:'BRIEFING_SCOPE_UNCONFIRMED'})
 if(!current)throw new Error('Instructie niet gevonden.')
 const event=uuid.parse(current.event_id)
 const workplace=current.workplace_id===null?null:uuid.parse(current.workplace_id)
 await requireEventManager(s,user.id,profile.role,event)
 await requireFeature(s,profile.role,'briefings',event,workplace)
 const paths=await uploadWorkPhotos(s,user.id,{type:'briefing',id},files)
 await editWorkWithAttachments(paths,{id,...changes},signal=>s.from('briefings').update(changes).eq('id',id).select('id,title,body').retry(false).abortSignal(signal).maybeSingle(),
  ()=>rollbackWorkPhotos(s,paths))
 await revalidatePath('/briefings')
}
export async function updatePersonalInstruction(fd:FormData){
 const {s,user,profile}=await approvedClient()
 requireManager(profile.role)
 const id=uuid.parse(checklistFormText(fd,'id'))
 const files=await workPhotoFiles(fd,selectedBriefingDocument(fd))
 const changes={
  title:text.parse(checklistFormText(fd,'title')),
  body:z.string().trim().min(1).max(CREW_BRIEFING_BODY_LIMIT).parse(checklistFormText(fd,'body')),
 }
 const {data:current,error:currentError}=await crewPreflight(signal=>requestQueryOnce(s.from('personal_instructions').select('event_id,workplace_id').eq('id',id).single(),signal))
 if(currentError!==null)check(currentError||{code:'BRIEFING_SCOPE_UNCONFIRMED'})
 if(!current)throw new Error('Persoonlijke instructie niet gevonden.')
 const event=uuid.parse(current.event_id)
 const workplace=current.workplace_id===null?null:uuid.parse(current.workplace_id)
 await requireEventManager(s,user.id,profile.role,event)
 await requireFeature(s,profile.role,'briefings',event,workplace)
 const paths=await uploadWorkPhotos(s,user.id,{type:'instruction',id},files)
 await editWorkWithAttachments(paths,{id,...changes},signal=>s.from('personal_instructions').update(changes).eq('id',id).select('id,title,body').retry(false).abortSignal(signal).maybeSingle(),
  ()=>rollbackWorkPhotos(s,paths))
 await revalidatePath('/briefings')
}
export async function createInventoryItem(fd:FormData){
 const {s,profile}=await approvedClient()
 requireManager(profile.role)
 const fields={
  p_workplace:uuid.parse(inventoryFormValue(fd,'workplace_id')),
  p_name:text.parse(inventoryFormValue(fd,'name')),
  p_category:inventoryFormText(fd,'category',120),
  p_quantity:inventoryFormQuantity(fd),
  p_item_kind:z.enum(['asset','consumable']).parse(inventoryFormValue(fd,'item_kind')||'consumable'),
 }
 const receipt=await confirmInventoryWrite(signal=>s.rpc('upt_create_inventory_item',fields).retry(false).abortSignal(signal))
 if(!receipt)check({code:'CREW_INVENTORY_WRITE_REJECTED'})
 await revalidatePath('/workplaces');await revalidatePath('/tasks');await revalidatePath('/operations');await revalidatePath('/inventory')
}
export async function updateInventoryAssetDetails(fd:FormData){
 const {s,profile}=await approvedClient()
 requireManager(profile.role)
 const fields={
  p_item:uuid.parse(inventoryFormValue(fd,'item_id')),
  p_kind:z.enum(['asset','consumable']).parse(inventoryFormValue(fd,'item_kind')),
  p_asset_code:inventoryFormText(fd,'asset_code',120),
  p_barcode:inventoryFormText(fd,'barcode',120),
  p_serial_number:inventoryFormText(fd,'serial_number',200),
 }
 const receipt=await confirmVoidInventoryWrite(signal=>s.rpc('upt_set_inventory_asset_details',fields).retry(false).abortSignal(signal))
 if(!receipt)check({code:'CREW_INVENTORY_WRITE_REJECTED'})
 await revalidatePath('/inventory');await revalidatePath('/workplaces')
 return {saved:true} as const
}
export async function reportWorkplaceInventoryCondition(fd:FormData){
 const {s,profile}=await approvedClient()
 if(!['admin','responsible_lead'].includes(profile.role))throw new Error('Alleen admin of verantwoordelijke kan materiaal controleren.')
 const fields={
  p_item:uuid.parse(inventoryFormValue(fd,'item_id')),
  p_phase:z.enum(['opening','closing']).parse(inventoryFormValue(fd,'phase')),
  p_condition:z.enum(['damaged','missing']).parse(inventoryFormValue(fd,'condition')),
  p_quantity:inventoryFormQuantity(fd),
  p_notes:inventoryFormText(fd,'notes',1000),
 }
 const receipt=await confirmVoidInventoryWrite(signal=>s.rpc('upt_report_workplace_inventory_condition',fields).retry(false).abortSignal(signal))
 if(!receipt)check({code:'CREW_INVENTORY_WRITE_REJECTED'})
 await revalidatePath('/inventory');await revalidatePath('/workplaces');await revalidatePath('/notifications')
}
export async function restockInventoryItem(fd:FormData){
 const {s,profile}=await approvedClient()
 requireManager(profile.role)
 const fields={
  p_item:uuid.parse(inventoryFormValue(fd,'item_id')),
  p_quantity:inventoryFormQuantity(fd),
  p_notes:inventoryFormText(fd,'notes',1000),
 }
 const receipt=await confirmVoidInventoryWrite(signal=>s.rpc('upt_restock_inventory_item',fields).retry(false).abortSignal(signal))
 if(!receipt)check({code:'CREW_INVENTORY_WRITE_REJECTED'})
 await revalidatePath('/workplaces');await revalidatePath('/tasks');await revalidatePath('/operations');await revalidatePath('/inventory')
}
export async function issueInventoryItem(fd:FormData){
 const {s,profile}=await approvedClient()
 requireManager(profile.role)
 const fields={
  p_item:uuid.parse(inventoryFormValue(fd,'item_id')),
  p_user:uuid.parse(inventoryFormValue(fd,'user_id')),
  p_quantity:inventoryFormQuantity(fd),
  p_notes:inventoryFormText(fd,'notes',1000),
 }
 const receipt=await confirmInventoryWrite(signal=>s.rpc('upt_issue_inventory',fields).retry(false).abortSignal(signal))
 if(!receipt)check({code:'CREW_INVENTORY_WRITE_REJECTED'})
 await revalidatePath('/workplaces');await revalidatePath('/tasks');await revalidatePath('/operations');await revalidatePath('/notifications')
}
export async function settleInventoryIssue(fd:FormData){
 const {s}=await approvedClient()
 const fields={
  p_issue:uuid.parse(inventoryFormValue(fd,'issue_id')),
  p_condition:z.enum(['returned','damaged','missing']).parse(inventoryFormValue(fd,'condition')),
  p_quantity:inventoryFormQuantity(fd),
  p_notes:inventoryFormText(fd,'notes',1000),
 }
 const receipt=await confirmVoidInventoryWrite(signal=>s.rpc('upt_settle_inventory_issue',fields).retry(false).abortSignal(signal))
 if(!receipt)check({code:'CREW_INVENTORY_WRITE_REJECTED'})
 await revalidatePath('/workplaces');await revalidatePath('/tasks');await revalidatePath('/operations');await revalidatePath('/notifications')
}
export async function requestInventorySettlement(fd:FormData){
 const {s}=await approvedClient()
 const fields={
  p_issue:uuid.parse(inventoryFormValue(fd,'issue_id')),
  p_condition:z.enum(['returned','damaged','missing']).parse(inventoryFormValue(fd,'condition')),
  p_quantity:inventoryFormQuantity(fd),
  p_notes:inventoryFormText(fd,'notes',1000),
 }
 const receipt=await confirmInventoryWrite(signal=>s.rpc('upt_request_inventory_settlement',fields).retry(false).abortSignal(signal))
 if(!receipt)check({code:'CREW_INVENTORY_WRITE_REJECTED'})
 await revalidatePath('/workplaces');await revalidatePath('/tasks');await revalidatePath('/operations');await revalidatePath('/notifications')
}
export async function cancelInventorySettlement(fd:FormData){
 const {s}=await approvedClient()
 const requestId=uuid.parse(inventoryFormValue(fd,'request_id'))
 const cancelled=await confirmVoidInventoryWrite(signal=>s.rpc('upt_cancel_inventory_settlement',{
  p_request:requestId,
 }).retry(false).abortSignal(signal))
 if(!cancelled)check({code:'CREW_INVENTORY_WRITE_REJECTED'})
 await revalidatePath('/workplaces');await revalidatePath('/tasks');await revalidatePath('/operations')
}
export async function decideInventorySettlement(fd:FormData){
 const {s,profile}=await approvedClient()
 requireManager(profile.role)
 const decision=z.enum(['approved','rejected']).parse(inventoryFormValue(fd,'decision'))
 const note=inventoryFormText(fd,'note',1000)??''
 if(decision==='rejected'&&note.length<3)throw new Error('Geef een reden voor de afwijzing.',{cause:'inventory_decision_note'})
 const fields={
  p_request:uuid.parse(inventoryFormValue(fd,'request_id')),
  p_decision:decision,
  ...(note?{p_note:note}:{}),
 }
 const receipt=await confirmVoidInventoryWrite(signal=>s.rpc('upt_decide_inventory_settlement',fields).retry(false).abortSignal(signal))
 if(!receipt)throw new Error('Opslaan mislukt. Controleer je invoer en probeer opnieuw.',{cause:'inventory_decision_rejected'})
 await revalidatePath('/workplaces');await revalidatePath('/tasks');await revalidatePath('/operations');await revalidatePath('/notifications');await revalidatePath('/inventory')
 return {saved:true} as const
}
export async function restoreInventoryQuantity(fd:FormData){
 const {s,profile}=await approvedClient()
 requireManager(profile.role)
 const fields={
  p_item:uuid.parse(inventoryFormValue(fd,'item_id')),
  p_condition:z.enum(['damaged','missing']).parse(inventoryFormValue(fd,'condition')),
  p_quantity:inventoryFormQuantity(fd),
  p_notes:inventoryFormText(fd,'notes',1000),
 }
 const receipt=await confirmVoidInventoryWrite(signal=>s.rpc('upt_restore_inventory_quantity',fields).retry(false).abortSignal(signal))
 if(!receipt)check({code:'CREW_INVENTORY_WRITE_REJECTED'})
 await revalidatePath('/workplaces');await revalidatePath('/tasks');await revalidatePath('/operations');await revalidatePath('/inventory')
}



export async function applyOperationalChecklistTemplate(fd:FormData){
 const {s,profile}=await approvedClient()
 if(!['admin','responsible_lead'].includes(profile.role))throw new Error('Geen toegang.')
 const fields={
  p_template:uuid.parse(checklistFormText(fd,'template_id')),
  p_event:uuid.parse(checklistFormText(fd,'event_id')),
  p_workplace:uuid.parse(checklistFormText(fd,'workplace_id')),
 }
 const saved=await requireChecklistCreation(signal=>s.rpc('upt_apply_operational_checklist_template',fields).retry(false).abortSignal(signal))
 check(saved?null:{code:'CHECKLIST_CREATION_REJECTED'})
 await revalidatePath('/briefings');await revalidatePath('/tasks')
}
export async function createOperationalChecklist(fd:FormData){
 const {s,profile}=await approvedClient()
 requireManager(profile.role)
 const workplaceId=uuid.parse(checklistFormText(fd,'workplace_id'))
 const details={
  p_kind:z.enum(['opening','closing','safety','custom']).parse(checklistFormText(fd,'kind')),
  p_title:text.parse(checklistFormText(fd,'title')),
  p_description:(checklistFormText(fd,'description')??'').trim().slice(0,2000),
 }
 const event=await readChecklistWorkplaceEvent(workplaceId,signal=>s.from('workplaces').select('id,event_id')
  .eq('id',workplaceId).retry(false).abortSignal(signal).maybeSingle())
 if(!event)throw new Error('Werkplek niet gevonden.')
 const saved=await requireChecklistCreation(signal=>s.rpc('upt_create_operational_checklist',{
  p_event:event,p_workplace:workplaceId,...details,
 }).retry(false).abortSignal(signal))
 check(saved?null:{code:'CHECKLIST_CREATION_REJECTED'})
 await revalidatePath('/tasks');await revalidatePath('/workplaces');await revalidatePath('/inventory')
}
export async function addOperationalChecklistItem(fd:FormData){
 const {s,profile}=await approvedClient()
 requireManager(profile.role)
 const fields={
  p_checklist:uuid.parse(checklistFormText(fd,'checklist_id')),
  p_label:z.string().trim().min(1).max(300).parse(checklistFormText(fd,'label')),
  p_required:checklistFormCheckbox(fd,'required'),
  p_requires_photo:checklistFormCheckbox(fd,'requires_photo'),
 }
 const saved=await requireChecklistCreation(signal=>s.rpc('upt_add_operational_checklist_item',fields).retry(false).abortSignal(signal))
 check(saved?null:{code:'CHECKLIST_CREATION_REJECTED'})
 await revalidatePath('/tasks');await revalidatePath('/workplaces');await revalidatePath('/inventory')
}
export async function removeOperationalChecklistItem(fd:FormData){
 const {s,profile}=await approvedClient()
 requireManager(profile.role)
 const itemId=uuid.parse(fd.get('item_id'))
 const changed=await mutateChecklistItem(itemId,
  signal=>s.from('checklist_items').select('id,photo_path').eq('id',itemId).retry(false).abortSignal(signal).maybeSingle(),
  ()=>s.rpc('upt_remove_operational_checklist_item',{p_item:itemId}),
  path=>s.storage.from('work-media').remove([path]))
 if(!changed)throw Error('Het checklistpunt kon niet worden gewijzigd.')
 await revalidatePath('/tasks');await revalidatePath('/workplaces');await revalidatePath('/inventory')
}
export async function completeOperationalChecklistItem(fd:FormData){
 const {s,user}=await approvedClient()
 const itemId=uuid.parse(fd.get('item_id'))
 const raw=fd.get('photo')
 const photo=raw instanceof File&&raw.size>0?raw:null
 let uploaded:string|undefined
 if(photo){
  try{
   const checked=await validateUploadSecurity(photo,{allowDocuments:false})
   if(checked.kind!=='image')return {code:'checklist_completion_rejected'} as const
   uploaded=`${user.id}/checklist/${itemId}/${crypto.randomUUID()}.${checked.extension}`
   const path=uploaded
   await uploadChecklistEvidence(()=>s.storage.from('work-media').upload(path,photo,{contentType:photo.type,upsert:false}))
  }catch(error){return {code:error instanceof ChecklistCompletionFailure&&error.kind==='unknown'
   ?'checklist_completion_unknown':'checklist_completion_rejected'} as const}
 }
 try{
  await confirmChecklistCompletion({
   item:itemId,actor:user.id,path:uploaded,
   write:signal=>s.rpc('upt_set_operational_checklist_item',{p_item:itemId,p_complete:true,...(uploaded?{p_photo_path:uploaded}:{})}).retry(false).abortSignal(signal),
   read:signal=>s.from('checklist_items').select('id,completed_by,completed_at,photo_path')
    .eq('id',itemId).retry(false).abortSignal(signal).maybeSingle(),
   remove:path=>s.storage.from('work-media').remove([path]),
  })
 }catch(error){
  if(error instanceof ChecklistCompletionFailure)return {code:'checklist_completion_'+error.kind}
  throw error
 }
 await revalidatePath('/tasks');await revalidatePath('/workplaces');await revalidatePath('/inventory')
 return {saved:true} as const
}
export async function reopenOperationalChecklistItem(fd:FormData){
 const {s}=await approvedClient()
 const itemId=uuid.parse(fd.get('item_id'))
 const changed=await mutateChecklistItem(itemId,
  signal=>s.from('checklist_items').select('id,photo_path').eq('id',itemId).retry(false).abortSignal(signal).maybeSingle(),
  ()=>s.rpc('upt_set_operational_checklist_item',{p_item:itemId,p_complete:false}),
  path=>s.storage.from('work-media').remove([path]))
 if(!changed)throw Error('Het checklistpunt kon niet worden gewijzigd.')
 await revalidatePath('/tasks');await revalidatePath('/workplaces');await revalidatePath('/inventory')
}
export async function closeOperationalChecklist(fd:FormData){
 const {s,profile}=await approvedClient()
 requireManager(profile.role)
 const saved=await confirmChecklistLifecycle(signal=>s.rpc('upt_close_operational_checklist',{
  p_checklist:uuid.parse(fd.get('checklist_id')),
 }).retry(false).abortSignal(signal))
 check(saved?null:{code:'CHECKLIST_LIFECYCLE_REJECTED'})
 await revalidatePath('/tasks');await revalidatePath('/workplaces');await revalidatePath('/inventory')
}
export async function reopenOperationalChecklist(fd:FormData){
 const {s,profile}=await approvedClient()
 requireManager(profile.role)
 const saved=await confirmChecklistLifecycle(signal=>s.rpc('upt_reopen_operational_checklist',{
  p_checklist:uuid.parse(fd.get('checklist_id')),
 }).retry(false).abortSignal(signal))
 check(saved?null:{code:'CHECKLIST_LIFECYCLE_REJECTED'})
 await revalidatePath('/tasks');await revalidatePath('/workplaces');await revalidatePath('/inventory')
}

function confirmedRecipientIds(reply:{data:{user_id:string}[]|null;error:{code?:string}|null}){
 check(reply.error)
 if(reply.error!==null||!Array.isArray(reply.data)||reply.data.some(row=>typeof row?.user_id!=='string'||!row.user_id))
  throw new Error('De aanvraag kon niet worden verwerkt. Probeer opnieuw.')
 return new Set(reply.data.map(row=>row.user_id))
}
export async function createTask(fd:FormData){
 const {s,user,profile}=await approvedClient()
 requireManager(profile.role)
 const selectedEventField=checklistFormText(fd,'event_id')
 const title=text.parse(checklistFormText(fd,'title'))
 const description=(checklistFormText(fd,'description')||'').slice(0,4000)
 const files=await workPhotoFiles(fd)
 const rawWorkplace=String(checklistFormText(fd,'workplace_id')||'').trim()
 let eventId:string
 let workplaceId:string|null=null
 if(rawWorkplace){
  const selectedWorkplace=uuid.parse(rawWorkplace)
  workplaceId=selectedWorkplace
  const {data:w,error:wError}=await crewPreflight(signal=>requestQueryOnce(s.from('workplaces').select('id,event_id,is_active').eq('id',selectedWorkplace).single(),signal))
  check(wError);if(w?.id!==selectedWorkplace||w.is_active!==true)throw new Error('Werkplek niet gevonden.')
  eventId=uuid.parse(w.event_id)
  const selectedEvent=String(selectedEventField??'').trim()
  if(selectedEvent&&uuid.parse(selectedEvent)!==eventId)throw new Error('De gekozen werkplek hoort niet meer bij dit evenement.')
 }else{
  eventId=uuid.parse(selectedEventField)
 }
 if(profile.role==='responsible_lead'){
  if(!workplaceId)throw new Error('Kies je toegewezen werkplek.')
  const {data:assignment,error:assignmentError}=await crewPreflight(signal=>requestQueryOnce(s.from('responsible_assignments')
   .select('workplace_id')
   .eq('event_id',eventId)
   .eq('workplace_id',workplaceId)
   .eq('user_id',user.id)
   .maybeSingle(),signal))
  check(assignmentError)
  if(assignment?.workplace_id!==workplaceId)throw new Error('Je kunt alleen taken beheren binnen je eigen toegewezen werkplek.')
 }else{
  await requireEventManager(s,user.id,profile.role,eventId)
 }
 await requireFeature(s,profile.role,'tasks',eventId,workplaceId)
 const userIds=[...new Set(fd.getAll('user_id').map(value=>uuid.parse(value)))]
 if(!userIds.length)throw new Error('Selecteer minstens één medewerker.')
 const audience=await crewPreflight(signal=>Promise.all([
  requestQueryOnce(s.from('event_members').select('user_id').eq('event_id',eventId).in('user_id',userIds),signal),
  requestQueryOnce(s.from('event_availability').select('user_id').eq('event_id',eventId).eq('response','can').in('user_id',userIds),signal),
 ]))
 const memberIds=confirmedRecipientIds(audience[0]),availableIds=confirmedRecipientIds(audience[1])
 if(userIds.some(id=>!memberIds.has(id)||!availableIds.has(id)))throw new Error('Selecteer alleen toegevoegde medewerkers die hebben aangeduid dat ze kunnen.')
 if(profile.role==='responsible_lead'&&workplaceId){
  const workplaceShifts=await crewPreflight(signal=>requestQueryOnce(s.from('shifts')
   .select('user_id')
   .eq('event_id',eventId)
   .eq('workplace_id',workplaceId)
   .neq('status','cancelled')
   .in('user_id',userIds),signal))
  const workplaceUserIds=confirmedRecipientIds(workplaceShifts)
  if(userIds.some(id=>!workplaceUserIds.has(id)))throw new Error('Selecteer alleen personeel dat aan jouw werkplek is toegewezen.')
 }
 const [first,...rest]=userIds
 await saveTaskAssignments(rest,{
  create:()=>s.rpc('upt_create_assigned_task',{
   p_event:eventId,p_workplace:workplaceId as unknown as string,p_user:first,p_title:title,p_description:description,
  }),
  assign:(task,recipient)=>s.rpc('upt_assign_task',{p_task:task,p_user:recipient}),
  read:(task,recipient,signal)=>s.from('task_assignments').select('id,task_id,user_id')
   .eq('task_id',task).eq('user_id',recipient).retry(false).abortSignal(signal).maybeSingle(),
  attach:async task=>{await uploadWorkPhotos(s,user.id,{type:'task',id:task},files)},
  remove:(task,signal)=>s.from('tasks').delete().eq('id',task).select('id')
   .retry(false).abortSignal(signal).maybeSingle(),
  retainOnAttachmentError:error=>error instanceof WorkAttachmentUnconfirmed,
 })
 await revalidatePath('/tasks')
 return {saved:true} as const
}
export async function removeTaskAssignment(fd:FormData){
 const {s,user,profile}=await approvedClient()
 requireManager(profile.role)
 const assignmentId=uuid.parse(fd.get('assignment_id'))
 const {data:assignment,error:assignmentError}=await readTaskRemovalScope(signal=>s.from('task_assignments')
  .select('id,tasks(event_id,workplace_id)').eq('id',assignmentId).retry(false).abortSignal(signal).single())
 check(assignmentError)
 const task=assignment?.id===assignmentId?assignment.tasks:null
 const eventId=task?.event_id
 const workplaceId=task?.workplace_id
 if(!eventId)throw new Error('Gebruik het promotiebeheer voor taken zonder evenement.')

 if(profile.role==='responsible_lead'){
  if(!workplaceId)throw new Error('Je kunt alleen taken beheren binnen je eigen toegewezen werkplek.')

  const {data:responsibleAssignment,error:responsibleError}=await readTaskRemovalScope(signal=>s.from('responsible_assignments')
   .select('workplace_id')
   .eq('event_id',eventId)
   .eq('workplace_id',workplaceId)
   .eq('user_id',user.id)
   .retry(false).abortSignal(signal).maybeSingle())

  check(responsibleError)

  if(responsibleAssignment?.workplace_id!==workplaceId){
   throw new Error('Je kunt alleen taken beheren binnen je eigen toegewezen werkplek.')
  }
 }else{
  await requireEventManager(s,user.id,profile.role,eventId)
 }

 if(profile.role==='responsible_lead'){
  const {data:allowed,error}=await readTaskRemovalScope(signal=>s.rpc('upt_feature_allowed',{
   p_feature:'tasks',p_event:eventId,p_workplace:workplaceId??undefined,
  }).retry(false).abortSignal(signal))
  if(error||allowed!==true)throw new Error('Deze functie is voor jouw rol op dit moment niet beschikbaar.')
 }

 const removed=await confirmTaskAssignmentRemoval(signal=>s.rpc('upt_remove_task_assignment',{p_assignment:assignmentId}).retry(false).abortSignal(signal))
 if(!removed)throw Error('Toewijzing kon niet worden verwijderd.')
 await revalidatePath('/tasks')
}

export async function saveShiftHandover(fd:FormData){
 const {s,profile}=await approvedClient()
 if(profile.role!=='responsible_lead')throw new Error('Alleen een verantwoordelijke kan een overdracht voorbereiden.')
 const fields=handoverSaveFields(fd)
 const result=await confirmHandoverWrite('save',signal=>s.rpc('upt_save_shift_handover',fields).retry(false).abortSignal(signal))
 if(result==='unconfirmed')throw new Error(handoverSaveCopy.nl)
 if(result==='rejected')throw new Error('Opslaan mislukt. Controleer je invoer en probeer opnieuw.')
 await revalidatePath('/operations');await revalidatePath('/notifications')
}
export async function acceptShiftHandover(fd:FormData){
 const {s,profile}=await approvedClient()
 if(profile.role!=='responsible_lead')throw new Error('Alleen een verantwoordelijke kan een overdracht accepteren.')
 const fields=handoverAcceptFields(fd)
 const result=await confirmHandoverWrite('accept',signal=>s.rpc('upt_accept_shift_handover',fields).retry(false).abortSignal(signal))
 if(result==='unconfirmed')throw new Error(handoverSaveCopy.nl)
 if(result==='rejected')throw new Error('Opslaan mislukt. Controleer je invoer en probeer opnieuw.')
 await revalidatePath('/operations');await revalidatePath('/notifications')
}

export async function markNotificationRead(fd:FormData){
 const id=uuid.parse(fd.get('notification_id'))
 const s=await withRequestDeadline(7000,createClient).catch(()=>{throw new CrewConfirmationUnconfirmed()})
 const saved=await confirmCrewAction('upt_mark_notification_read',signal=>s.rpc('upt_mark_notification_read',{p_notification:id}).retry(false).abortSignal(signal))
 check(saved?null:{code:'CREW_CONFIRMATION_REJECTED'});await revalidatePath('/notifications')
 await revalidatePath('/portals/administration/modules/notifications')
 await revalidatePath('/portals/promotion/notifications')
}
/** One signed, account-scoped statement for the entire inbox. */
export async function markAllNotificationsRead(fd?:FormData){
 const intent=notificationInboxIntent(fd)
 const s=await withRequestDeadline(7000,createClient).catch(()=>{throw new NotificationInboxWriteUnconfirmed()})
 const {data,error}=await requestNotificationInboxUpdate(()=>s.rpc('upt_manage_own_notification_inbox',intent))
 check(error)
 if(!confirmedNotificationInboxCount(data,intent))throw new NotificationInboxWriteUnconfirmed()
 await revalidatePath('/notifications')
 await revalidatePath('/portals/administration/modules/notifications')
 await revalidatePath('/portals/promotion/notifications')
}
export async function archiveEvent(fd:FormData){
 const {s}=await adminClient()
 const eventId=uuid.parse(checklistFormText(fd,'event_id'))
 const result=await confirmEventLifecycle(()=>s.rpc('upt_archive_event',{p_event:eventId}))
 if(!result.confirmed)throw new Error('Evenement archiveren mislukt.')
 await revalidatePath('/events');await markSaveSuccess('event_archived')
}
export async function duplicateEvent(fd:FormData){
 const {s}=await adminClient()
 let values
 try{values=parseEventDuplicate(fd)}
 catch(error){if(error instanceof EventCreateFormError)return {code:error.code};throw error}
 const created=await confirmEventConfiguration(signal=>s.rpc('upt_duplicate_event',values).retry(false).abortSignal(signal),
  {sourceId:values.p_event})
 if(!created)return {code:'event_create_rejected'} as const
 await revalidatePath('/events');await markSaveSuccess('event_duplicated')
 return {saved:true} as const
}
export async function createEventDocument(fd:FormData){
 const {s,user,profile}=await approvedClient()
 requireManager(profile.role)
 const fileValue=eventDocumentUploadField(fd)
 const validated=await validateUploadSecurity(fileValue)
 const ext=eventDocumentTypes.get(validated.mime)
 if(!ext)throw new Error('Gebruik alleen PDF, DOCX, PPTX, XLSX, TXT, CSV, JPG, PNG of WEBP.')
 const eventId=uuid.parse(checklistFormText(fd,'event_id'))
 const workplaceRaw=String(checklistFormText(fd,'workplace_id')||'').trim()
 const workplaceId=workplaceRaw?uuid.parse(workplaceRaw):undefined
 if(profile.role==='responsible_lead'&&!workplaceId)throw new Error('Verantwoordelijke documenten moeten aan een toegewezen werkplek gekoppeld zijn.')
 const storagePath=`${user.id}/document/${crypto.randomUUID()}.${ext}`
 const args={
  p_event:eventId,
  p_workplace:(workplaceId??null) as unknown as string,
  p_kind:z.enum(['briefing','safety','map','procedure','permit','technical','crew']).parse(checklistFormText(fd,'kind')),
  p_audience:z.enum(['employee','responsible','admin']).parse(checklistFormText(fd,'audience')),
  p_title:text.parse(checklistFormText(fd,'title')),
  p_description:eventDocumentDescriptionPreview(String(checklistFormText(fd,'description')||'').trim()),
  p_storage_path:storagePath,
  p_file_name:safeUploadName(fileValue.name),
  p_mime_type:fileValue.type,
  p_file_size_bytes:fileValue.size,
  p_offline_critical:checklistFormCheckbox(fd,'offline_critical'),
 }
 await uploadEventDocumentOnce(storagePath,()=>s.storage.from('work-media').upload(storagePath,fileValue,{contentType:fileValue.type,upsert:false}))
 await confirmUploadedEventDocument(s as unknown as DocumentDb,user.id,args,signal=>s.rpc('upt_create_event_document',args).retry(false).abortSignal(signal))
 await revalidatePath('/events');await revalidatePath('/inventory');await revalidatePath('/notifications');await revalidatePath('/portals/administration/modules/documents')
}
export async function createInventoryTextEntry(fd:FormData){
 const {s,user}=await adminClient()
 const eventId=uuid.parse(checklistFormText(fd,'event_id'))
 const workplaceId=uuid.parse(checklistFormText(fd,'workplace_id'))
 const title=text.parse(checklistFormText(fd,'title'))
 const content=z.string().trim().min(1).max(12000).parse(checklistFormText(fd,'content'))
 if(!await confirmedDocumentWorkplace(eventId,signal=>s.from('workplaces').select('event_id,is_active').eq('id',workplaceId)
  .retry(false).abortSignal(signal).single()))throw new Error('Werkplek niet gevonden.')
 const storagePath=`${user.id}/document/${crypto.randomUUID()}.txt`
 const body=new Blob([content],{type:'text/plain'})
 const args={
  p_event:eventId,
  p_workplace:workplaceId,
  p_kind:'technical',
  p_audience:'employee',
  p_title:title,
  p_description:eventDocumentDescriptionPreview(content),
  p_storage_path:storagePath,
  p_file_name:workplaceTextDocumentFileName(title,'inventory'),
  p_mime_type:'text/plain',
  p_file_size_bytes:new TextEncoder().encode(content).byteLength,
  p_offline_critical:true,
 }
 await uploadEventDocumentOnce(storagePath,()=>s.storage.from('work-media').upload(storagePath,body,{contentType:'text/plain',upsert:false}))
 await confirmUploadedEventDocument(s as unknown as DocumentDb,user.id,args,signal=>s.rpc('upt_create_event_document',args).retry(false).abortSignal(signal))
 await revalidatePath('/inventory');await revalidatePath('/workplaces')
}

export async function createPriceListTextEntry(fd:FormData){
 const {s,user}=await adminClient()
 const eventId=uuid.parse(checklistFormText(fd,'event_id'))
 const workplaceId=uuid.parse(checklistFormText(fd,'workplace_id'))
 const workplaceName=z.string().trim().min(1).max(200).parse(checklistFormText(fd,'workplace_name'))
 const content=z.string().trim().min(1).max(12000).parse(checklistFormText(fd,'price_list_text'))
 if(!await confirmedDocumentWorkplace(eventId,signal=>s.from('workplaces').select('event_id,is_active').eq('id',workplaceId)
  .retry(false).abortSignal(signal).single()))throw new Error('Werkplek niet gevonden.')
 const storagePath=`${user.id}/document/${crypto.randomUUID()}.txt`
 const body=new Blob([content],{type:'text/plain'})
 const title=text.parse(priceListDocumentTitle(workplaceName))
 const args={
  p_event:eventId,p_workplace:workplaceId,p_kind:'technical',p_audience:'employee',
  p_title:title,p_description:eventDocumentDescriptionPreview(content),p_storage_path:storagePath,
  p_file_name:workplaceTextDocumentFileName(workplaceName,'price-list'),
  p_mime_type:'text/plain',p_file_size_bytes:new TextEncoder().encode(content).byteLength,p_offline_critical:true,
 }
 await uploadEventDocumentOnce(storagePath,()=>s.storage.from('work-media').upload(storagePath,body,{contentType:'text/plain',upsert:false}))
 await confirmUploadedEventDocument(s as unknown as DocumentDb,user.id,args,signal=>s.rpc('upt_create_event_document',args).retry(false).abortSignal(signal))
 await revalidatePath('/sales');await revalidatePath('/workplaces')
}

export async function createPriceListDocument(fd:FormData){
 const workplaceName=z.string().trim().min(1).max(200).parse(checklistFormText(fd,'workplace_name'))
 fd.set('kind','technical')
 fd.set('audience','employee')
 fd.set('title',priceListDocumentTitle(workplaceName))
 fd.set('description','Actuele prijslijst voor '+workplaceName+'.')
 fd.set('offline_critical','on')
 await createEventDocument(fd)
 await revalidatePath('/sales');await revalidatePath('/workplaces')
}
export async function archiveEventDocument(fd:FormData){
 const {s,profile}=await approvedClient()
 requireManager(profile.role)
 const document=uuid.parse(checklistFormText(fd,'document_id'))
 await archiveEventDocumentAndCleanup(()=>s.rpc('upt_archive_event_document',{p_document:document}),
  path=>s.storage.from('work-media').remove([path]))
 await revalidatePath('/events');await revalidatePath('/inventory');await revalidatePath('/portals/administration/modules/documents')
}

export async function updateEventEmergencyInformation(fd:FormData){
 const {s}=await adminClient()
 const fields=parseEmergencyForm(fd)
 if(!fields)throw new Error('Opslaan mislukt. Controleer je invoer en probeer opnieuw.')
 if(!emergencyDialNumber(fields.p_emergency_number))throw new Error('Vul één geldig noodnummer in.')
 const command={...fields,p_event:uuid.parse(fields.p_event)}
 const saved=await confirmEmergencySave(signal=>s.rpc('upt_upsert_event_emergency_information',command).retry(false).abortSignal(signal))
 if(!saved)throw new Error('Opslaan mislukt. Controleer je invoer en probeer opnieuw.',{cause:'emergency_save_rejected'})
 await revalidatePath('/events');await revalidatePath('/incidents');await revalidatePath('/')
}
export async function updateEvent(fd:FormData){
 const {s}=await adminClient()
 const input=parseEventUpdate(fd)
 if('code' in input)return {code:input.code}
 try{
  await confirmPlatformRow(input.id,(id,signal)=>s.from('events').update(input.values)
   .eq('id',id).select('id').retry(false).abortSignal(signal).maybeSingle())
 }catch(error){
  if(error instanceof PlatformOperationFailure&&error.kind==='rejected')return {code:'event_edit_rejected'}
  throw error
 }
 await revalidatePath('/events')
 await revalidatePath('/portals/administration/modules/events')
 return {saved:true}
}
/** @deprecated Historical alias. Events are archived through the canonical archive RPC. */
export async function deleteEvent(fd:FormData){
 const {s}=await adminClient()
 const eventId=uuid.parse(checklistFormText(fd,'event_id'))
 const result=await confirmEventLifecycle(()=>s.rpc('upt_archive_event',{p_event:eventId}))
 if(!result.confirmed)throw new Error('Evenement archiveren mislukt.')
 await revalidatePath('/events');await revalidatePath('/admin');await markSaveSuccess('event_archived')
}

export async function createDriverTransportTask(fd:FormData){
 const {s}=await adminClient()
 const shiftId=uuid.parse(fd.get('shift_id'))
 const direction=z.enum(['pickup','dropoff']).parse(fd.get('direction'))
 const passengerName=text.parse(fd.get('passenger_name'))
 const guestlistRaw=String(fd.get('guestlist_entry_id')||'').trim()
 const guestlistEntryId=guestlistRaw?uuid.parse(guestlistRaw):undefined
 const passengerPhone=text.parse(fd.get('passenger_phone'))
 const address=z.string().trim().min(1).max(500).parse(fd.get("address"))
 const scheduledAt=parseBrusselsRosterTime(String(fd.get('scheduled_at')||''))
 const selectedShift=await withRequestDeadline(3500,signal=>s.from('shifts')
  .select('id,event_id,workplace_id,user_id,status,response_status,workplaces(name),events(address,latitude,longitude)')
  .eq('id',shiftId).retry(false).abortSignal(signal).maybeSingle()).catch(()=>null)
 if(!selectedShift||selectedShift.error!==null)throw new Error('Driver-shift tijdelijk niet beschikbaar. Probeer opnieuw.')
 const {data:shift}=selectedShift
 // A failed shift lookup is not a rejected save.
 if(!shift)throw new Error('Driver-shift is niet beschikbaar.')
 const eligibility=driverTripShiftEligibility(shift,shiftId)
 if(eligibility==='unavailable')throw new Error('Driver-shift tijdelijk niet beschikbaar. Probeer opnieuw.')
 if(eligibility!=='eligible')throw new Error('Driver-shift is niet beschikbaar.')
 const workplace=shift.workplaces
 if(!workplace||!/driver/i.test(workplace.name))throw new Error('Deze rit kan alleen aan een Driver-shift worden gekoppeld.')
 const event=shift.events
 if(!event)throw new Error('Evenement niet gevonden.')
 // Local-first default: an administrator may supply a verified estimate
 // without consuming Geoapify geocoding/routing API calls.
 const useOnlineRoute=fd.get('use_online_route')==='on'
 let driveMinutes:number
 let expectedKm:number
 if(useOnlineRoute){
  try{
   let eventPoint=parseDriverRoutePoint(event.latitude,event.longitude,true)
   if(!eventPoint&&event.address?.trim())eventPoint=await geocodeGeoapify(event.address)
   if(!eventPoint)throw new Error()
   const destination=await geocodeGeoapify(address)
   if(!destination)throw new Error()
   const route=await drivingRouteGeoapify(eventPoint,destination)
   driveMinutes=route.minutes
   expectedKm=route.kilometers
  }catch{return {code:'driver_route_unavailable' as const}}
 }else{
  const minutesRaw=String(fd.get('manual_travel_minutes')??'').trim()
  const kmRaw=String(fd.get('manual_route_km')??'').trim()
  if(!/^[1-9][0-9]{0,3}$/.test(minutesRaw)||!/^(?:0|[1-9][0-9]{0,3})(?:\.[0-9]{1,2})?$/.test(kmRaw))throw new Error('Vul een geldige handmatige reistijd en afstand in.')
  driveMinutes=Number(minutesRaw)
  expectedKm=Number(kmRaw)
  if(driveMinutes>1440||expectedKm>2000||expectedKm<=0)throw new Error('Reistijd of afstand buiten de toegestane grenzen.')
 }
 const notifyAt=new Date(scheduledAt.getTime()-(driveMinutes+15)*60_000).toISOString()
 const title=direction==='pickup'?`Ophalen · ${passengerName}`:`Afzetten · ${passengerName}`
 const description=`${passengerPhone} · ${address} · ${scheduledAt.toLocaleString('nl-BE',{timeZone:'Europe/Brussels'})}`
 const id=await confirmAssignedTaskCreation(()=>s.rpc('upt_create_assigned_task',{
  p_event:shift.event_id,p_workplace:shift.workplace_id,p_user:shift.user_id,p_title:title,p_description:description,
 }))
 if(id===null)throw new Error(driverTripSaveCopy.nl)
 if(id===false)throw new Error('De rit is geweigerd. Controleer de invoer.')
 const scheduledIso=scheduledAt.toISOString()
 const proof={task_id:id,direction,guestlist_entry_id:guestlistEntryId??null,
  scheduled_at:scheduledIso,notify_at:notifyAt,estimated_drive_minutes:driveMinutes,expected_km:expectedKm}
 const outcome=await confirmDriverTripSave(proof,()=>s.rpc('upt_set_driver_task_details',{
  p_task:id,p_direction:direction,p_passenger_name:passengerName,p_passenger_phone:passengerPhone,
  p_address:address,p_scheduled_at:scheduledIso,p_estimated_drive_minutes:driveMinutes,p_notify_at:notifyAt,
  p_expected_km:expectedKm,p_guestlist_entry:guestlistEntryId,
 }),signal=>s.from('driver_task_details').select('task_id,direction,guestlist_entry_id,scheduled_at,notify_at,estimated_drive_minutes,expected_km')
  .eq('task_id',id).retry(false).abortSignal(signal).maybeSingle())
 if(outcome==='rejected'){
  if(!await confirmedTaskCleanup(id,signal=>s.from('tasks').delete().eq('id',id).select('id')
   .retry(false).abortSignal(signal).maybeSingle()))throw new Error(driverTripSaveCopy.nl)
  throw new Error('De rit is geweigerd. Controleer de invoer.')
 }
 if(outcome==='unconfirmed')throw new Error(driverTripSaveCopy.nl)
 await revalidatePath('/workplaces');await revalidatePath('/tasks')
}
