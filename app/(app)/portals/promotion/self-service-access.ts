import {getCurrentUser} from '@/lib/actions/auth'
import {createClient} from '@/lib/supabase/crew-server'
import {canOpenPortal} from '@/lib/portal-access'
import {currentPortalAssignments} from '@/lib/portal-access-server'

export async function promotionSelfServiceAccess(){
 const user=await getCurrentUser()
 if(!user?.approved||user.account_blocked)return {ok:false,unavailable:false} as const
 if(!user.isOwner&&!user.realIsAdmin){
  const {data,error}=await currentPortalAssignments()
  if(error)return {ok:false,unavailable:true} as const
  if(!canOpenPortal('promotion',data,{approved:true,blocked:false}))
   return {ok:false,unavailable:false} as const
 }
 return {ok:true,db:await createClient(),user} as const
}
