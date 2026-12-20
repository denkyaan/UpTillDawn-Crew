// Owner workspace switching and God Mode: preserve existing server-managed
// cookie semantics and the independent OWNER role. Public writes remain OFF.
import {platformRpcOnce,type NativeAdminActionDb} from "./native-admin-actions.ts"
import {parseMegaRequest,redirect,failure} from "./native-mega-helpers.ts"
import {boundedMigrationForm} from "../../../lib/migration/bounded-form.ts"
import {decode} from "../../../lib/migration/wire.ts"
import {withRequestDeadline} from "../../../lib/request-deadline.ts"

export const megaMakerActionIds=[
 "lib/actions/auth.ts#enterNormalAppFromMakerSession",
 "lib/actions/god-mode.ts#enterGodModeFromMakerSession",
 "lib/actions/god-mode.ts#godModeLogout",
 "lib/actions/god-mode.ts#returnToNormalAppFromGodMode",
] as const
export type MegaMakerId=typeof megaMakerActionIds[number]
const ids=new Set<string>(megaMakerActionIds)
export const megaMakerAllowed=(id:string|null):id is MegaMakerId=>typeof id==="string"&&ids.has(id)
export const godLogoutId="lib/actions/god-mode.ts#godModeLogout"
const wsCookie=(id:string,where:string)=>
 "uptilldawn-last-workspace="+encodeURIComponent(id+":"+where)+
 "; Path=/; SameSite=Lax; Secure; Max-Age=7776000"
const godCookie=(token:string)=>
 "uptilldawn-god-session="+encodeURIComponent(token)+
 "; Path=/; SameSite=Strict; Secure; HttpOnly; Max-Age=7200"
const clearGod="uptilldawn-god-session=; Path=/; SameSite=Strict; Secure; HttpOnly; Max-Age=0"
const clearWs="uptilldawn-last-workspace=; Path=/; SameSite=Lax; Secure; Max-Age=0"
function tokenCookie(req:Request){
 const match=(req.headers.get("cookie")||"").split(";")
  .map(part=>part.trim()).find(part=>part.startsWith("uptilldawn-god-session="))
 if(!match)return null
 try{return decodeURIComponent(match.slice("uptilldawn-god-session=".length))}catch{return null}
}
function go(path:string,cookies:string[]){
 const result=redirect(path)
 for(const c of cookies)result.headers.append("Set-Cookie",c)
 return result
}
async function parseUntrustedLogout(req:Request):Promise<boolean>{
 const url=new URL(req.url),site=req.headers.get("sec-fetch-site")
 if(req.headers.get("origin")!==url.origin||(site&&site!=="same-origin"))return false
 if(!(req.headers.get("content-type")||"").startsWith("multipart/form-data;"))return false
 try{
  const form=await boundedMigrationForm(req,64*1024)
  if(form.get("_id")!==godLogoutId)return false
  const raw=form.get("_args")
  if(typeof raw!=="string"||raw.length>1024*1024)return false
  const args=decode(JSON.parse(raw),form)
  return Array.isArray(args)&&(args.length===0||
   (args.length===1&&args[0] instanceof FormData&&!Array.from(args[0].keys()).length))
 }catch{return false}
}
function confirmMakerTransition(req:Request,db:NativeAdminActionDb,
 operation:"upt_set_admin_role_mode"|"upt_god_login_owner"|"upt_god_logout",
 args?:Record<string,unknown>){
 return withRequestDeadline(4500,signal=>platformRpcOnce(db,operation,args,signal),req.signal)
  .catch(()=>null)
}
export async function originalGodLogout(
 req:Request,db:NativeAdminActionDb|null
):Promise<Response>{
 if(!await parseUntrustedLogout(req))return failure(403,"migration_disabled")
 const token=tokenCookie(req)
 // Local logout does not depend on confirmation of remote revocation.
 if(token&&db)await confirmMakerTransition(req,db,"upt_god_logout",{p_token:token})
 return go("/login/admin",[clearGod,clearWs])
}
function normalizedPortal(input:unknown){
 const portal=String(input??"").toLowerCase()
 return ["admin","staff","responsible","administration","promotion"].includes(portal)?portal:"admin"
}
function retryPortalFromRequest(req:Request){
 try{
  const referringPage=new URL(req.headers.get("referer")??"")
  if(referringPage.origin===new URL(req.url).origin&&referringPage.pathname==="/maker-mode")
   return normalizedPortal(referringPage.searchParams.get("portal"))
 }catch{/* Referrer is optional; never navigate to it directly. */}
 return "admin"
}
export async function megaMakerResponse(
 req:Request,db:NativeAdminActionDb,selected:MegaMakerId
):Promise<Response>{
 if(selected===godLogoutId)return originalGodLogout(req,db)
 let ownerConfirmed=false
 let recoveryPortal=retryPortalFromRequest(req)
 const enteringNormal=selected==="lib/actions/auth.ts#enterNormalAppFromMakerSession"
 const parsed=await parseMegaRequest(req,db,selected,
  enteringNormal?0:-1,64*1024,req.signal,async (client,actor,signal,fd)=>{
   if(enteringNormal)recoveryPortal=normalizedPortal(fd.get("portal"))
   if(!actor.is_owner)return true
   const {data,error}=await platformRpcOnce(client,"upt_current_is_owner",undefined,signal)
   signal.throwIfAborted()
   if(error||typeof data!=="boolean")throw new Error("owner_check_unavailable")
   ownerConfirmed=data
   return true
  })
 if(!parsed.ok){
  if(parsed.response.status!==503)return parsed.response
  return go("/maker-mode?portal="+recoveryPortal+"&error="+
   (selected==="lib/actions/god-mode.ts#enterGodModeFromMakerSession"?"god-mode":"role-mode"),[])
 }
 const {actor,fd,db:client}=parsed
 if(!ownerConfirmed)return go("/unauthorized",[])
 try{
  switch(selected){
   case "lib/actions/auth.ts#enterNormalAppFromMakerSession":{
    const portal=normalizedPortal(fd.get("portal"))
    const assignedPortal=portal==="administration"||portal==="promotion"
    const role=(portal==="admin"||portal==="administration")?"admin":portal==="responsible"?"responsible_lead":"staff"
    const receipt=await confirmMakerTransition(req,client,"upt_set_admin_role_mode",{p_role:role})
    if(!receipt||receipt.error||receipt.data!==role)
     return go("/maker-mode?portal="+portal+"&error=role-mode",[])
    return go(assignedPortal?"/portals/"+portal:portal==="admin"?"/admin":"/",
     [wsCookie(actor.id,assignedPortal?portal:portal==="admin"?"admin":"events")])
   }
   case "lib/actions/god-mode.ts#enterGodModeFromMakerSession":{
    const receipt=await confirmMakerTransition(req,client,"upt_god_login_owner")
    const token=receipt?.data
    if(!receipt||receipt.error||typeof token!=="string"||!token)
     return go(recoveryPortal==="admin"?"/maker-mode?error=god-mode":"/maker-mode?portal="+recoveryPortal+"&error=god-mode",[])
    return go("/god-mode",[godCookie(token),wsCookie(actor.id,"god-mode")])
   }
   case "lib/actions/god-mode.ts#returnToNormalAppFromGodMode":{
    const receipt=await confirmMakerTransition(req,client,"upt_set_admin_role_mode",{p_role:"admin"})
    if(!receipt||receipt.error||receipt.data!=="admin")
     return go("/maker-mode?portal=admin&error=role-mode",[])
    const token=tokenCookie(req)
    if(token)await confirmMakerTransition(req,client,"upt_god_logout",{p_token:token})
    return go("/admin",[clearGod,wsCookie(actor.id,"admin")])
   }
  }
  return failure(404,"unknown_action")
 }catch{return failure(422,"action_failed")}
}
