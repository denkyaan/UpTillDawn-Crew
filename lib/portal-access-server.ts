import {cache} from 'react'
import {createClient} from '@/lib/supabase/crew-server'
import type {PortalAssignment} from '@/lib/portal-access'
import {withRequestDeadline} from '@/lib/request-deadline'

const unavailable={data:[] as PortalAssignment[],error:true} as const
const portals=['events','promotion','administration']
const roles=['event_staff','event_responsible','promoter','administrative_staff','admin']
function validAssignment(value:unknown):value is PortalAssignment{
 const row=value as PortalAssignment|null
 return Boolean(row&&portals.includes(row.portal)&&roles.includes(row.role)&&typeof row.approved==='boolean'&&
  (row.revoked_at===null||typeof row.revoked_at==='string'))
}

/** One signed membership read. Keep transient failure distinct from no grants. */
export async function readCurrentPortalAssignments(parent?:AbortSignal){
 try{
  return await withRequestDeadline(4000,async signal=>{
   const supabase=await createClient()
   if(signal.aborted)return unavailable
   const {data,error}=await supabase.rpc('upt_my_portal_assignments').retry(false).abortSignal(signal)
   if(error||!Array.isArray(data))return unavailable
   const assignments=(data as unknown[]).filter(validAssignment)
   return data.length&&!assignments.length?unavailable:{data:assignments,error:null}
  },parent)
 }catch{return unavailable}
}

/** One bounded membership read per authenticated React request. */
export const currentPortalAssignments=cache(async()=>{
 return readCurrentPortalAssignments()
})
