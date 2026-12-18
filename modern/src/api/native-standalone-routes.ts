// Independent source-equivalent routes: portal switch, public Facebook
// event metadata, and approved-account Geoapify address suggestions.
// Always use the signed Supabase SSR session in native-main-reads.ts, no
// browser-selected roles, service-role key, cross-origin redirects or Next.
import {parseCookieHeader,serializeCookieHeader} from "@supabase/ssr"
import type {SupabaseClient} from "@supabase/supabase-js"
import {resolveVisiblePortals,userVisiblePortals,type Portal} from "../../../lib/portal-access.ts"
import {addressLookupDeadlineMs,readAddressLookup} from "../../../lib/address-lookup-deadline.ts"
import {LANGUAGE_STORAGE_KEY,parseAcceptLanguage,parseUiLocale} from "../../../lib/locale-preferences.ts"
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

const switchUnavailableCopy={
 nl:["Portaal tijdelijk niet bereikbaar","Je aanmelding is niet beëindigd. Probeer hetzelfde portaal opnieuw te openen.","Opnieuw proberen"],
 fr:["Portail temporairement indisponible","Votre session n’a pas été fermée. Réessayez d’ouvrir le même portail.","Réessayer"],
 en:["Portal temporarily unavailable","You have not been signed out. Try opening the same portal again.","Try again"],
 de:["Portal vorübergehend nicht verfügbar","Du wurdest nicht abgemeldet. Versuche, dasselbe Portal erneut zu öffnen.","Erneut versuchen"],
} as const
export function portalSwitchUnavailable(request:Request,portal:string):Response{
 if(request.signal.aborted||!Object.hasOwn(destinations,portal))return redirect("/portals")
 const stored=parseCookieHeader(request.headers.get("cookie")??"")
  .find(item=>item.name===LANGUAGE_STORAGE_KEY)?.value
 const locale=parseUiLocale(stored)??parseAcceptLanguage(request.headers.get("accept-language"))??"nl"
 const [title,message,retry]=switchUnavailableCopy[locale]
 // Only fixed translations and known portal names enter this document.
 return new Response(`<!doctype html><html lang="${locale}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light dark"><title>${title}</title><style>body{font:1rem/1.5 system-ui;margin:0}main{max-width:34rem;margin:10vh auto;padding:1.5rem}a{display:inline-block;padding:.65rem .9rem;border:1px solid;border-radius:.5rem}</style></head><body><main><h1>${title}</h1><p>${message}</p><a href="/portals/switch/${portal}">${retry}</a></main></body></html>`,{
  status:503,headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"private, no-store",
   "Content-Security-Policy":"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'"}
 })
}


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
 const permanent=userVisiblePortals([],portalIdentity).includes(target)
 if(!permanent){
  if(!identity.approved||identity.account_blocked)return redirect("/portals")
  try{
   const result=await withRequestDeadline(4000,signal=>
    db.rpc("upt_my_portal_assignments").retry(false).abortSignal(signal),request.signal)
   if(result.error||!Array.isArray(result.data))return portalSwitchUnavailable(request,portal)
   if(!(await resolveVisiblePortals(()=>Promise.resolve(result),portalIdentity)).includes(target))
    return redirect("/portals")
  }catch{return portalSwitchUnavailable(request,portal)}
 }
 if(request.signal.aborted)return redirect("/portals")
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
 const unavailable=()=>Response.json({
  error:"Facebook-import tijdelijk niet beschikbaar. Probeer opnieuw."
 },{status:503,headers:{"Cache-Control":"no-store"}})
 try{
  return await withRequestDeadline(9_000,async signal=>{
   const [approval,permission]=await withRequestDeadline(4_000,attempt=>Promise.all([
    db.rpc("upt_is_approved").retry(false).abortSignal(attempt),
    db.rpc("upt_is_admin",{uid:identity.id}).retry(false).abortSignal(attempt)
   ]),signal)
   signal.throwIfAborted()
   if(approval.error||permission.error||typeof approval.data!=="boolean"||
      typeof permission.data!=="boolean")return unavailable()
   if(!approval.data||!permission.data)return forbidden()
   const url=new URL(request.url).searchParams.get("url")?.trim()||""
   try{return Response.json({event:await fetchFacebookEventInfo(url,signal)})}
   catch(error){
    signal.throwIfAborted()
    return Response.json({
     error:error instanceof Error?error.message:"Facebook-evenement kon niet worden geïmporteerd."
    },{status:422})
   }
  },request.signal)
 }catch{return unavailable()}
}

const result=(body:unknown,status=200,headers?:HeadersInit)=>
 Response.json(body,{status,headers:{"Cache-Control":"no-store",...headers}})
async function providerResponse(url:string,signal:AbortSignal){
 const response=await fetch(url,{headers:{Accept:"application/json"},
  cache:"no-store",redirect:"manual",signal})
 if(!response.ok)throw Error(unavailableGeoapifySuggestions)
 const data=await readBoundedUpstreamJson(response,256*1024,signal)
 const results=parseGeoapifySuggestions(data,6)
 if(results===null)throw Error(unavailableGeoapifySuggestions)
 return results
}
const lookupUnavailable=()=>result({error:"Locatiezoeker tijdelijk niet beschikbaar."},503)
export async function nativeGeoapifyAutocompleteResponse(
 db:SupabaseClient,request:Request,keySource:string|(()=>Promise<string>),keylessBelgian=false
):Promise<Response>{
 try{return await withRequestDeadline(addressLookupDeadlineMs,signal=>
  lookupAddress(db,request,keySource,keylessBelgian,signal),request.signal)}
 catch{return lookupUnavailable()}
}

async function lookupAddress(
 db:SupabaseClient,request:Request,keySource:string|(()=>Promise<string>),keylessBelgian:boolean,signal:AbortSignal
):Promise<Response>{
 // Validate approved identity and input before calling the per-user limiter or provider.
 const {data:approved,error:approvalError}=await readAddressLookup(signal,attempt=>
  db.rpc("upt_is_approved").retry(false).abortSignal(attempt))
 if(approvalError||(approved!==false&&approved!==true))return result({error:"Locatiezoeker tijdelijk niet beschikbaar."},503)
 if(approved===false)return result({error:"Geen toegang."},403)
 const u=new URL(request.url)
 const query=(u.searchParams.get("q")||"").trim()
 const lang=(u.searchParams.get("lang")||"nl").slice(0,2).toLowerCase()
 if(query.length<2)return result({results:[]})
 if(query.length>200)return result({error:"Zoekopdracht is te lang."},400)
 const {data:rate,error:rateError}=await readAddressLookup(signal,attempt=>
  db.rpc("upt_geoapify_rate_limit").retry(false).abortSignal(attempt))
 const throttle=rate as {allowed?:unknown;retry_after?:unknown}|null
 if(rateError||(throttle?.allowed!==true&&throttle?.allowed!==false))return result({error:"Locatiezoeker tijdelijk niet beschikbaar."},503)
 if(throttle.allowed===false){
  const seconds=throttle.retry_after
  const retryAfter=typeof seconds==="number"&&Number.isSafeInteger(seconds)&&seconds>0?seconds:60
  return result({error:"Te veel locatiezoekopdrachten. Probeer over enkele seconden opnieuw."},429,{"Retry-After":String(retryAfter)})
 }
 let key:string
 try{key=typeof keySource==="string"?keySource:await withRequestDeadline(1_500,keySource,signal)}
 catch{return result({error:"Locatiezoeker tijdelijk niet beschikbaar."},503)}
 if(!key.trim()){
  if(!keylessBelgian)return result({error:"Locatiezoeker is nog niet geconfigureerd.",code:"lookup_unconfigured"},503)
  try{return result({results:await withRequestDeadline(5_000,attempt=>searchBelgianAddresses(query,attempt),signal),source:"ngi-be"})}
  catch{return result({error:"Locaties konden niet worden opgezocht."},502)}
 }
 const params=new URLSearchParams({
  text:query,format:"json",limit:"6",
  lang:["nl","fr","en","de"].includes(lang)?lang:"nl",
  apiKey:key
 })
 try{return result({results:await withRequestDeadline(5_000,attempt=>providerResponse(
  "https://api.geoapify.com/v1/geocode/autocomplete?"+params,attempt
 ),signal)})}catch{
  return result({error:unavailableGeoapifySuggestions},502)
 }
}
