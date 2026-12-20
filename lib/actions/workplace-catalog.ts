'use server'

import { redirect } from 'next/navigation'
import { eventWorkplaceRecoveryPath } from '@/lib/events/event-command-navigation'

import { markSaveSuccess, revalidatePath } from '@/lib/save-success'
import { confirmWorkplaceCatalogCreation, confirmWorkplaceCatalogUpdate } from '@/lib/events/workplace-catalog-creation-receipt'
import { tryEventWorkplaceSetup } from '@/lib/events/workplace-setup'
import { syncFutureWorkplaceCatalog } from '@/lib/events/workplace-catalog-sync'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/crew-server'
import {requireConfirmedAdminAction} from '../administration/confirmed-action-admin.ts'
import {checklistFormCheckbox} from '../crew/checklist-form-fields.ts'

const uuid=z.string().uuid()
const text=z.string().trim().min(1).max(200)

async function adminClient(){
  return (await requireConfirmedAdminAction(createClient)).s
}

function confirmCatalogControls(fd:FormData,names:readonly string[]){
  for(const name of names){
    const values=fd.getAll(name)
    if(values.length>1||(values.length===1&&typeof values[0]!=='string'))throw new Error('Opslaan mislukt. Controleer je invoer en probeer opnieuw.')
  }
}
const workplaceControls=['name','description','sort_order','minimum_staff','target_staff','maximum_staff'] as const
const itemControls=['name','category','quantity'] as const

function capacity(fd:FormData){
  const minimum=z.coerce.number().int().min(0).max(10000).parse(fd.get('minimum_staff')||0)
  const target=z.coerce.number().int().min(0).max(10000).parse(fd.get('target_staff')||0)
  const maximumRaw=String(fd.get('maximum_staff')||'').trim()
  const maximum=maximumRaw?z.coerce.number().int().min(0).max(10000).parse(maximumRaw):undefined
  if(minimum>target||(maximum!==undefined&&target>maximum))throw new Error('Bezetting moet voldoen aan minimum ≤ doel ≤ maximum.')
  return {minimum,target,maximum}
}

async function syncFutureEvents(s:Awaited<ReturnType<typeof createClient>>){
  return syncFutureWorkplaceCatalog(signal=>s.from('events').select('id',{count:'exact'})
    .neq('status','archived').gte('end_at',new Date().toISOString()).retry(false).abortSignal(signal),
   (event,signal)=>s.rpc('upt_sync_workplace_catalog_to_event',{p_event:event}).retry(false).abortSignal(signal))
}

async function finishCatalogSave(s:Awaited<ReturnType<typeof createClient>>,retry=false){
  const status=await syncFutureEvents(s)
  await refresh()
  if(status==='incomplete')await markSaveSuccess('catalog_sync_incomplete')
  else if(retry)await markSaveSuccess('catalog_synced')
}

async function refresh(){
  await revalidatePath('/inventory')
  await revalidatePath('/portals/administration/modules/inventory')
  await revalidatePath('/workplaces')
  await revalidatePath('/events')
}

export async function createCatalogWorkplace(fd:FormData){
  const s=await adminClient()
  confirmCatalogControls(fd,workplaceControls)
  const c=capacity(fd)
  const receipt=await confirmWorkplaceCatalogCreation(signal=>s.rpc('upt_create_workplace_catalog',{
    p_name:text.parse(fd.get('name')),
    p_description:String(fd.get('description')||'').trim().slice(0,1000)||undefined,
    p_sort_order:z.coerce.number().int().min(0).max(10000).parse(fd.get('sort_order')||0),
    p_minimum_staff:c.minimum,
    p_target_staff:c.target,
    p_maximum_staff:c.maximum,
  }).retry(false).abortSignal(signal))
  if(!receipt)throw new Error('Opslaan mislukt. Controleer je invoer en probeer opnieuw.')
  await finishCatalogSave(s)
}

export async function updateCatalogWorkplace(fd:FormData){
  const s=await adminClient()
  confirmCatalogControls(fd,[...workplaceControls,'workplace_id','is_active'])
  const active=checklistFormCheckbox(fd,'is_active')
  const c=capacity(fd)
  const confirmed=await confirmWorkplaceCatalogUpdate(signal=>s.rpc('upt_update_workplace_catalog',{
    p_workplace:uuid.parse(fd.get('workplace_id')),
    p_name:text.parse(fd.get('name')),
    p_description:String(fd.get('description')||'').trim().slice(0,1000)||undefined,
    p_sort_order:z.coerce.number().int().min(0).max(10000).parse(fd.get('sort_order')||0),
    p_minimum_staff:c.minimum,
    p_target_staff:c.target,
    p_maximum_staff:c.maximum,
    p_is_active:active,
  }).retry(false).abortSignal(signal))
  if(!confirmed)throw new Error('Opslaan mislukt. Controleer je invoer en probeer opnieuw.')
  await finishCatalogSave(s)
}

export async function createCatalogItem(fd:FormData){
  const s=await adminClient()
  confirmCatalogControls(fd,[...itemControls,'workplace_id'])
  const receipt=await confirmWorkplaceCatalogCreation(signal=>s.rpc('upt_create_workplace_catalog_item',{
    p_workplace:uuid.parse(fd.get('workplace_id')),
    p_name:text.parse(fd.get('name')),
    p_category:String(fd.get('category')||'').trim().slice(0,120)||undefined,
    p_quantity:z.coerce.number().int().min(0).max(100000).parse(fd.get('quantity')||0),
  }).retry(false).abortSignal(signal))
  if(!receipt)throw new Error('Opslaan mislukt. Controleer je invoer en probeer opnieuw.')
  await finishCatalogSave(s)
}

export async function updateCatalogItem(fd:FormData){
  const s=await adminClient()
  confirmCatalogControls(fd,[...itemControls,'item_id','is_active'])
  const active=checklistFormCheckbox(fd,'is_active')
  const confirmed=await confirmWorkplaceCatalogUpdate(signal=>s.rpc('upt_update_workplace_catalog_item',{
    p_item:uuid.parse(fd.get('item_id')),
    p_name:text.parse(fd.get('name')),
    p_category:String(fd.get('category')||'').trim().slice(0,120)||undefined,
    p_quantity:z.coerce.number().int().min(0).max(100000).parse(fd.get('quantity')||0),
    p_is_active:active,
  }).retry(false).abortSignal(signal))
  if(!confirmed)throw new Error('Opslaan mislukt. Controleer je invoer en probeer opnieuw.')
  await finishCatalogSave(s)
}

export async function syncCatalogToEvent(fd:FormData){
  const s=await adminClient()
  confirmCatalogControls(fd,['catalog_sync_scope','event_id','workplace_setup','event_workspace'])
  if(fd.get('catalog_sync_scope')==='future'){
    await finishCatalogSave(s,true)
    return
  }
  const eventId=uuid.parse(fd.get('event_id'))
  const confirmed=await tryEventWorkplaceSetup(()=>s.rpc('upt_sync_workplace_catalog_to_event',{p_event:eventId}))
  if(!confirmed)throw new Error('Synchronisatie niet bevestigd. Probeer opnieuw.')
  await refresh()
  if(fd.get('workplace_setup')==='retry')redirect(eventWorkplaceRecoveryPath(fd.get('event_workspace'),eventId,false))
}
