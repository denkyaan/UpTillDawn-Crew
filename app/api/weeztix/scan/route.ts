import {NextResponse} from "next/server"
import {getCurrentUser} from "@/lib/actions/auth"
import {createClient} from "@/lib/supabase/crew-server"
import {withRequestDeadline} from "@/lib/request-deadline"
import {readStrictJson} from "@/lib/strict-json-body"
import {requestHasSameOrigin} from "@/lib/request-origin"
import {isEntranceWorkplace,validWeeztixBarcode} from "@/lib/weeztix-scanner"
import {getScopedWeeztixConnection} from "@/lib/administration/integration-store"
import {resolveManagedWeeztixAccessToken} from "@/lib/administration/weeztix-refresh"

export const dynamic="force-dynamic"
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i
const fail=(code:string,status:number)=>NextResponse.json({ok:false,code},{status,headers:{"Cache-Control":"no-store"}})

/**
 * Online Weeztix admission is authoritative: a QR decode alone never grants entrance.
 * UpTillDawn only exposes a single operator-approved event at a time. Provider credentials
 * MUST be restricted by Weeztix event permissions where possible; the scan API does not
 * return an event GUID, so this cannot certify arbitrary cross-event ticket ownership.
 */
export async function POST(request:Request){
 if(!requestHasSameOrigin(request))return fail("forbidden",403)
 if(!request.headers.get("content-type")?.toLowerCase().startsWith("application/json"))return fail("invalid_request",415)
 try{return await scanForOperator(request)}
 catch{return fail("authorization_unavailable",503)}
}

async function scanForOperator(request:Request){
 const user=await getCurrentUser()
 if(!user)return fail("unauthorized",401)
 if(!user.approved||user.account_blocked)return fail("forbidden",403)
 let input:unknown
 try{input=await readStrictJson(request,1024,{signal:request.signal,timeoutMs:3500})}
 catch(error){
  if(request.signal.aborted)return fail("invalid_request",400)
  const reason=error instanceof Error?error.message:""
  return fail("invalid_request",reason==="invalid_json"||reason==="too_large"?422:400)
 }
 if(request.signal.aborted)return fail("invalid_request",400)
 if(!input||typeof input!=="object"||Array.isArray(input))return fail("invalid_request",422)
 const raw=input as Record<string,unknown>
 const eventId=raw.eventId,workplaceId=raw.workplaceId,barcode=raw.barcode
 if(typeof eventId!=="string"||!uuid.test(eventId)||typeof workplaceId!=="string"||!uuid.test(workplaceId)||!validWeeztixBarcode(barcode))return fail("invalid_request",422)
 const db=await createClient()
 const {data:workplace,error:workplaceError}=await db.from("workplaces").select("id,event_id,name,is_active").eq("id",workplaceId).eq("event_id",eventId).maybeSingle()
 if(workplaceError)return fail("authorization_unavailable",503)
 if(!workplace||!workplace.is_active||!isEntranceWorkplace(workplace.name))return fail("forbidden",403)
 const {data:event,error:eventError}=await db.from("events").select("id,status").eq("id",eventId).maybeSingle()
 if(eventError)return fail("authorization_unavailable",503)
 if(!event||event.status==="archived")return fail("forbidden",403)
 const isAdmin=Boolean(user.isAdmin||user.realIsAdmin||user.isOwner)
 if(!isAdmin){
  const [{data:shift,error:shiftError},{data:responsible,error:responsibleError}]=await Promise.all([
   db.from("shifts").select("id").eq("user_id",user.id).eq("event_id",eventId).eq("workplace_id",workplaceId).neq("status","cancelled").neq("response_status","declined").limit(1),
   db.from("responsible_assignments").select("workplace_id").eq("user_id",user.id).eq("event_id",eventId).eq("workplace_id",workplaceId).limit(1),
  ])
  if(shiftError||responsibleError)return fail("authorization_unavailable",503)
  if(!shift?.length&&!responsible?.length)return fail("forbidden",403)
 }
 // App-managed connections are now usable by assigned entrance staff.
 // Never fall back to an older Worker token when a managed connection exists
 // but is disabled or configured for another event.
 let accessToken:string|undefined
 let managed
 try{managed=await getScopedWeeztixConnection(db,eventId,workplaceId)}
 catch{return fail("authorization_unavailable",503)}
 if(managed){
  if(managed.config.WEEZTIX_SCANNING_ENABLED!=="true"||
     managed.config.WEEZTIX_ACTIVE_EVENT_ID!==eventId)return fail("not_configured",503)
  try{
   const resolved=await resolveManagedWeeztixAccessToken(db,eventId,workplaceId,managed,request.signal)
   if(!resolved.token)return fail(resolved.reason||"provider_auth_expired",503)
   accessToken=resolved.token
  }catch{return fail("provider_unavailable",503)}
 }else{
  // Backwards compatibility for deployments still configured with Worker-only
  // settings. This path requires the same explicit enable flag and event scope.
  if(process.env.WEEZTIX_SCANNING_ENABLED!=="true"||
     process.env.WEEZTIX_ACTIVE_EVENT_ID!==eventId||
     !process.env.WEEZTIX_ACCESS_TOKEN)return fail("not_configured",503)
  accessToken=process.env.WEEZTIX_ACCESS_TOKEN
 }
 let response:Response
 try{
  response=await withRequestDeadline(8500,async signal=>{
   const receipt=await fetch("https://api.weeztix.com/order/scanbarcode/"+encodeURIComponent(barcode),{
    method:"POST",
    headers:{Authorization:"Bearer "+accessToken,Accept:"application/json"},
    redirect:"error",cache:"no-store",signal,
   })
   // The HTTP status is the receipt; the body is never used.
   void receipt.body?.cancel().catch(()=>{})
   return receipt
  },request.signal)
 }catch{return fail("provider_unavailable",503)}
 if(response.status===204)return NextResponse.json({ok:true,code:"admitted"},{headers:{"Cache-Control":"no-store"}})
 if(response.status===400)return fail("provider_rejected",409)
 if(response.status===403)return fail("provider_denied",403)
 if(response.status===404)return fail("ticket_not_found",404)
 if(response.status===401)return fail("provider_auth_expired",503)
 if(response.status===429)return fail("provider_busy",503)
 return fail("provider_unavailable",503)
}
