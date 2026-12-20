'use server'

import { revalidatePath } from '@/lib/save-success'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/crew-server'
import { requestUiLocale } from '@/lib/server-locale'
import {withRequestDeadline} from '@/lib/request-deadline'
import { GUESTLIST_CHANGE_UNCONFIRMED,GUESTLIST_CREATE_DATABASE_MS,GUESTLIST_CREATE_UNCONFIRMED } from '@/lib/guestlist-create-receipt-copy'

const uuid=z.string().uuid()
const type=z.enum(['artist','guest'])

async function adminClient(){
  const s=await createClient()
  const {data:{user},error:sessionError}=await s.auth.getUser()
  if(sessionError||!user)throw new Error('Aanmelden vereist.')
  const [{data:approved,error:approvalError},{data:isAdmin,error:adminError}]=await Promise.all([
    s.rpc('upt_is_approved'),
    s.rpc('upt_is_admin',{uid:user.id}),
  ])
  if(approvalError||adminError||approved!==true||isAdmin!==true)throw new Error('Geen toegang.')
  return s
}

async function refresh(){
  await revalidatePath('/guestlist')
  await revalidatePath('/admin/platform')
}

export async function addGuestlistEntry(fd:FormData){
  const s=await adminClient()
  const command={
    p_event:uuid.parse(fd.get('event_id')),
    p_name:z.string().trim().min(1).max(240).parse(fd.get('name')),
    p_entry_type:type.parse(fd.get('entry_type')),
    p_spots:z.coerce.number().int().min(1).max(100).parse(fd.get('spots')||1),
    p_notes:String(fd.get('notes')||'').trim().slice(0,2000)||undefined,
  }
  const receipt=await withRequestDeadline(GUESTLIST_CREATE_DATABASE_MS,signal=>
    s.rpc('upt_guestlist_add_entry',command).retry(false).abortSignal(signal)).catch(()=>null)
  if(receipt?.error)throw new Error(receipt.error.message)
  if(!uuid.safeParse(receipt?.data).success){
    throw new Error(GUESTLIST_CREATE_UNCONFIRMED[await requestUiLocale()])
  }
  await refresh()
}

async function finishGuestlistChange(
  write:(signal:AbortSignal)=>PromiseLike<{data:unknown;error:{message:string}|null}>,
){
  const receipt=await withRequestDeadline(GUESTLIST_CREATE_DATABASE_MS,write).catch(()=>null)
  if(receipt?.error)throw new Error(receipt.error.message)
  // These two SQL functions return void. Only the exact acknowledged RPC response is success.
  if(receipt?.data!==null||receipt.error!==null)throw new Error(GUESTLIST_CHANGE_UNCONFIRMED[await requestUiLocale()])
  await refresh()
}

export async function updateGuestlistEntry(fd:FormData){
  const s=await adminClient()
  const command={
    p_entry:uuid.parse(fd.get('entry_id')),
    p_name:z.string().trim().min(1).max(240).parse(fd.get('name')),
    p_entry_type:type.parse(fd.get('entry_type')),
    p_spots:z.coerce.number().int().min(1).max(100).parse(fd.get('spots')),
    p_notes:String(fd.get('notes')||'').trim().slice(0,2000)||undefined,
  }
  await finishGuestlistChange(signal=>s.rpc('upt_guestlist_update_entry',command).retry(false).abortSignal(signal))
}

export async function removeGuestlistEntry(fd:FormData){
  const s=await adminClient()
  const command={p_entry:uuid.parse(fd.get('entry_id'))}
  await finishGuestlistChange(signal=>s.rpc('upt_guestlist_remove_entry',command).retry(false).abortSignal(signal))
}

export async function setBackstageWorkplace(fd:FormData){
  const s=await adminClient()
  const {error}=await s.rpc('upt_guestlist_set_backstage_workplace',{
    p_event:uuid.parse(fd.get('event_id')),
    p_workplace:uuid.parse(fd.get('workplace_id')),
  })
  if(error)throw new Error(error.message)
  await refresh()
}

export async function setArtistHospitality(fd:FormData){
  const s=await adminClient()
  const {error}=await s.rpc('upt_guestlist_set_artist_hospitality',{
    p_entry:uuid.parse(fd.get('entry_id')),
    p_drinks:String(fd.get('drinks')||'').trim().slice(0,3000)||undefined,
    p_notes:String(fd.get('hospitality_notes')||'').trim().slice(0,3000)||undefined,
  })
  if(error)throw new Error(error.message)
  await refresh()
}
