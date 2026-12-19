import "server-only"
import {getCurrentUser} from "@/lib/actions/auth"
import {createClient} from "@/lib/supabase/crew-server"
import {withRequestDeadline} from "../request-deadline.ts"
import {requestSignedReport} from "./signed-report-read.ts"
import {requestHasSameOrigin} from "@/lib/request-origin"

/** Resolve permissions from the database on every request, including revoked assignments. */
export async function administrationAccess(signal?:AbortSignal){
 return withRequestDeadline(6500,async attempt=>{
  const user=await getCurrentUser()
  attempt.throwIfAborted()
  if(!user)return {ok:false as const,status:401}
  const db=await createClient()
  attempt.throwIfAborted()
  const {data,error}=await requestSignedReport(()=>db.rpc("upt_can_manage_administration"),4_500,attempt)
  attempt.throwIfAborted()
  if(error||typeof data!=="boolean")return {ok:false as const,status:503}
  if(!data)return {ok:false as const,status:403}
  return {ok:true as const,db,user}
 },signal).catch(()=>({ok:false as const,status:503}))
}

/** Browser mutations must originate from this application. */
export function sameOrigin(request:Request):boolean{
 return requestHasSameOrigin(request)
}
