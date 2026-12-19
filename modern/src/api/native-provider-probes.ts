// Native Worker version of the original read-only provider probes.
// Does not access legacy environment or the Next server.
import {validAccountAccess} from "../../../lib/administration/provider-account-access.ts"

import {discardProviderProbeBody,fetchProviderProbe as safeFetch,readProviderProbeMetadata as safeMetadata,withProviderProbe} from "../../../lib/administration/provider-probe-response.ts"

/**
 * Read-only provider diagnostics: Billit sandbox metadata and Ponto bank-account
 * authorization (without returning banking data). No money movement, invoice
 * transmission or signing; no secret or provider response body leaves this module.
 */
export type ConnectionProvider="sumup"|"documenso"|"banking"|"peppol"
export type ConnectionState="not_configured"|"connected"|"unauthorized"|"unavailable"|"needs_account_access"

function basicAuthentication(id:string,secret:string){
 const bytes=new TextEncoder().encode(id+":"+secret)
 let ascii=""
 for(const byte of bytes)ascii+=String.fromCharCode(byte)
 return btoa(ascii)
}
function configured(v:string|undefined){return typeof v==="string"&&v.trim().length>0}

function result(response:Response|null):ConnectionState{
 if(!response)return "unavailable"
 discardProviderProbeBody(response)
 if(response.status===401||response.status===403)return "unauthorized"
 if(response.ok)return "connected"
 return "unavailable"
}

function safeDocumensoOrigin(raw:string):string|null{
 try{
  const url=new URL(raw)
  if(url.protocol!=="https:"||url.username||url.password||url.search||url.hash||url.pathname!=="/")return null
  const hostname=url.hostname.toLowerCase()
  if(hostname==="localhost"||hostname.endsWith(".local")||hostname.endsWith(".localhost")||hostname==="[::1]"||hostname==="[::]")return null
  const octets=hostname.split(".").map(Number)
  if(octets.length===4&&octets.every(n=>Number.isInteger(n)&&n>=0&&n<=255)){
   const [a,b]=octets
   if(a===0||a===10||a===127||a===169&&b===254||a===172&&b>=16&&b<=31||a===192&&b===168||a>=224)return null
  }
  return url.origin
 }catch{return null}
}

/** Ponto AIS token never leaves the server. A key alone is not bank consent. */
export async function pontoAccessToken(env:Record<string,string|undefined>,parent?:AbortSignal):Promise<{state:ConnectionState;token:string|null}>{
 return withProviderProbe<{state:ConnectionState;token:string|null}>(async signal=>{
  const id=env.PONTO_CLIENT_ID,secret=env.PONTO_CLIENT_SECRET
  if(!configured(id)||!configured(secret))return {state:"not_configured",token:null}
  // Ponto client-credentials grant is an authentication probe, not bank
  // authorization, consent, transaction retrieval or payment initiation.
  const response=await safeFetch("https://api.myponto.com/oauth2/token",{
   method:"POST",
   headers:{"Content-Type":"application/x-www-form-urlencoded","Accept":"application/json","Authorization":"Basic "+basicAuthentication(id!,secret!)},
   body:"grant_type=client_credentials"
  },signal)
  if(!response)return {state:"unavailable",token:null}
  if(response.status===401||response.status===403){discardProviderProbeBody(response);return {state:"unauthorized",token:null}}
  if(!response.ok){discardProviderProbeBody(response);return {state:"unavailable",token:null}}
  // A 2xx without an access token would not prove successful authentication.
  const json=await safeMetadata(response,16384,signal)
  if(!json||typeof json!=="object"||!("access_token" in json)||
     typeof json.access_token!=="string"||json.access_token.length<11||
     json.access_token.length>4096||/[\u0000-\u001f\u007f]/.test(json.access_token)||
     !("scope" in json)||typeof json.scope!=="string"||
     !json.scope.split(" ").includes("ai"))return {state:"unavailable",token:null}

  return {state:"connected",token:json.access_token}
 },parent).catch(()=>({state:"unavailable",token:null}))
}

/** Whitelisted, bounded read-only Ponto API access. Never follows provider URLs. */
export async function pontoReadOnlyJson(path:string,token:string,maxBytes=262144,parent?:AbortSignal):Promise<unknown>{
 if(!token||token.length>4096||!Number.isSafeInteger(maxBytes)||maxBytes<1024||maxBytes>262144)
  throw Error("ponto_read_denied")
 const url=new URL(path,"https://api.myponto.com")
 const account=/^\/accounts\/[0-9a-f-]{36}\/transactions$/i
 if(url.origin!=="https://api.myponto.com"||
    !(url.pathname==="/accounts"||account.test(url.pathname))||
    [...url.searchParams.keys()].some(key=>!["page[limit]","page[after]"].includes(key))||
    !/^(?:[1-9]|[1-9][0-9]|100)$/.test(url.searchParams.get("page[limit]")??"")||
    (url.searchParams.has("page[after]")&&!/^[0-9a-f-]{36}$/i.test(url.searchParams.get("page[after]")??"")))
  throw Error("ponto_read_denied")
 return withProviderProbe<unknown>(async signal=>{
  const result=await safeFetch(url.toString(),{
   method:"GET",headers:{"Authorization":"Bearer "+token,"Accept":"application/json"}
  },signal)
  const payload=await safeMetadata(result,maxBytes,signal)
  if(!payload)throw Error("ponto_read_unavailable")
  return payload
 },parent).catch(()=>{throw Error("ponto_read_unavailable")})
}

/** Called only on explicit administrator button click and no more often than the client UI allows. */
export async function checkProviderConnection(id:ConnectionProvider,env:Record<string,string|undefined>,parent?:AbortSignal):Promise<ConnectionState>{
 return withProviderProbe<ConnectionState>(async signal=>{
  if(id==="sumup"){
   const key=env.SUMUP_OAUTH_ACCESS_TOKEN||env.SUMUP_API_KEY
   if(!configured(key)||(!env.SUMUP_OAUTH_ACCESS_TOKEN&&!configured(env.SUMUP_MERCHANT_CODE)))return "not_configured"
   return result(await safeFetch("https://api.sumup.com/v0.1/me",{method:"GET",headers:{"Authorization":"Bearer "+key,"Accept":"application/json"}},signal))
  }
  if(id==="documenso"){
   const key=env.DOCUMENSO_API_KEY,origin=safeDocumensoOrigin(env.DOCUMENSO_BASE_URL||"")
   if(!configured(key)||!origin)return "not_configured"
   // Documenso v2 envelope list. No document contents are requested or returned.
   // API key auth is the raw token (not Bearer), per official Documenso reference.
   return result(await safeFetch(origin+"/api/v2/envelope?perPage=1",{method:"GET",headers:{"Authorization":key!,"Accept":"application/json"}},signal))
  }
  if(id==="banking"){
   const grant=await pontoAccessToken(env,signal)
   if(!grant.token)return grant.state
   try{return validAccountAccess(await pontoReadOnlyJson("/accounts?page%5Blimit%5D=1",grant.token,16384,signal))}
   catch{return "unavailable"}
  }
  if(id==="peppol"){
   if(configured(env.BILLIT_OAUTH_ACCESS_TOKEN)){
    // OAuth belongs to the user's consented company, not a supplied Party ID.
    // Account Information is GET-only; no invoice data is returned to the browser.
    const origin=env.BILLIT_OAUTH_ENV==="production"?"https://api.billit.be":"https://api.sandbox.billit.be"
    return result(await safeFetch(origin+"/v1/account/accountInformation",{
     method:"GET",headers:{"Authorization":"Bearer "+env.BILLIT_OAUTH_ACCESS_TOKEN,"Accept":"application/json"}
    },signal))
   }
   const party=env.BILLIT_SANDBOX_PARTY_ID,key=env.BILLIT_SANDBOX_API_KEY
   if(!configured(party)||!configured(key)||!/^[1-9][0-9]{2,14}$/.test(party??"")||
      /[\u0000-\u001f\u007f]/.test(key??""))return "not_configured"
   // Official Billit sandbox only: GET list, never create/send a document.
   // Verifies the PartyID + ApiKey pair without revealing invoice contents.
   return result(await safeFetch("https://api.sandbox.billit.be/v1/orders",{
    method:"GET",headers:{"ApiKey":key!,"PartyID":party!,"Accept":"application/json"}
   },signal))
  }
  return "not_configured"
 },parent).catch(()=>"unavailable")
}
