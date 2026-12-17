import { createClient } from "@/lib/supabase/crew-server"
import { getCurrentUser } from "@/lib/actions/auth"
import {confirmedPushConfig} from "@/lib/push-config-read"

export const dynamic="force-dynamic"

export async function GET(request:Request){
  const user=await getCurrentUser()
  if(!user)return Response.json({error:"Aanmelden vereist."},{status:401})
  const s=await createClient()

  return confirmedPushConfig(()=>s.rpc("upt_push_public_key"),()=>s.rpc("upt_notification_badge_count"),request.signal)
}
