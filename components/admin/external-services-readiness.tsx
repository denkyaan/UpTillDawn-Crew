import {providerWorkspaceParameter} from "@/lib/administration/provider-return-workspace"
import {loadExternalServicesView} from "@/lib/administration/external-services-view-data"
import type {SupportedUiLocale} from "@/lib/locale-preferences"
import {integrationProviders,type IntegrationProvider} from "@/lib/administration/integration-credentials"
import {ProviderConnectionProbe} from "@/components/admin/provider-connection-probe"
import {externalServicesCopy,type IntegrationId,type IntegrationReadiness} from "@/lib/administration/external-services-readiness"

const copy={
 nl:{statusUnavailable:"Verbindingsstatus kan momenteel niet worden geladen. Probeer later opnieuw.",connect:"Verbinden met mijn account",choose:"Kies eerst je evenement",retry:"Opnieuw proberen",noEvents:"Geen evenementen beschikbaar voor deze koppeling.",appPending:"UpTillDawn wacht op technische goedkeuring van deze koppeling. Je hoeft geen API-sleutels te bezorgen.",connectionNeedsProvider:"Deze dienst ondersteunt nog geen gevalideerde veilige accountaanmelding via UpTillDawn. De eindgebruiker hoeft geen sleutels in te vullen."},
 fr:{statusUnavailable:"Impossible de charger l’état des connexions. Réessayez plus tard.",connect:"Connecter mon compte",choose:"Choisissez votre événement",retry:"Réessayer",noEvents:"Aucun événement disponible pour cette connexion.",appPending:"UpTillDawn attend l’enregistrement technique auprès du fournisseur. Aucune clé API ne vous est demandée.",connectionNeedsProvider:"Ce fournisseur ne dispose pas encore d’une connexion de compte vérifiée. Aucune clé API à saisir."},
 en:{statusUnavailable:"Connection status is temporarily unavailable. Please retry later.",connect:"Connect my account",choose:"Choose your event",retry:"Try again",noEvents:"No events are available for this connection.",appPending:"UpTillDawn is awaiting the provider app registration. You do not need to supply API keys.",connectionNeedsProvider:"A verified account-login integration is not yet available for this service. No customer API keys are required."},
 de:{statusUnavailable:"Verbindungsstatus momentan nicht verfügbar. Bitte später erneut versuchen.",connect:"Mein Konto verbinden",choose:"Ereignis auswählen",retry:"Erneut versuchen",noEvents:"Keine Veranstaltungen für diese Verbindung verfügbar.",appPending:"UpTillDawn wartet auf die App-Zulassung des Dienstleisters. Sie müssen keine API-Schlüssel liefern.",connectionNeedsProvider:"Für diesen Anbieter ist noch keine verifizierte Kontoanmeldung verfügbar. Keine Kundenschlüssel erforderlich."}
} as const
const managed=(id:IntegrationId):id is IntegrationProvider=>integrationProviders.some(provider=>provider===id)
const oauthProvider=(id:IntegrationId):id is "sumup"|"peppol"=>id==="sumup"||id==="peppol"

/** A contextual connection panel mounted only on its owning workflow page.
 * All roles use the same encrypted store; no global duplicate setup directory.
 */
export async function ExternalServicesReadiness({locale,services,adminTool=false}:{locale:SupportedUiLocale;services:readonly IntegrationReadiness[];adminTool?:boolean}){
 if(!services.length)return null
 const t=externalServicesCopy[locale],labels=copy[locale]
 const view=await loadExternalServicesView(services).catch(()=>null)
 if(!view||typeof view.access?.ok!=="boolean"||typeof view.lookup?.available!=="boolean"||
   !Array.isArray(view.lookup.rows)||view.lookup.rows.some(row=>typeof row?.provider!=="string")||
   typeof view.oauthStorageReady!=="boolean"||typeof view.weeztixReady!=="boolean"||
   typeof view.oauthReady?.sumup!=="boolean"||typeof view.oauthReady.peppol!=="boolean"||
   (view.events!==null&&(!view.events||
    (!view.events.error&&(!Array.isArray(view.events.data)||
     view.events.data.some(event=>typeof event?.id!=="string"||typeof event.name!=="string")))))){
  return <section aria-label={t.title} className="space-y-3 rounded-2xl border bg-card p-4 sm:p-5">
   <h3 className="font-semibold">{t.title}</h3>
   <p role="status" className="text-xs font-medium text-amber-600">{labels.statusUnavailable}</p>
   <a href="" className="inline-flex min-h-11 items-center text-sm underline">{labels.retry}</a>
  </section>
 }
 const {access,lookup,events,oauthStorageReady,weeztixReady,oauthReady}=view
 const configured=new Set<string>(lookup.rows.map(row=>row.provider))
 return <section aria-label={t.title} className="space-y-3 rounded-2xl border bg-card p-4 sm:p-5">
  <h3 className="font-semibold">{t.title}</h3>
  {access.ok&&!lookup.available&&<p role="status" className="text-xs font-medium text-amber-600">{labels.statusUnavailable}</p>}
  <div className="grid gap-3">
   {services.map(service=><article key={service.id} data-integration-workspace={service.id} className="min-w-0 space-y-3 rounded-xl border p-3 sm:p-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
     <strong className="text-sm">{t.names[service.id]}</strong>
     <span className="text-xs font-medium text-muted-foreground">
      {access.ok&&!lookup.available?labels.statusUnavailable:configured.has(service.id as IntegrationProvider)?t.states.credentials_present:t.states[service.state]}
     </span>
    </div>
    <p className="text-xs leading-5 text-muted-foreground">{t.instructions[service.id]}</p>
    {service.docsUrl&&<a href={service.docsUrl} rel="noopener noreferrer" target="_blank" className="inline-flex text-xs font-medium text-violet-400 underline">{t.link}</a>}
    {access.ok&&oauthProvider(service.id)&&
     (oauthReady[service.id]&&oauthStorageReady&&lookup.available?
      <a href={"/api/administration/integrations/oauth/"+service.id+"/start"+(adminTool?"?"+providerWorkspaceParameter+"=admin":"")} className="inline-flex min-h-11 items-center justify-center rounded-lg bg-violet-700 px-4 py-2 text-sm font-semibold text-white">{labels.connect}</a>:
      <p role="status" className="text-xs text-muted-foreground">{labels.appPending}</p>)}
    {access.ok&&service.id==="weeztix"&&
     (!weeztixReady||!oauthStorageReady?<p role="status" className="text-xs text-muted-foreground">{labels.appPending}</p>:
      !lookup.available||events?.error?<div className="text-xs"><p role="alert">{labels.statusUnavailable}</p><a href="" className="underline">{labels.retry}</a></div>:
      events?.data?.length?
      <form action="/api/administration/integrations/weeztix/start" method="GET" className="flex flex-wrap items-end gap-2">
       {adminTool&&<input type="hidden" name={providerWorkspaceParameter} value="admin"/>}
       <label className="flex min-w-44 flex-1 flex-col gap-1 text-xs">{labels.choose}
        <select name="eventId" required className="min-h-11 rounded-lg border bg-background px-3 text-sm">
         <option value="">{labels.choose}</option>
         {events?.data?.map(event=><option key={event.id} value={event.id}>{event.name}</option>)}
        </select>
       </label>
       <button type="submit" className="min-h-11 rounded-lg bg-violet-700 px-4 py-2 text-sm font-semibold text-white">{labels.connect}</button>
      </form>:
      <p role="status" className="text-xs text-muted-foreground">{labels.noEvents}</p>)}
    {access.ok&&managed(service.id)&&!oauthProvider(service.id)&&service.id!=="weeztix"&&
     <p role="status" className="text-xs text-muted-foreground">{labels.connectionNeedsProvider}</p>}
    {access.ok&&(service.id==="sumup"||service.id==="documenso"||service.id==="banking"||service.id==="peppol")&&<ProviderConnectionProbe provider={service.id} initialLocale={locale}/>}
   </article>)}
  </div>
 </section>
}
