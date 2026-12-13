import lazyComponent from "next/dynamic"
import {AdministrationUnavailable} from '@/components/administration/administration-unavailable'
import { LazyAdministrationNavigation } from "@/components/administration/lazy-administration-navigation"
import {requestUiLocale} from "@/lib/server-locale"
import {getCurrentUser} from "@/lib/actions/auth"
import {currentPortalAssignments} from "@/lib/portal-access-server"
import {canOpenPortal,type PortalAssignment} from "@/lib/portal-access"
import {redirect} from "next/navigation"

export const dynamic="force-dynamic"

const AdministrationDeputyLabel=lazyComponent(()=>import("./deputy-label"))

export default async function AdministrationLayout({children}:{children:React.ReactNode}){
 const user=await getCurrentUser()
 if(!user)redirect("/login/administration")
 if((!user.approved||user.account_blocked)&&!user.isOwner)redirect("/portals")
 if(!user.isOwner&&!user.realIsAdmin){
  const {data,error}=await currentPortalAssignments()
  if(error)return <AdministrationUnavailable locale={await requestUiLocale()}/>
  if(!canOpenPortal("administration",(data??[]) as PortalAssignment[],{approved:user.approved,blocked:user.account_blocked===true}))redirect("/portals")
 }
 const locale=await requestUiLocale()
 // The optional label must never delay the already-authorized workspace.
 return <><LazyAdministrationNavigation initialLocale={locale} canManagePromotion={Boolean(user.isOwner||user.realIsAdmin)}/><div className="pb-64 lg:pb-0">{!user.realIsAdmin&&<AdministrationDeputyLabel userId={user.id} locale={locale}/>}{children}</div></>
}
