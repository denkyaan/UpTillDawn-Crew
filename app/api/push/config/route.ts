import {withRequestDeadline} from "@/lib/request-deadline"
import { createClient } from "@/lib/supabase/crew-server"
import { getCurrentUser } from "@/lib/actions/auth"
import {confirmedPushConfig} from "@/lib/push-config-read"

export const dynamic="force-dynamic"

export async function GET(request:Request){
  let user:Awaited<ReturnType<typeof getCurrentUser>>
  try{user=await withRequestDeadline(4500,()=>getCurrentUser(),request.signal)}catch{
    return Response.json({error:"Aanmelden is tijdelijk niet beschikbaar."},{status:503,headers:{"Cache-Control":"no-store"}})
  }
  if(!user)return Response.json({error:"Aanmelden vereist."},{status:401})
  const s=await createClient()

  return confirmedPushConfig(()=>s.rpc("upt_push_public_key"),()=>s.rpc("upt_notification_badge_count"),request.signal)
}
