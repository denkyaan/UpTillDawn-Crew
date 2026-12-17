// Independent source-equivalent routes: portal switch, public Facebook
// event metadata, and approved-account Geoapify address suggestions.
// Always use the signed Supabase SSR session in native-main-reads.ts, no
// browser-selected roles, service-role key, cross-origin redirects or Next.
import {serializeCookieHeader} from "@supabase/ssr"
import type {SupabaseClient} from "@supabase/supabase-js"
import {resolveVisiblePortals,userVisiblePortals,type Portal} from "../../../lib/portal-access.ts"
import {withRequestDeadline} from "../../../lib/request-deadline.ts"
import {fetchFacebookEventInfo} from "../../../lib/facebook-event.ts"
import {parseGeoapifySuggestions,unavailableGeoapifySuggestions} from "../../../lib/geoapify-suggestions.ts"
export {normalizeGeoapifyRow} from "../../../lib/geoapify-suggestions.ts"
import {readBoundedUpstreamJson} from "./native-bounded-upstream.ts"
import {searchBelgianAddresses} from "./native-belgian-address.ts"
import type {VerifiedIdentity} from "../shared/identity.ts"

const destinations:Record<Portal,string>={
 events:"/",promotion:"/portals/promotion",administration:"/portals/administration"
}
const redirect=(to:string)=>new Response(null,{status:307,headers:{
 Location:to,"Cache-Control":"private, no-store"
}})
const forbidden=()=>Response.json({error:"Geen toegang."},{status:403})

export async function nativePortalSwitchResponse(
 db:SupabaseClient,identity:VerifiedIdentity,request:Request,portal:string
):Promise<Response>{
 if(request.signal.aborted||!Object.hasOwn(destinations,portal))return redirect("/portals")
 const target=portal as Portal
 // Permanent access never needs a delegation lookup. Preview roles do not
 // affect either permanent access or the signed assignment read.
 const portalIdentity={
  approved:identity.approved,blocked:identity.account_blocked,
  isOwner:identity.is_owner,
  realIsAdmin:identity.role==="admin",
  role:identity.role
 }
 const allowed=userVisiblePortals([],portalIdentity).includes(target)||
  (await resolveVisiblePortals(()=>withRequestDeadline(4000,signal=>
   db.rpc("upt_my_portal_assignments").retry(false).abortSignal(signal),request.signal
  ),portalIdentity)).includes(target)
 if(!allowed||request.signal.aborted)return redirect("/portals")
 const response=redirect(destinations[target])
 response.headers.append("Set-Cookie",serializeCookieHeader("uptilldawn-last-portal",portal,{
  path:"/",httpOnly:true,sameSite:"lax",
  secure:new URL(request.url).protocol==="https:",maxAge:60*60*24*90
 }))
 return response
}

/** The original Facebook GET is an Admin-only extraction. Its actual
 * Facebook URL parser has a fixed HTTPS domain allowlist and capped body. */
export async function nativeFacebookEventResponse(
 db:SupabaseClient,identity:VerifiedIdentity,request:Request
):Promise<Response>{
 const [approval,permission]=await Promise.all([
  db.rpc("upt_is_approved"),
  db.rpc("upt_is_admin",{uid:identity.id})
 ])
 if(approval.error||permission.error||approval.data!==true||permission.data!==true)
  return forbidden()
 const url=new URL(request.url).searchParams.get("url")?.trim()||""
 try{return Response.json({event:await fetchFacebookEventInfo(url)})}
 catch(error){return Response.json({
  error:error instanceof Error?error.message:"Facebook-evenement kon niet worden geïmporteerd."
 },{status:422})}
}

const result=(body:unknown,status=200,headers?:HeadersInit)=>
 Response.json(body,{status,headers:{"Cache-Control":"no-store",...headers}})
async function providerResponse(url:string){
 const response=await fetch(url,{headers:{Accept:"application/json"},
  cache:"no-store",signal:AbortSignal.timeout(8000)})
 if(!response.ok)throw Error(unavailableGeoapifySuggestions)
 // Never buffer a huge/malformed provider response in Worker memory.
 const data=await readBoundedUpstreamJson(response,256*1024)
 const results=parseGeoapifySuggestions(data,6)
 if(results===null)throw Error(unavailableGeoapifySuggestions)
 return results
}
export async function nativeGeoapifyAutocompleteResponse(
 db:SupabaseClient,request:Request,keySource:string|(()=>Promise<string>),keylessBelgian=false
):Promise<Response>{
 // Validate approved identity and input before calling the per-user limiter or provider.
 const {data:approved,error:approvalError}=await db.rpc("upt_is_approved")
 if(approvalError||(approved!==false&&approved!==true))return result({error:"Locatiezoeker tijdelijk niet beschikbaar."},503)
 if(approved===false)return result({error:"Geen toegang."},403)
 const u=new URL(request.url)
 const query=(u.searchParams.get("q")||"").trim()
 const lang=(u.searchParams.get("lang")||"nl").slice(0,2).toLowerCase()
 if(query.length<2)return result({results:[]})
 if(query.length>200)return result({error:"Zoekopdracht is te lang."},400)
 const {data:rate,error:rateError}=await db.rpc("upt_geoapify_rate_limit")
 const throttle=rate as {allowed?:unknown;retry_after?:unknown}|null
 if(rateError||(throttle?.allowed!==true&&throttle?.allowed!==false))return result({error:"Locatiezoeker tijdelijk niet beschikbaar."},503)
 if(throttle.allowed===false){
  const seconds=throttle.retry_after
  const retryAfter=typeof seconds==="number"&&Number.isSafeInteger(seconds)&&seconds>0?seconds:60
  return result({error:"Te veel locatiezoekopdrachten. Probeer over enkele seconden opnieuw."},429,{"Retry-After":String(retryAfter)})
 }
 let key:string
 try{key=typeof keySource==="string"?keySource:await keySource()}
 catch{return result({error:"Locatiezoeker tijdelijk niet beschikbaar."},503)}
 if(!key.trim()){
  if(!keylessBelgian)return result({error:"Locatiezoeker is nog niet geconfigureerd.",code:"lookup_unconfigured"},503)
  try{return result({results:await searchBelgianAddresses(query,request.signal),source:"ngi-be"})}
  catch{return result({error:"Locaties konden niet worden opgezocht."},502)}
 }
 const params=new URLSearchParams({
  text:query,format:"json",limit:"6",
  lang:["nl","fr","en","de"].includes(lang)?lang:"nl",
  apiKey:key
 })
 try{return result({results:await providerResponse(
  "https://api.geoapify.com/v1/geocode/autocomplete?"+params
 )})}catch(error){
  return result({error:error instanceof Error?error.message:
   "Locaties konden niet worden opgezocht."},502)
 }
}
