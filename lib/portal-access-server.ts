import {cache} from 'react'
import {createClient} from '@/lib/supabase/crew-server'
import {withRequestDeadline} from '@/lib/request-deadline'
import {PORTALS,type PortalAssignment,type PortalRole} from '@/lib/portal-access'

const unavailable={data:[] as PortalAssignment[],error:true} as const
const portalRoles:readonly PortalRole[]=['event_staff','event_responsible','promoter','administrative_staff','admin']
function validAssignment(value:unknown):value is PortalAssignment{
 if(!value||typeof value!=='object')return false
 const row=value as PortalAssignment
 return PORTALS.includes(row.portal)&&portalRoles.includes(row.role)&&
  typeof row.approved==='boolean'&&(row.revoked_at===null||typeof row.revoked_at==='string')
}

/** One bounded RLS-authorized assignment read per React server request.
 * Cache the confirmed read, never a global decision or another user's roles. */
export const currentPortalAssignments=cache(async()=>{
 try{
  return await withRequestDeadline(4_000,async signal=>{
   const supabase=await createClient()
   if(signal.aborted)return unavailable
   const {data,error}=await supabase.rpc('upt_my_portal_assignments').abortSignal(signal)
   if(error||!Array.isArray(data))return unavailable
   const assignments=data.filter(validAssignment)
   // Keep valid rows in a partial response. A reply with only malformed rows
   // is not evidence that the account has no delegated portals.
   return data.length&&!assignments.length?unavailable:{data:assignments,error:null}
  })
 }catch{return unavailable}
})
