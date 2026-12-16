import 'server-only'
import {getCurrentUser} from '@/lib/actions/auth'
import {createClient} from '@/lib/supabase/crew-server'
import {canOpenPortal,PORTALS,type PortalAssignment} from '@/lib/portal-access'

/** Resolve current grants using the signed role RPC. The default is the
 * permanent-role check used by API entry points. Effective mode is only for
 * Office screens and matching actions that already required that mode; it
 * does not grant writes or bypass the outer portal layout and database ACL. */
export async function administrationPageAccess(adminRole:"real"|"effective"="real"){
 try{
  const user=await getCurrentUser()
  if(!user)return {ok:false as const,status:401}
  if((!user.approved||user.account_blocked)&&!user.isOwner)return {ok:false as const,status:403}
  const db=await createClient()
  const isAdmin=adminRole==="effective"?user.isAdmin||user.isOwner:user.realIsAdmin||user.isOwner
  if(isAdmin)return {ok:true as const,db,user}
  const {data,error}=await db.rpc('upt_my_portal_assignments')
  if(error)return {ok:false as const,status:503}
  if(!Array.isArray(data)||data.some(row=>!row||typeof row!=='object'||
   !PORTALS.some(portal=>portal===row.portal)||typeof row.role!=='string'||typeof row.approved!=='boolean'||
   (row.revoked_at!==null&&typeof row.revoked_at!=='string')))
   return {ok:false as const,status:503}
  if(!canOpenPortal('administration',data as PortalAssignment[],{approved:user.approved,blocked:Boolean(user.account_blocked)}))return {ok:false as const,status:403}
  return {ok:true as const,db,user}
 }catch{return {ok:false as const,status:503}}
}
