import Link from "next/link"
import CrewManagementPage from "@/app/(app)/crew/page"
import {PersonnelApprovals,type PersonnelApprovalSearch} from "@/components/admin/personnel-approvals"
import {getCurrentUser} from "@/lib/actions/auth"
import {requestUiLocale} from "@/lib/server-locale"
import {redirect} from "next/navigation"
import {LazyAdministrationPersonnelClient} from "@/components/administration/lazy-administration-personnel-client"

export const dynamic="force-dynamic"

// The protected Administration layout still verifies the user's live portal
// authorization on the server; the crew directory now loads from the browser
// through the existing authenticated, RLS-controlled Supabase endpoint.
const sectionNames={
 nl:["Personeelslijst","Goedkeuringen en rollen","Accountbeheer"],fr:["Liste du personnel","Approbations et rôles","Gestion des comptes"],
 en:["Staff directory","Approvals and roles","Account management"],de:["Personalliste","Genehmigungen und Rollen","Kontoverwaltung"],
} as const
const base='/portals/administration/personnel'
export default async function AdministrationPersonnel({searchParams}:{searchParams?:Promise<PersonnelApprovalSearch&{view?:string}>}={}){
 const user=await getCurrentUser()
 if(!user)redirect("/login")
 const locale=await requestUiLocale()
 if(!user.isAdmin)return <LazyAdministrationPersonnelClient initialLocale={locale} currentUserId={user.id}/>
 const params=searchParams?await searchParams:{}
 const approvals=params.view==='approvals'
 const management=params.view==='management'
 const labels=sectionNames[locale]
 return <>
  <nav aria-label={labels[1]} className="mx-auto flex max-w-6xl flex-wrap gap-2 px-4 pt-4 md:px-8">
   <Link prefetch={false} href={base} aria-current={approvals||management?undefined:'page'} className="rounded-lg border px-3 py-2">{labels[0]}</Link>
   <Link prefetch={false} data-qa-control="office-personnel-approvals" href={base+'?view=approvals'} aria-current={approvals?'page':undefined} className="rounded-lg border px-3 py-2">{labels[1]}</Link>
   <Link prefetch={false} data-qa-control="office-personnel-management" href={base+'?view=management'} aria-current={management?'page':undefined} className="rounded-lg border px-3 py-2">{labels[2]}</Link>
  </nav>
  {approvals?<PersonnelApprovals params={params} origin="administration"/>:
   management?<CrewManagementPage searchParams={Promise.resolve({user:params.user})}/>:
   <LazyAdministrationPersonnelClient initialLocale={locale} currentUserId={user.id}/>}
 </>
}
