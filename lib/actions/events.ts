'use server'

import { markSaveSuccess, revalidatePath } from '@/lib/save-success'
import { z } from 'zod'
import { redirect } from 'next/navigation'
import { eventWorkplaceRecoveryPath } from '@/lib/events/event-command-navigation'
import { tryEventWorkplaceSetup } from '@/lib/events/workplace-setup'
import {confirmEventConfiguration,confirmEventLifecycle,EventConfigurationUnconfirmed} from '@/lib/events/event-configuration-receipt'
import {EventCreateFormError,eventRowReceipt,parseEventCreate} from '@/modern/src/shared/event-create-form'
import {EventTemplateFormError,parseTemplateApply,parseTemplateCapture} from '@/modern/src/shared/event-template-form'
import { createClient } from '@/lib/supabase/crew-server'
import { fetchFacebookEventInfo } from '@/lib/facebook-event'

async function adminClient(){
 const s=await createClient()
 const {data:{user},error:sessionError}=await s.auth.getUser()
 if(sessionError||!user)throw new Error('Aanmelden vereist.')
 const [{data:approved,error:approvalError},{data:isAdmin,error:adminError}]=await Promise.all([s.rpc('upt_is_approved'),s.rpc('upt_is_admin',{uid:user.id})])
 if(approvalError||adminError||approved!==true||isAdmin!==true)throw new Error('Geen toegang.')
 return {s,user}
}

export async function createEvent(fd:FormData){
 const {s,user}=await adminClient()
 const facebookUrl=String(fd.get('facebook_event_url')||'').trim()
 let imported:Awaited<ReturnType<typeof fetchFacebookEventInfo>>|null
 try{imported=facebookUrl?await fetchFacebookEventInfo(facebookUrl):null}
 catch{return {code:'event_create_import_unavailable'} as const}
 let values
 try{values=parseEventCreate(fd,user.id,imported,facebookUrl)}
 catch(error){if(error instanceof EventCreateFormError)return {code:error.code};throw error}
 const receipt=await confirmEventConfiguration(async signal=>eventRowReceipt(await s.from('events').insert(values)
  .select('id').retry(false).abortSignal(signal).single()))
 if(!receipt)return {code:'event_create_rejected'} as const
 const setupComplete=await tryEventWorkplaceSetup(()=>s.rpc('upt_sync_workplace_catalog_to_event',{p_event:receipt}))
 await revalidatePath('/events');await revalidatePath('/chat');await revalidatePath('/workplaces');await revalidatePath('/inventory')
 if(!setupComplete)redirect(eventWorkplaceRecoveryPath(fd.get('event_workspace'),receipt,true))
 return {saved:true} as const
}

export async function captureEventTemplate(fd:FormData){
 const {s}=await adminClient()
 let values
 try{values=parseTemplateCapture(fd)}
 catch(error){if(error instanceof EventTemplateFormError)return {code:error.code};throw error}
 const receipt=await confirmEventConfiguration(signal=>s.rpc('upt_capture_event_template',values).retry(false).abortSignal(signal))
 if(!receipt)return {code:'event_template_rejected'} as const
 await revalidatePath('/events')
 return {saved:true} as const
}

export async function applyEventTemplate(fd:FormData){
 const {s}=await adminClient()
 let values
 try{values=parseTemplateApply(fd)}
 catch(error){if(error instanceof EventTemplateFormError)return {code:error.code};throw error}
 const receipt=await confirmEventConfiguration(signal=>s.rpc('upt_apply_event_template_v2',values).retry(false).abortSignal(signal))
 if(!receipt)return {code:'event_template_rejected'} as const
 const setupComplete=await tryEventWorkplaceSetup(()=>s.rpc('upt_sync_workplace_catalog_to_event',{p_event:receipt}))
 await revalidatePath('/events');await revalidatePath('/workplaces');await revalidatePath('/inventory');await revalidatePath('/briefings')
 if(!setupComplete)redirect(eventWorkplaceRecoveryPath(fd.get('event_workspace'),receipt,true))
 return {saved:true} as const
}

export async function closeEvent(fd:FormData){
 const {s}=await adminClient()
 const eventId=z.string().uuid().parse(fd.get('event_id'))
 const force=fd.get('force')==='on'
 const reason=String(fd.get('reason')||'').trim()||undefined
 const result=await confirmEventLifecycle(()=>s.rpc('upt_close_event',{p_event:eventId,p_force:force,p_reason:reason}))
 if(!result.confirmed)throw new Error(result.message||'Evenement afsluiten mislukt.')
 await revalidatePath('/events');await revalidatePath('/admin')
 await markSaveSuccess('event_closed')
}

export async function archiveEvent(fd:FormData){
 const {s}=await adminClient()
 const eventId=z.string().uuid().parse(fd.get('event_id'))
 const force=fd.get('force')==='on'
 const reason=String(fd.get('reason')||'').trim()
 const result=await confirmEventLifecycle(()=>force
  ? s.rpc('upt_force_archive_event',{p_event:eventId,p_reason:reason})
  : s.rpc('upt_archive_event',{p_event:eventId}))
 if(!result.confirmed)throw new Error(result.message||'Evenement archiveren mislukt.')
 await revalidatePath('/events');await revalidatePath('/admin')
 await markSaveSuccess('event_archived')
}

export async function restoreEvent(fd:FormData){
 const {s}=await adminClient()
 const eventId=z.string().uuid().parse(fd.get('event_id'))
 const reason=String(fd.get('reason')||'').trim()||undefined
 const result=await confirmEventLifecycle(()=>s.rpc('upt_restore_event',{p_event:eventId,p_reason:reason}))
 if(!result.confirmed)throw new Error(result.message||'Evenement herstellen mislukt.')
 await revalidatePath('/events');await revalidatePath('/admin')
 await markSaveSuccess('event_restored')
}

export type EventLifecycleActionState={error:string|null;unconfirmed?:true}
const lifecycleError=(error:unknown,fallback:string):EventLifecycleActionState=>({
 error:error instanceof Error&&error.message?error.message:fallback,
 ...(error instanceof EventConfigurationUnconfirmed?{unconfirmed:true as const}:{}),
})
export async function archiveEventWithState(_previous:EventLifecycleActionState,fd:FormData):Promise<EventLifecycleActionState>{
 try{await archiveEvent(fd);return {error:null}}catch(error){return lifecycleError(error,'Evenement archiveren mislukt.')}
}
export async function restoreEventWithState(_previous:EventLifecycleActionState,fd:FormData):Promise<EventLifecycleActionState>{
 try{await restoreEvent(fd);return {error:null}}catch(error){return lifecycleError(error,'Evenement herstellen mislukt.')}
}
