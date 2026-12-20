import {supabase} from "./supabase"
import {MIGRATION_WRITES_ENABLED} from "./operational-writes"
import {validWeeztixBarcode,type ScanResult} from "../shared/weeztix-scan"

import {withRequestDeadline} from "../../../lib/request-deadline.ts"
import {readWeeztixScanReceipt} from "../../../lib/weeztix-scan-receipt.ts"

const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
export const CANDIDATE_TICKET_SCANNING_ENABLED=
 MIGRATION_WRITES_ENABLED&&import.meta.env.VITE_MIGRATION_SCANNING_ENABLED==="true"
export async function scanOwnWeeztixTicket(input:{
 eventId:string;workplaceId:string;barcode:string
}):Promise<ScanResult>{
 // The ticket is consumed by the provider on confirmation, so never queue
 // it for offline replay or retry after an ambiguous network response.
 if(!CANDIDATE_TICKET_SCANNING_ENABLED)throw Error("ticket_scanner_not_released")
 if(!navigator.onLine)throw Error("ticket_scanning_requires_online")
 if(!uuid.test(input.eventId)||!uuid.test(input.workplaceId)||
   !validWeeztixBarcode(input.barcode))throw Error("invalid_ticket")
 const {data:{session},error}=await withRequestDeadline(3500,()=>supabase().auth.getSession())
 if(error||!session?.access_token)throw Error("authentication_required")
 return withRequestDeadline(12000,async signal=>{
  const response=await fetch("/api/v1/tickets/weeztix/scan",{
   method:"POST",mode:"same-origin",credentials:"omit",
   headers:{Authorization:"Bearer "+session.access_token,
    Accept:"application/json","Content-Type":"application/json"},
   body:JSON.stringify(input),cache:"no-store",redirect:"error",
   referrerPolicy:"no-referrer",signal
  })
  return await readWeeztixScanReceipt(response,signal)
 })
}
