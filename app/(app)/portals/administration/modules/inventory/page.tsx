import {AdministrationUnavailable} from "@/components/administration/administration-unavailable"
import AdministrationModulePage from "../[slug]/page"
import Link from "next/link"
import {redirect} from "next/navigation"
import {administrationAccess} from "@/lib/administration/access"
import {requestUiLocale} from "@/lib/server-locale"
import {withRequestDeadline} from "@/lib/request-deadline"
import {CatalogReadRetry,WorkplaceCatalogInventory} from "@/components/crew/workplace-catalog-inventory"

export const dynamic = "force-dynamic"

// Preserve query filters and pagination when routing through the static module page.
type ModuleSearchParams = {
 event?: string
 scope?: string
 page?: string
 invoiceKind?: string
 invoiceStatus?: string
 invoicePage?: string
 invoiceNumber?: string
 invoiceFrom?: string
 invoiceTo?: string
 invoiceOverdue?: string
 invoiceSort?: string
}

export default async function Page({searchParams}:{searchParams:Promise<ModuleSearchParams>}){
 const params=await searchParams
 if(params.scope!=="standard")return AdministrationModulePage({params:Promise.resolve({slug:"inventory"}),searchParams})
 const access=await administrationAccess()
 if(!access.ok){
  if(access.status===503)return <AdministrationUnavailable locale={await requestUiLocale()}/>
  redirect(access.status===401?'/login/administration':'/portals')
 }
 const locale=await requestUiLocale()
 const copy={
  nl:["Standaardinventaris","Terug naar de standaardtegels","Alleen de Hoofdadmin kan standaardartikelen aanmaken of aanpassen.","Standaardinventaris kon niet worden geladen."],
  fr:["Stock de référence","Retour aux tuiles standard","Seul l’administrateur principal peut modifier les articles de référence.","Impossible de charger le stock de référence."],
  en:["Standard inventory","Back to default tiles","Only the Head Admin can create or edit standard items.","Standard inventory could not be loaded."],
  de:["Standardinventar","Zurück zu den Standardkacheln","Nur der Hauptadmin kann Standardartikel anlegen oder bearbeiten.","Das Standardinventar konnte nicht geladen werden."],
 }[locale]
 const canEdit=access.user.realIsAdmin===true
 const catalog=canEdit?await Promise.all([
  withRequestDeadline(3400,signal=>access.db.from("workplace_catalog").select("id,name,description,sort_order,is_active,minimum_staff,target_staff,maximum_staff").order("sort_order").order("name").abortSignal(signal)).catch(()=>null),
  withRequestDeadline(3400,signal=>access.db.from("workplace_catalog_items").select("id,catalog_workplace_id,name,category,default_quantity,is_active").order("category").order("name").abortSignal(signal)).catch(()=>null),
 ]):null
 return <main className="mx-auto max-w-6xl space-y-4 p-4 pb-28">
  <Link prefetch={false} href="/portals/administration/sales?tab=register&scope=template" className="text-sm font-semibold text-violet-400">← {copy[1]}</Link>
  <h1 className="text-2xl font-bold">{copy[0]}</h1>
  {!catalog?<p>{copy[2]}</p>:catalog.some(result=>result?.error||!Array.isArray(result?.data))?<CatalogReadRetry description={copy[3]}/>:
   <WorkplaceCatalogInventory locale={locale} workplaces={catalog[0]?.data??[]} items={catalog[1]?.data??[]}/>}
 </main>
}
