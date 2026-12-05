import {PromotionPresence} from "@/components/promotion/promotion-presence"
import {PromotionUnavailable} from "@/components/promotion/promotion-unavailable"
import {PromotionBottomNav} from "@/components/promotion/promotion-bottom-nav"
import {PromotionFloatingChatButton} from "@/components/promotion/promotion-floating-chat-button"
import {getCurrentUser} from "@/lib/actions/auth"
import {redirect} from "next/navigation"
import {requestUiLocale} from "@/lib/server-locale"
import {createClient} from "@/lib/supabase/crew-server"
import {canOpenPortal,type PortalAssignment} from "@/lib/portal-access"
export const dynamic="force-dynamic"
export default async function PromotionLayout({children}:{children:React.ReactNode}){
 const current=await getCurrentUser()
 if(!current)redirect("/login")
 if((!current.approved||current.account_blocked)&&!current.isOwner)redirect("/portals")
 if(!current.isOwner&&!current.realIsAdmin){
  const {data,error}=await (await createClient()).rpc("upt_my_portal_assignments")
  if(error)return <PromotionUnavailable locale={await requestUiLocale()}/>
  if(!canOpenPortal("promotion",(data??[]) as PortalAssignment[],{approved:current.approved,blocked:current.account_blocked===true}))redirect("/portals")
 }
 const locale=await requestUiLocale()
 return <><PromotionPresence userId={current.id}/><PromotionBottomNav locale={locale}/><div className="pb-24 lg:pb-0">{children}</div><PromotionFloatingChatButton/></>
}
