import {administrationPageAccess} from "@/lib/administration/page-access"
import {AdministrationUnavailable} from "@/components/administration/administration-unavailable"
import {redirect} from "next/navigation"
import {requestUiLocale} from "@/lib/server-locale"
import {AdministrationAiChat} from "@/components/administration/administration-ai-chat"
import {PlatformAiAssistant} from "@/components/admin/platform-ai-assistant"
import {withRequestDeadline} from "@/lib/request-deadline"

export const dynamic="force-dynamic"
export default async function AdministrationAiPage({searchParams}:{searchParams:Promise<{bookingId?:string}>}){
 const access=await administrationPageAccess("effective")
 if(!access.ok){
  if(access.status===503)return <AdministrationUnavailable locale={await requestUiLocale()}/>
  redirect(access.status===401?"/login/administration":"/portals")
 }
 const {db,user}=access
 const {bookingId}=await searchParams
 const initialBookingId=bookingId&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(bookingId)?bookingId:undefined
 const locale=await requestUiLocale()
 // The optional Admin panel must not hold up the verified Office workspace.
 const adminAccess=await withRequestDeadline(5_000,async signal=>{
  const {data,error}=await db.rpc('upt_is_admin',{uid:user.id}).abortSignal(signal)
  return !error&&data===true
 }).catch(()=>false)
 return <main className="mx-auto max-w-4xl space-y-5 p-4 sm:p-6">{adminAccess&&<details className="rounded-2xl border bg-card p-4"><summary className="cursor-pointer font-semibold">Admin AI</summary><div className="mt-4"><PlatformAiAssistant compact/></div></details>}<AdministrationAiChat locale={locale} initialBookingId={initialBookingId}/></main>
}
