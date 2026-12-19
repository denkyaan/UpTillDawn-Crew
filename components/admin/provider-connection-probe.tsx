"use client"
import {useCallback,useEffect,useRef,useState} from "react"
import type {SupportedUiLocale} from "@/lib/locale-preferences"
import {activeUiLocale,LANGUAGE_APPLIED_EVENT} from "@/lib/locale-preferences"
import {providerProbeStatus,type ProviderProbeStatus} from "@/lib/administration/provider-probe-status"
import {withRequestDeadline} from "@/lib/request-deadline"
import type {ConnectionProvider,ConnectionState} from "@/lib/administration/provider-connection-check"

const copy={
 nl:{check:"Verbinding testen",working:"Beveiligde verbinding controleren…",connected:"Sleutel werkt · functies nog niet geactiveerd",bankingConnected:"Bankrekening toegankelijk · synchronisatie nog niet actief",peppolConnected:"Billit-toegang bevestigd · geen factuur verzonden",needs_account_access:"Ponto werkt, maar er is nog geen bankrekening aan deze integratie gekoppeld.",not_configured:"Geheime instellingen ontbreken",unauthorized:"Provider weigert de sleutel",unavailable:"Verbindingscontrole niet gelukt",reauthorization:"Meld opnieuw aan bij de provider.",cooldown:"Wacht even voordat je opnieuw test."},
 fr:{check:"Tester la connexion",working:"Vérification de la connexion…",connected:"Clé valide · fonctionnalités non activées",bankingConnected:"Compte bancaire accessible · synchronisation inactive",peppolConnected:"Accès Billit confirmé · aucune facture envoyée",needs_account_access:"Ponto est accessible, mais aucun compte bancaire n’est autorisé pour cette intégration.",not_configured:"Configuration secrète manquante",unauthorized:"Le fournisseur refuse la clé",unavailable:"Connexion non vérifiée",reauthorization:"Reconnectez-vous au fournisseur.",cooldown:"Patientez un instant avant de relancer le test."},
 en:{check:"Test connection",working:"Checking secure credentials…",connected:"Key accepted · features not activated",bankingConnected:"Bank account authorized · synchronization inactive",peppolConnected:"Billit access confirmed · no invoice sent",needs_account_access:"Ponto works, but no bank account has been authorized for this integration.",not_configured:"Server configuration missing",unauthorized:"Provider rejected the key",unavailable:"Connection verification failed",reauthorization:"Sign in to the provider again.",cooldown:"Wait a moment before testing again."},
 de:{check:"Verbindung prüfen",working:"Sichere Verbindung wird geprüft…",connected:"Schlüssel gültig · Funktionen nicht aktiviert",bankingConnected:"Bankkonto autorisiert · Synchronisation noch nicht aktiv",peppolConnected:"Billit-Zugriff bestätigt · keine Rechnung gesendet",needs_account_access:"Ponto funktioniert, aber diesem Zugang ist noch kein Bankkonto zugeordnet.",not_configured:"Server-Konfiguration fehlt",unauthorized:"Anbieter lehnt Schlüssel ab",unavailable:"Verbindung konnte nicht bestätigt werden",reauthorization:"Melde dich erneut beim Anbieter an.",cooldown:"Warte kurz, bevor du erneut prüfst."}
} as const

const disconnectedState:ConnectionState="not_configured"

export function ProviderConnectionProbe({provider,initialLocale}:{provider:ConnectionProvider;initialLocale:SupportedUiLocale}){
 const [locale,setLocale]=useState<SupportedUiLocale>(initialLocale)
 const [status,setStatus]=useState<ProviderProbeStatus|null>(null)
 const [cooling,setCooling]=useState(false)
 const [busy,setBusy]=useState(false)
 const last=useRef(0)
 const inFlight=useRef(false)
 const currentRequest=useRef<AbortController|null>(null)
 useEffect(()=>{const apply=()=>setLocale(activeUiLocale());apply();window.addEventListener(LANGUAGE_APPLIED_EVENT,apply);return()=>window.removeEventListener(LANGUAGE_APPLIED_EVENT,apply)},[])
 const check=useCallback(async(force=false)=>{
  // A save overrides a previous credential test, but a manual click remains
  // rate-limited. Abort the superseded request so stale verdicts cannot win.
  if(inFlight.current&&!force)return
  if(!force&&Date.now()-last.current<12000){setCooling(true);return}
  currentRequest.current?.abort()
  const controller=new AbortController()
  currentRequest.current=controller
  inFlight.current=true;last.current=Date.now();setBusy(true);setStatus(null);setCooling(false)
  const update=(state:ProviderProbeStatus)=>{if(currentRequest.current===controller)setStatus(state)}
  try{
   const outcome=await withRequestDeadline(20_000,async signal=>{
    const response=await fetch("/api/admin/provider-connection-check",{method:"POST",headers:{"Content-Type":"application/json"},credentials:"same-origin",cache:"no-store",signal,body:JSON.stringify({provider})})
    return providerProbeStatus(provider,response.status,await response.json())
   },controller.signal)
   update(outcome)
  }catch{update("unavailable")}
  finally{
   if(currentRequest.current===controller){
    currentRequest.current=null;inFlight.current=false;setBusy(false)
   }
  }
 },[provider])
 useEffect(()=>{
  const onChanged=(event:Event)=>{
   if(!(event instanceof CustomEvent)||!event.detail||event.detail.provider!==provider)return
   if(event.detail.action==="removed"){
    currentRequest.current?.abort();currentRequest.current=null
    inFlight.current=false;setBusy(false);setStatus(disconnectedState);setCooling(false);last.current=0
    return
   }
   if(event.detail.action==="saved")void check(true)
  }
  window.addEventListener("uptilldawn-integration-credentials-changed",onChanged)
  return()=>{
   window.removeEventListener("uptilldawn-integration-credentials-changed",onChanged)
   currentRequest.current?.abort();currentRequest.current=null;inFlight.current=false
  }
 },[provider,check])
 const t=copy[locale]
 return <div className="mt-3 space-y-2 border-t pt-3">
  <button type="button" onClick={()=>void check()} disabled={busy} className="min-h-11 rounded-lg border px-3 py-2 text-xs font-bold disabled:opacity-50">{busy?t.working:t.check}</button>
  {cooling&&<p role="status" className="text-xs">{t.cooldown}</p>}
  {status&&<p role="status" aria-live="polite" className={"text-xs font-medium "+(status==="connected"?"text-green-600":"text-amber-600")}>{status==="connected"&&provider==="banking"?t.bankingConnected:status==="connected"&&provider==="peppol"?t.peppolConnected:t[status]}</p>}
 </div>
}
