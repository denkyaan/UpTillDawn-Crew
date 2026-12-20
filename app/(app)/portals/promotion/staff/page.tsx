import {PromotionStaffDirectory} from "@/components/promotion/promotion-staff-list"
import {redirect} from "next/navigation"
import {getCurrentUser} from "@/lib/actions/auth"
import {createClient} from "@/lib/supabase/crew-server"
import {requestUiLocale} from "@/lib/server-locale"
import {Users} from "lucide-react"
import {signedDirectoryPhotoUrls} from "@/lib/crew/signed-directory-photo-urls"
import {requestQueryOnce,withRequestDeadline} from "@/lib/request-deadline"

export const dynamic="force-dynamic"
type Member={id:string;full_name:string;profile_photo_url:string|null;portal_label:string}
const copy={
 nl:{heading:"Promotiepersoneel",promotion:"Promotie",empty:"Geen goedgekeurde teamleden gevonden.",other:"Andere personeelsleden (ook evenementenrol)",unavailable:"Het promotiepersoneel kon niet worden geladen.",retry:"Opnieuw proberen"},
 fr:{heading:"Équipe promotion",promotion:"Promotion",empty:"Aucun membre approuvé.",other:"Autres membres (rôle événementiel)",unavailable:"Impossible de charger l’équipe promotion.",retry:"Réessayer"},
 en:{heading:"Promotion team",promotion:"Promotion",empty:"No approved team members found.",other:"Other staff (event role)",unavailable:"The promotion team could not be loaded.",retry:"Try again"},
 de:{heading:"Promotionsteam",promotion:"Promotion",empty:"Keine genehmigten Teammitglieder gefunden.",other:"Weitere Mitarbeitende (Eventrolle)",unavailable:"Das Promotionsteam konnte nicht geladen werden.",retry:"Erneut versuchen"}
} as const
function confirmedMember(value:unknown):value is Member{
 if(!value||typeof value!=="object")return false
 const row=value as Partial<Member>
 return typeof row.id==="string"&&row.id.length>0&&typeof row.full_name==="string"&&
  (row.portal_label==="promotion"||row.portal_label==="events")&&
  (row.profile_photo_url===null||typeof row.profile_photo_url==="string")
}
export default async function PromotionStaff(){
 const current=await getCurrentUser()
 if(!current)redirect("/login")
 const locale=await requestUiLocale()
 const db=await createClient()
 const rows=await withRequestDeadline<Member[]|null>(3400,async signal=>{
  const result=await requestQueryOnce(db.rpc("upt_promotion_directory" as never),signal)
  signal.throwIfAborted()
  const data:unknown=result?.data
  return result?.error===null&&Array.isArray(data)&&data.every(confirmedMember)?data:null
 }).catch(()=>null)
 // Optional RLS-scoped photo batches must not hide a confirmed directory.
 const photos=rows?await withRequestDeadline(2000,signal=>signedDirectoryPhotoUrls(
  rows,
  (paths,expiresIn)=>db.storage.from("profile-photos").createSignedUrls(paths,expiresIn),
  signal,
 )).catch(():Record<string,string>=>({})):{}
 const text=copy[locale]
 const groups=rows?.length?[{label:text.promotion,items:rows.filter(x=>x.portal_label==="promotion")},{label:text.other,items:rows.filter(x=>x.portal_label==="events")}]:null
 return <main className="mx-auto max-w-4xl space-y-6 p-4 sm:p-8">
 <header data-no-translate className="space-y-2"><h1 className="flex items-center gap-3 text-2xl font-bold"><Users className="h-6 w-6 text-violet-400"/>{text.heading}</h1></header>
 {rows===null?<div className="space-y-2 rounded-xl border border-amber-500/50 p-4 text-sm" data-no-translate>
  <p role="alert">{text.unavailable}</p>
  {/* Reload the server-rendered directory, including after a cached same-route response. */}
  {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
  <a className="font-semibold underline" href="/portals/promotion/staff">{text.retry}</a>
 </div>:groups?<PromotionStaffDirectory key={current.id} groups={groups} photos={photos} locale={locale} empty={text.empty} userId={current.id}/>
 :<p className="text-sm text-muted-foreground" data-no-translate>{text.empty}</p>}
 </main>
}
