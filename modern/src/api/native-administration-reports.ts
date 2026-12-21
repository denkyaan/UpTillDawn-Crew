// Read-only Administration provider snapshots; exact legacy Main DTOs.
// The original signed Supabase session and permission RPC are verified once
// per request, before any RLS-protected table is queried.
import {withRequestDeadline} from "../../../lib/request-deadline.ts"
import type {SupabaseClient} from "@supabase/supabase-js"
import {eventPayRecordedCoverage,reportProviderTransactions} from "../../../lib/administration/provider-transaction-report.ts"
import {readProviderMappingSnapshot} from "../../../lib/administration/provider-mapping-snapshot.ts"
import {readProviderTransactionSnapshot} from "../../../lib/administration/provider-transaction-snapshot.ts"
import {salesReconciliationCsv,salesReconciliationExceptionsCsv} from "../../../lib/administration/sales-reconciliation-report.ts"

export type AdminReportKind="provider-mappings"|"provider-transactions"
const reply=(payload:unknown,status=200)=>Response.json(payload,{status,headers:{
 "Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"
}})
const csv=(value:string,filename:string)=>new Response(value,{status:200,headers:{
 "Content-Type":"text/csv; charset=utf-8",
 "Content-Disposition":'attachment; filename="'+filename+'"',
 "Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"
}})

/** No service role, provider credential, mutation, Next Worker or result cache. */
export async function administrationReportResponse(
 db:SupabaseClient,kind:AdminReportKind,requestUrl:string,requestSignal?:AbortSignal
):Promise<Response>{
 try{
  const {data:allowed,error:permissionError}=await withRequestDeadline(5000,signal=>{
   const query=db.rpc("upt_can_manage_administration")
   const once=query.retry?.(false)??query
   return once.abortSignal?.(signal)??once
  },requestSignal)
  if(permissionError)return reply({error:"access_denied"},503)
  if(allowed!==true)return reply({error:"access_denied"},403)
 }catch{return reply({error:"access_denied"},503)}
 try{
  if(kind==="provider-mappings"){
   const mappings=await readProviderMappingSnapshot(db,{signal:requestSignal})
   return mappings===null?reply({error:"mapping_read_failed"},503):reply({mappings,canActivate:true})
  }
  const formats=new URL(requestUrl).searchParams.getAll("export")
  const [format]=formats
  if(formats.length>1||(format!==undefined&&format!=="net"&&format!=="exceptions"))
   return reply({error:"invalid_export"},400)
  const data=await readProviderTransactionSnapshot(db,{signal:requestSignal})
  if(!data)return reply({error:"reconciliation_unavailable_or_too_large"},503)
  let report:ReturnType<typeof reportProviderTransactions>
  try{
   report=reportProviderTransactions(data)
   if(!format)return reply({report,transactionCount:data.length,eventPayRecordedCoverage:eventPayRecordedCoverage(data)})
  }catch{return reply({error:"invalid_reconciliation_data"},503)}
  return format==="net"
   ?csv(salesReconciliationCsv(report),"provider-sales-reconciliation.csv")
   :csv(salesReconciliationExceptionsCsv(report),"provider-sales-exceptions.csv")
 }catch{return reply({error:kind==="provider-mappings"?"mapping_read_failed":"reconciliation_unavailable_or_too_large"},503)}
}
