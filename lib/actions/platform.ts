'use server'

import {registerOperationalQr,QrRegistrationFailure,type QrCreateRpc} from '@/lib/qr-resource-registration'
import {confirmPlatformInsert,platformOperationReceipt,PlatformOperationFailure} from '@/lib/administration/platform-operation-receipts'
import {salesEuroToCents} from '@/lib/sales/euro-amount'
import {assetMaintenanceTimestamp} from '@/lib/administration/asset-maintenance-clock'
import { revalidatePath } from '@/lib/save-success'
import {platformEventTemplateDestination} from '@/lib/events/event-command-navigation'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import {withRequestDeadline} from '@/lib/request-deadline'
import { createClient } from '@/lib/supabase/crew-server'

const uuid=z.string().uuid()

async function adminClient(){
  const access=await withRequestDeadline(6_500,async signal=>{
    const s=await createClient()
    signal.throwIfAborted()
    const {data:{user},error:sessionError}=await s.auth.getUser()
    signal.throwIfAborted()
    if(sessionError||!user)return {status:'signed-out'} as const
    const [{data:approved,error:approvalError},{data:isAdmin,error:adminError}]=await Promise.all([
      s.rpc('upt_is_approved').retry(false).abortSignal(signal),
      s.rpc('upt_is_admin',{uid:user.id}).retry(false).abortSignal(signal),
    ])
    if(approvalError||adminError||typeof approved!=='boolean'||typeof isAdmin!=='boolean')
      return {status:'unavailable'} as const
    return approved&&isAdmin?{status:'allowed',s,user} as const:{status:'denied'} as const
  }).catch(()=>({status:'unavailable'} as const))
  if(access.status==='signed-out')throw new Error('Aanmelden vereist.')
  if(access.status==='denied')throw new Error('Geen toegang.')
  if(access.status!=='allowed')throw new Error('Toegang kon niet worden gecontroleerd. Probeer opnieuw.')
  return {s:access.s,user:access.user}
}

async function refresh(){
  for(const path of ['/admin/platform','/events','/shifts','/inventory','/operations'])await revalidatePath(path)
}

type OverviewOperation='upt_generate_planning_recommendations'|'upt_apply_planning_recommendation'|'upt_dismiss_planning_recommendation'|'upt_generate_event_report'
async function saveOverviewOperation(fd:FormData,rpc:OverviewOperation){
 const {s}=await adminClient()
 const event=rpc==='upt_generate_planning_recommendations'||rpc==='upt_generate_event_report'
 const id=uuid.parse(fd.get(event?'event_id':'recommendation_id'))
 try{
  await platformOperationReceipt(rpc,event?id:null,signal=>{
   switch(rpc){
    case 'upt_generate_planning_recommendations':return s.rpc('upt_generate_planning_recommendations',{p_event:id}).retry(false).abortSignal(signal)
    case 'upt_apply_planning_recommendation':return s.rpc('upt_apply_planning_recommendation',{p_recommendation:id}).retry(false).abortSignal(signal)
    case 'upt_dismiss_planning_recommendation':return s.rpc('upt_dismiss_planning_recommendation',{p_recommendation:id}).retry(false).abortSignal(signal)
    case 'upt_generate_event_report':return s.rpc('upt_generate_event_report',{p_event:id}).retry(false).abortSignal(signal)
   }
  })
 }catch(error){
  if(error instanceof PlatformOperationFailure)return {code:'platform_operation_'+error.kind}
  throw error
 }
 await refresh()
 return {saved:true} as const
}
export async function generatePlanningRecommendations(fd:FormData){
 return saveOverviewOperation(fd,'upt_generate_planning_recommendations')
}
export async function applyPlanningRecommendation(fd:FormData){
 return saveOverviewOperation(fd,'upt_apply_planning_recommendation')
}
export async function dismissPlanningRecommendation(fd:FormData){
 return saveOverviewOperation(fd,'upt_dismiss_planning_recommendation')
}
export async function generateEventReport(fd:FormData){
 return saveOverviewOperation(fd,'upt_generate_event_report')
}

async function platformFormWrite(write:()=>Promise<unknown>){
 try{await write();return {saved:true} as const}
 catch(error){
  if(error instanceof PlatformOperationFailure)return {code:String(error.cause)}
  throw error
 }
}

export async function savePayRate(fd:FormData){
  const {s,user}=await adminClient()
  const userId=uuid.parse(fd.get('user_id'))
  const hourly=salesEuroToCents(fd.get('hourly_rate'))
  const multiplier=z.coerce.number().min(1).max(5).parse(fd.get('employer_multiplier')||1)
  const effectiveFrom=z.string().date().parse(fd.get('effective_from'))
  const notes=String(fd.get('notes')||'').trim().slice(0,1000)||null
  const result=await platformFormWrite(()=>confirmPlatformInsert((id,signal)=>s.from('staff_pay_rates').insert({
    id,
    user_id:userId,
    hourly_rate_cents:hourly,
    employer_cost_multiplier_bps:Math.round(multiplier*10000),
    currency:'EUR',
    effective_from:effectiveFrom,
    notes,
    created_by:user.id,
  }).select('id').retry(false).abortSignal(signal).maybeSingle()))
  if(!result.saved)return result
  await refresh()
  return result
}

export async function createKnowledgeArticle(fd:FormData){
  const {s,user}=await adminClient()
  const eventRaw=String(fd.get('event_id')||'')
  const workplaceRaw=String(fd.get('workplace_id')||'')
  const title=z.string().trim().min(1).max(200).parse(fd.get('title'))
  const body=z.string().trim().min(1).max(20000).parse(fd.get('body'))
  const result=await platformFormWrite(()=>confirmPlatformInsert((id,signal)=>s.from('knowledge_articles').insert({
    id,
    event_id:eventRaw?uuid.parse(eventRaw):null,
    workplace_id:workplaceRaw?uuid.parse(workplaceRaw):null,
    category:String(fd.get('category')||'').trim().slice(0,120)||null,
    title,body,
    offline_critical:fd.get('offline_critical')==='on',
    is_published:true,
    created_by:user.id,
  }).select('id').retry(false).abortSignal(signal).maybeSingle()))
  if(!result.saved)return result
  await refresh()
  return result
}

export async function createQrResource(fd:FormData){
  const {s}=await adminClient()
  // The SQL function accepts null optional UUIDs. The generated RPC type
  // represents the PostgreSQL argument types without nullable variants.
  const create=s.rpc.bind(s) as unknown as QrCreateRpc
  try{
   await registerOperationalQr(fd,(workplace,signal)=>s.from('workplaces').select('id,event_id')
    .eq('id',workplace).retry(false).abortSignal(signal).maybeSingle(),(args,signal)=>create('upt_create_qr_resource',args).retry(false).abortSignal(signal))
  }catch(error){
   if(error instanceof QrRegistrationFailure)return {code:'qr_registration_'+error.kind}
   throw error
  }
  await refresh()
  return {saved:true} as const
}

export async function setFeatureRollout(fd:FormData){
  const {s}=await adminClient()
  const args={
    p_feature_key:z.string().trim().min(1).max(120).parse(fd.get('feature_key')),
    p_enabled:fd.get('enabled')==='on',
    p_audience:z.enum(['all','admin','responsible','staff']).parse(fd.get('audience')),
    p_rollout_percentage:z.coerce.number().int().min(0).max(100).parse(fd.get('rollout_percentage')),
    p_notes:String(fd.get('notes')||'').trim().slice(0,1000)||undefined,
  }
  await platformOperationReceipt('upt_set_feature_rollout',null,signal=>s.rpc('upt_set_feature_rollout',args).retry(false).abortSignal(signal))
  await refresh()
}

function withoutFalsePlatformSave(rpc:string,write:(signal:AbortSignal)=>PromiseLike<{data:unknown;error:unknown}>){
 return platformOperationReceipt(rpc,null,write)
}

export async function snapshotPlatformConfiguration(fd:FormData){
  const {s}=await adminClient()
  await withoutFalsePlatformSave('upt_snapshot_platform_configuration',signal=>
   s.rpc('upt_snapshot_platform_configuration',{p_note:String(fd.get('note')||'').trim().slice(0,1000)||undefined}).retry(false).abortSignal(signal))
  await refresh()
}

export async function captureEventTemplate(fd:FormData){
  const {s}=await adminClient()
  const sections=fd.getAll('section').map(String)
  const event=uuid.parse(fd.get('event_id'))
  const name=z.string().trim().min(3).max(200).parse(fd.get('name'))
  await withoutFalsePlatformSave('upt_capture_event_template',signal=>
   s.rpc('upt_capture_event_template',{p_event:event,p_name:name,p_sections:sections}).retry(false).abortSignal(signal))
  await refresh()
}

export async function applyEventTemplate(fd:FormData){
  const {s}=await adminClient()
  const start=z.string().datetime({offset:true}).parse(fd.get('start_at'))
  const end=z.string().datetime({offset:true}).parse(fd.get('end_at'))
  if(Date.parse(end)<=Date.parse(start))throw Error('Einde moet na begin liggen.')
  const template=uuid.parse(fd.get('template_id'))
  const name=z.string().trim().min(1).max(200).parse(fd.get('name'))
  await withoutFalsePlatformSave('upt_apply_event_template',signal=>s.rpc('upt_apply_event_template',{
    p_template:template,p_name:name,p_start:start,p_end:end,
    p_venue:String(fd.get('venue')||'').trim().slice(0,200)||undefined,
    p_address:String(fd.get('address')||'').trim().slice(0,500)||undefined,
  }).retry(false).abortSignal(signal))
  await refresh()
  redirect(platformEventTemplateDestination(fd.get('platform_origin')))
}

export async function updateAssetMetadata(fd:FormData){
  const {s}=await adminClient()
  const id=uuid.parse(fd.get('item_id'))
  const reorder=z.coerce.number().int().min(0).max(100000).parse(fd.get('reorder_threshold')||0)
  const unit=String(fd.get('unit_cost')||'').trim()
  const unitCost=unit?salesEuroToCents(unit,1_000_000_000):undefined
  const dueAt=assetMaintenanceTimestamp(fd.get('maintenance_due_at'),fd.get('maintenance_occurrence'))
  const result=await platformFormWrite(()=>platformOperationReceipt('upt_update_inventory_asset_form',null,signal=>s.rpc('upt_update_inventory_asset_form',{
    p_item:id,
    p_asset_code:String(fd.get('asset_code')||'').trim().slice(0,120)||undefined,
    p_barcode:String(fd.get('barcode')||'').trim().slice(0,200)||undefined,
    p_serial_number:String(fd.get('serial_number')||'').trim().slice(0,200)||undefined,
    p_location_label:String(fd.get('location_label')||'').trim().slice(0,300)||undefined,
    p_maintenance_due_at:dueAt,
    p_reorder_threshold:reorder,
    p_unit_cost_cents:unitCost,
    p_notes:String(fd.get('asset_notes')||'').trim().slice(0,4000)||undefined,
  }).retry(false).abortSignal(signal)))
  if(!result.saved)return result
  await refresh()
  return result
}


export async function restorePlatformConfiguration(fd:FormData){
  const {s}=await adminClient()
  const version=uuid.parse(fd.get('version_id'))
  await platformOperationReceipt('upt_restore_platform_configuration',null,signal=>
   s.rpc('upt_restore_platform_configuration',{p_version:version}).retry(false).abortSignal(signal))
  await refresh()
}


export async function saveAutomationRule(fd:FormData){
  const {s}=await adminClient()
  const key=z.string().trim().min(1).max(120).regex(/^[a-z0-9_-]+$/).parse(fd.get('automation_key'))
  const optionalMinutes=(name:string)=>{
    const raw=String(fd.get(name)||'').trim()
    return raw?z.coerce.number().int().min(1).max(43200).parse(raw):null
  }
  const channels=[...new Set(fd.getAll('channel').map(String).filter(value=>['in_app','push','email'].includes(value)))]
  const args={
    p_key:key,
    p_enabled:fd.get('enabled')==='on',
    p_delay_minutes:z.coerce.number().int().min(0).max(43200).parse(fd.get('delay_minutes')||0),
    p_reminder_minutes:optionalMinutes('reminder_minutes')??0,
    p_escalation_minutes:optionalMinutes('escalation_minutes')??0,
    p_cooldown_minutes:z.coerce.number().int().min(0).max(43200).parse(fd.get('cooldown_minutes')||0),
    p_max_retries:z.coerce.number().int().min(0).max(20).parse(fd.get('max_retries')||0),
    p_channels:channels.length?channels:['in_app'],
  }
  await platformOperationReceipt('upt_save_automation_rule',null,signal=>s.rpc('upt_save_automation_rule',args).retry(false).abortSignal(signal))
  await revalidatePath('/admin/platform')
  await revalidatePath('/settings')
  await revalidatePath('/admin')
}
