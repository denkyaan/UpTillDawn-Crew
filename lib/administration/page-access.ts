import 'server-only'
import {getCurrentUser} from '@/lib/actions/auth'
import {createClient} from '@/lib/supabase/crew-server'
import {canOpenPortal,PORTALS,type PortalAssignment} from '@/lib/portal-access'
import {requestSignedReport} from './signed-report-read.ts'

/** Resolve current grants using the signed role RPC. The default is the
 * permanent-role check used by API entry points. Effective mode is only for
 * Office screens and matching actions that already required that mode; it
 * does not grant writes or bypass the outer portal layout and database ACL. */
export async function administrationPageAccess(adminRole:"real"|"effective"="real",signal?:AbortSignal){
 try{
  signal?.throwIfAborted()
  const user=await getCurrentUser()
  signal?.throwIfAborted()
  if(!user)return {ok:false as const,status:401}
  if((!user.approved||user.account_blocked)&&!user.isOwner)return {ok:false as const,status:403}
  const db=await createClient()
  signal?.throwIfAborted()
  const isAdmin=adminRole==="effective"?user.isAdmin||user.isOwner:user.realIsAdmin||user.isOwner
  if(isAdmin)return {ok:true as const,db,user}
  const {data,error}=await requestSignedReport(()=>db.rpc('upt_my_portal_assignments'),4_500,signal)
  if(error)return {ok:false as const,status:503}
  if(!Array.isArray(data)||data.some(row=>!row||typeof row!=='object'||
   !PORTALS.some(portal=>portal===row.portal)||typeof row.role!=='string'||typeof row.approved!=='boolean'||
   (row.revoked_at!==null&&typeof row.revoked_at!=='string')))
   return {ok:false as const,status:503}
  if(!canOpenPortal('administration',data as PortalAssignment[],{approved:user.approved,blocked:Boolean(user.account_blocked)}))return {ok:false as const,status:403}
  return {ok:true as const,db,user}
 }catch{return {ok:false as const,status:503}}
}
