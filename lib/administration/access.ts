import "server-only"
import {getCurrentUser} from "@/lib/actions/auth"
import {createClient} from "@/lib/supabase/crew-server"
import {requestSignedReport} from "./signed-report-read.ts"
import {requestHasSameOrigin} from "@/lib/request-origin"

/** Resolve permissions from the database on every request, including revoked assignments. */
export async function administrationAccess(signal?:AbortSignal){
 try{
  const user=await getCurrentUser()
  if(!user)return {ok:false as const,status:401}
  const db=await createClient()
  const {data,error}=await requestSignedReport(()=>db.rpc("upt_can_manage_administration"),4_500,signal)
  if(error)return {ok:false as const,status:503}
  if(data!==true)return {ok:false as const,status:403}
  return {ok:true as const,db,user}
 }catch{return {ok:false as const,status:503}}
}

/** Browser mutations must originate from this application. */
export function sameOrigin(request:Request):boolean{
 return requestHasSameOrigin(request)
}
