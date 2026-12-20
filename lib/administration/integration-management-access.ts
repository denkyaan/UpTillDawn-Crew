import "server-only"
import {cache} from "react"
import {administrationPageAccess} from "@/lib/administration/page-access"
import {withRequestDeadline} from "../request-deadline.ts"
import {requestSignedReport,type SignedReportQuery} from "./signed-report-read.ts"

/**
 * Business integration ownership belongs to the designated organizational Head
 * and approved Administration staff. Being a Maker/technical Owner alone does
 * not grant access to bank, payment or signing credentials.
 */
// React request-local caching deduplicates permission RPCs across Banking,
// integration cards and the same SSR request. Never cache across users.
export const integrationManagementAccess=cache(async function integrationManagementAccess(){
 try{
  return await withRequestDeadline(7000,async signal=>{
   const access=await administrationPageAccess("real",signal)
   signal.throwIfAborted()
   if(!access.ok)return access
   const invoke=access.db.rpc.bind(access.db) as unknown as (name:string)=>SignedReportQuery
   const {data,error}=await requestSignedReport(()=>invoke("upt_can_manage_integrations"),4_500,signal)
   if(error!==null||typeof data!=="boolean")return {ok:false as const,status:503}
   if(data!==true)return {ok:false as const,status:403}
   return access
  })
 }catch{return {ok:false as const,status:503}}
})
