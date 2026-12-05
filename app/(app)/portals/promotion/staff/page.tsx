import {PromotionStaffDirectory} from "@/components/promotion/promotion-staff-list"
import {redirect} from "next/navigation"
import {getCurrentUser} from "@/lib/actions/auth"
import {createClient} from "@/lib/supabase/crew-server"
import {requestUiLocale} from "@/lib/server-locale"
import {Users} from "lucide-react"
import {signedDirectoryPhotoUrls} from "@/lib/crew/signed-directory-photo-urls"

export const dynamic="force-dynamic"
type Member={id:string;full_name:string;profile_photo_url:string|null;portal_label:string}
const copy={
 nl:{heading:"Promotiepersoneel",promotion:"Promotie",events:"Evenementenpersoneel",empty:"Geen goedgekeurde teamleden gevonden.",other:"Andere personeelsleden (ook evenementenrol)",status:"Activiteitsstatus is nog niet beschikbaar."},
 fr:{heading:"Équipe promotion",promotion:"Promotion",events:"Équipe événements",empty:"Aucun membre approuvé.",other:"Autres membres (rôle événementiel)",status:"Le statut de présence n'est pas encore disponible."},
 en:{heading:"Promotion team",promotion:"Promotion",events:"Event staff",empty:"No approved team members found.",other:"Other staff (event role)",status:"Presence status is not available yet."},
 de:{heading:"Promotionsteam",promotion:"Promotion",events:"Eventpersonal",empty:"Keine genehmigten Teammitglieder gefunden.",other:"Weitere Mitarbeitende (Eventrolle)",status:"Anwesenheitsstatus ist noch nicht verfügbar."}
} as const
export default async function PromotionStaff(){
 const current=await getCurrentUser()
 if(!current)redirect("/login")
 const locale=await requestUiLocale()
 const db=await createClient()
 const {data,error}=await db.rpc("upt_promotion_directory" as never)
 const rows=(error?[]:(data??[])) as Member[]
 // Respect the Workers Free 6-outgoing-connection/50-subrequest caps.
 // Only RLS-authorized promotion-directory photos may be signed; one bounded
 // batch replaces a burst of per-person storage requests on every SSR load.
 const photos=await signedDirectoryPhotoUrls(
  rows,
  (paths,expiresIn)=>db.storage.from("profile-photos").createSignedUrls(paths,expiresIn),
 )
 const groups=[{label:copy[locale].promotion,items:rows.filter(x=>x.portal_label==="promotion")},{label:copy[locale].other,items:rows.filter(x=>x.portal_label==="events")}]
 return <main className="mx-auto max-w-4xl space-y-6 p-4 sm:p-8">
 <header data-no-translate className="space-y-2"><h1 className="flex items-center gap-3 text-2xl font-bold"><Users className="h-6 w-6 text-violet-400"/>{copy[locale].heading}</h1></header>
 {error&&<p role="alert" className="rounded-xl border border-amber-500/50 p-4 text-sm">{copy[locale].empty}</p>}
 <PromotionStaffDirectory key={current.id} groups={groups} photos={photos} locale={locale} empty={copy[locale].empty} userId={current.id}/>
 </main>
}
