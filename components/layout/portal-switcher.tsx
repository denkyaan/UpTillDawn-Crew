import type {getCurrentUser} from "@/lib/actions/auth"
import {userVisiblePortals,type PortalAssignment} from "@/lib/portal-access"
import {requestUiLocale} from "@/lib/server-locale"
import {PortalSwitcherLinks} from "@/components/layout/portal-switcher-links"

export async function PortalSwitcher({current}:{current:NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>}){
 // Verified Admin and Maker can see all portals without another database call.
 const {data,error}=current.isOwner||current.realIsAdmin
  ?{data:[] as PortalAssignment[],error:null}
   :await import("@/lib/portal-access-server").then(({currentPortalAssignments})=>currentPortalAssignments())
   .catch(()=>({data:[],error:true}))
 const portals=userVisiblePortals(error?[]:(data??[]) as PortalAssignment[],{
  approved:current.approved,blocked:current.account_blocked===true,
  isOwner:current.isOwner,realIsAdmin:current.realIsAdmin,role:current.realRole,
 })
 if(portals.length<2)return null
 const locale=await requestUiLocale()
 return <PortalSwitcherLinks portals={portals} locale={locale}/>
}
