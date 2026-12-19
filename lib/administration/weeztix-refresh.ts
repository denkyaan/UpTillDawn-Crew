import "server-only"
import {withRequestDeadline} from "../request-deadline.ts"
import type {createClient} from "@/lib/supabase/crew-server"
import {
 claimScopedWeeztixRefresh,commitScopedWeeztixRefresh,
 getScopedWeeztixConnection,releaseScopedWeeztixRefresh,
 type ScopedWeeztixConnection
} from "@/lib/administration/integration-store"
import {requestWeeztixOAuthTokens} from "@/lib/administration/weeztix-oauth"

type Db=Awaited<ReturnType<typeof createClient>>
type TokenResolution={token:string|null;reason:"provider_auth_expired"|"provider_auth_refreshing"|"provider_unavailable"|null}
const usable=(token:unknown):token is string=>
 typeof token==="string"&&token.length>=10&&token.length<=4096&&
 !/[\u0000-\u001f\u007f]/.test(token)
const expiry=(raw:string|undefined)=>typeof raw==="string"&&/^[0-9]{10,13}$/.test(raw)?Number(raw):null
const seconds=()=>Math.floor(Date.now()/1000)
const stillValid=(token:string|null,expires:number,margin=60)=>token!==null&&expires>seconds()+margin

/**
 * Refresh at most once when a token is within one hour of expiry.
 * The Postgres lease enforces one refresh per organization despite many scanners.
 * Losers keep a still-valid token or fail closed until rotation is committed.
 */
export async function resolveManagedWeeztixAccessToken(db:Db,eventId:string,workplaceId:string,
 connection:ScopedWeeztixConnection,parent?:AbortSignal):Promise<TokenResolution>{
 const {config,ciphertext}=connection
 const current=usable(config.WEEZTIX_ACCESS_TOKEN)?config.WEEZTIX_ACCESS_TOKEN:null
 const expiryField=config.WEEZTIX_TOKEN_EXPIRES_AT
 const expires=expiry(expiryField)
 const now=seconds()
 // A manual connection may have no expiry field. Do not treat a declared,
 // expired or unreadable expiry as a manual connection.
 if(expires===null)return !expiryField&&current?{token:current,reason:null}:{token:null,reason:"provider_auth_expired"}
 if(expires>now+3600&&current)return {token:current,reason:null}
 const canRefresh=usable(config.WEEZTIX_REFRESH_TOKEN)&&
   typeof config.WEEZTIX_CLIENT_ID==="string"&&config.WEEZTIX_CLIENT_ID.length>=3&&usable(config.WEEZTIX_CLIENT_SECRET)
 if(!canRefresh)return stillValid(current,expires)?{token:current,reason:null}:{token:null,reason:"provider_auth_expired"}

 let claimId:string|null=null
 try{claimId=await withRequestDeadline(3500,signal=>claimScopedWeeztixRefresh(db,eventId,workplaceId,signal),parent)}
 catch{return !parent?.aborted&&stillValid(current,expires,0)?{token:current,reason:null}:{token:null,reason:"provider_unavailable"}}
 if(!claimId){
  // A concurrent operator is already renewing. Never replay a refresh token.
  if(stillValid(current,expires))return {token:current,reason:null}
  return {token:null,reason:"provider_auth_refreshing"}
 }

 try{
  // Stop before provider rotation, but persist it if the rotation has started.
  parent?.throwIfAborted()
  const tokens=await requestWeeztixOAuthTokens({
   grant_type:"refresh_token",refresh_token:config.WEEZTIX_REFRESH_TOKEN!,
   client_id:config.WEEZTIX_CLIENT_ID!,client_secret:config.WEEZTIX_CLIENT_SECRET!
  })
  if(!tokens){
   return stillValid(current,expires)?{token:current,reason:null}:{token:null,reason:"provider_auth_expired"}
  }
  const updated={...config,...tokens}
  const committed=await commitScopedWeeztixRefresh(db,eventId,workplaceId,claimId,ciphertext,updated)
  if(committed)return {token:tokens.WEEZTIX_ACCESS_TOKEN,reason:null}
  // Admin may have changed the connection while this token was being rotated.
  // Never overwrite it; prefer a freshly stored, explicitly enabled token.
  const fresh=await getScopedWeeztixConnection(db,eventId,workplaceId)
  if(fresh?.config.WEEZTIX_ACTIVE_EVENT_ID===eventId&&
     fresh.config.WEEZTIX_SCANNING_ENABLED==="true"&&
     usable(fresh.config.WEEZTIX_ACCESS_TOKEN)){
   const freshField=fresh.config.WEEZTIX_TOKEN_EXPIRES_AT
   const freshExpiry=expiry(freshField)
   if(!freshField||(freshExpiry!==null&&stillValid(fresh.config.WEEZTIX_ACCESS_TOKEN,freshExpiry)))
    return {token:fresh.config.WEEZTIX_ACCESS_TOKEN,reason:null}
  }
  return {token:null,reason:"provider_auth_refreshing"}
 }catch{
  return {token:null,reason:"provider_unavailable"}
 }finally{
  await withRequestDeadline(1250,signal=>releaseScopedWeeztixRefresh(db,eventId,workplaceId,claimId,signal)).catch(()=>{})
 }
}
