import {getCurrentUser} from '@/lib/actions/auth'
import {createClient} from '@/lib/supabase/crew-server'
import {canOpenPortal,type PortalAssignment} from '@/lib/portal-access'

export async function promotionSelfServiceAccess(){
 const user=await getCurrentUser()
 if(!user?.approved||user.account_blocked)return {ok:false,unavailable:false} as const
 const db=await createClient()
 if(!user.isOwner&&!user.realIsAdmin){
  const {data,error}=await db.rpc('upt_my_portal_assignments')
  if(error)return {ok:false,unavailable:true} as const
  if(!canOpenPortal('promotion',(data??[]) as PortalAssignment[],{approved:true,blocked:false}))
   return {ok:false,unavailable:false} as const
 }
 return {ok:true,db,user} as const
}
