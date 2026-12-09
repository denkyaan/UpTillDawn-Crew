import Link from "next/link"
import {redirect} from "next/navigation"
import BillingProfile from "@/components/administration/billing-profile"
import {getCurrentUser} from "@/lib/actions/auth"
import {requestUiLocale} from "@/lib/server-locale"
import {adminInvoicePath,canUseAdminFinance} from "@/lib/administration/finance-workspace"

export const dynamic = "force-dynamic"

export default async function Page({searchParams}:{searchParams?:Promise<{billing?:string}>}){
 const user=await getCurrentUser()
 if(!user)redirect("/login")
 if(!canUseAdminFinance(user))redirect("/unauthorized")
 const [params,locale]=await Promise.all([searchParams,requestUiLocale()])
 const back=({nl:"Terug naar facturen",fr:"Retour aux factures",en:"Back to invoices",de:"Zurück zu Rechnungen"} as const)[locale]
 const profile=await BillingProfile({adminTool:true,failed:params?.billing==="error"})
 return <main className="space-y-5 p-4 sm:p-6">
  <Link href={adminInvoicePath} className="font-semibold text-violet-400">← {back}</Link>
  {profile}
 </main>
}
