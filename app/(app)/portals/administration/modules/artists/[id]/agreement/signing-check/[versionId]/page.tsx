import {eventArtistId,eventArtistWorkspacePath} from "@/lib/events/event-artist-workspace"
import {getCurrentUser} from "@/lib/actions/auth"
import {createClient} from "@/lib/supabase/crew-server"
import Link from "next/link"
import {notFound} from "next/navigation"
import {requestUiLocale} from "@/lib/server-locale"
import {withRequestDeadline} from "@/lib/request-deadline"
import {getArtistSigningDispatchPreflight} from "@/lib/administration/contract-signing-operator-preflight"

export const dynamic="force-dynamic"
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const signingStates=["draft","sent","completed","rejected","cancelled"] as const
type SigningState=(typeof signingStates)[number]
const signingStatusLabels={
 nl:{draft:"Concept",sent:"Verzonden",completed:"Voltooid",rejected:"Geweigerd",cancelled:"Geannuleerd"},
 fr:{draft:"Brouillon",sent:"Envoyé",completed:"Terminé",rejected:"Refusé",cancelled:"Annulé"},
 en:{draft:"Draft",sent:"Sent",completed:"Completed",rejected:"Rejected",cancelled:"Cancelled"},
 de:{draft:"Entwurf",sent:"Gesendet",completed:"Abgeschlossen",rejected:"Abgelehnt",cancelled:"Storniert"},
} satisfies Record<string,Record<SigningState,string>>
function isSigningState(value:unknown):value is SigningState{
 return signingStates.some(state=>state===value)
}
const signingReasons=new Set(["approval_missing","signing_request_missing","envelope_missing",
 "not_draft","dispatch_disabled","archive_verification_required"])
function verifiedPreflight(value:unknown){
 if(!value||typeof value!=="object"||Array.isArray(value))return null
 const {ready,status,reasons}=value as Record<string,unknown>
 if(ready!==false||(status!==null&&!isSigningState(status))||
  !Array.isArray(reasons)||reasons.length>signingReasons.size||!reasons.includes("archive_verification_required")||
  new Set(reasons).size!==reasons.length||reasons.some(reason=>!signingReasons.has(reason)))return null
 return {status,reasons:reasons as string[]}
}

/** Read-only operator screen. No server action can send a contract here. */
export default async function SigningPreflightPage({params}:{
 params:Promise<{id:string;versionId:string;adminArtistEvent?:string}>
}){
 const {id,versionId,adminArtistEvent}=await params
 const adminEvent=eventArtistId(adminArtistEvent)
 if(!uuid.test(id)||!uuid.test(versionId))notFound()
 let scopeUnavailable=false
 if(adminEvent){
  const user=await getCurrentUser()
  if(!user?.isOwner&&(!user?.realIsAdmin||!user.approved||user.account_blocked))notFound()
  const scope=await withRequestDeadline(6500,async signal=>{
   const db=await createClient()
   return db.from("admin_artist_bookings").select("id,event_id").eq("id",id).eq("event_id",adminEvent)
    .retry(false).abortSignal(signal).maybeSingle()
  }).catch(()=>null)
  if(scope?.status===401||scope?.status===403||scope?.error?.code==="42501")notFound()
  if(scope&&!scope.error&&(scope.data?.id!==id||scope.data.event_id!==adminEvent))notFound()
  scopeUnavailable=!scope||Boolean(scope.error)
 }
 const locale=await requestUiLocale()
 const words: Record<string,string>=({
  nl:{unavailable:"De ondertekenstatus kon niet worden gecontroleerd. Er is niets verzonden.",retry:"Opnieuw proberen",heading:"Controle vóór ondertekening",back:"Terug naar contract",blocked:"Verzending is nog geblokkeerd.",state:"Ondertekenstatus",missing:"Nog geen status",reasons:"Nog op te lossen",approval_missing:"Interne goedkeuring ontbreekt",signing_request_missing:"Ondertekenverzoek ontbreekt",envelope_missing:"Documenso-document ontbreekt",not_draft:"Contract staat niet meer op concept",dispatch_disabled:"Verzenden is nog niet geactiveerd",archive_verification_required:"Goedgekeurde PDF en archiefbewijs moeten nog worden gecontroleerd"},
  fr:{unavailable:"Impossible de vérifier le statut de signature. Rien n’a été envoyé.",retry:"Réessayer",heading:"Contrôle avant signature",back:"Retour au contrat",blocked:"L’envoi reste bloqué.",state:"Statut de signature",missing:"Aucun statut",reasons:"Points à résoudre",approval_missing:"Approbation interne manquante",signing_request_missing:"Demande de signature manquante",envelope_missing:"Document Documenso manquant",not_draft:"Le contrat n’est plus un brouillon",dispatch_disabled:"L’envoi n’est pas encore activé",archive_verification_required:"Le PDF approuvé et sa preuve d’archivage doivent être vérifiés"},
  en:{unavailable:"Could not check the signing status. Nothing was sent.",retry:"Try again",heading:"Pre-signing checks",back:"Back to agreement",blocked:"Sending is still blocked.",state:"Signing status",missing:"No status yet",reasons:"Outstanding checks",approval_missing:"Internal approval missing",signing_request_missing:"Signing request missing",envelope_missing:"Documenso document missing",not_draft:"Contract is no longer a draft",dispatch_disabled:"Sending is not enabled yet",archive_verification_required:"Approved PDF and archive evidence still need verification"},
  de:{unavailable:"Der Signaturstatus konnte nicht geprüft werden. Es wurde nichts gesendet.",retry:"Erneut versuchen",heading:"Prüfung vor Unterzeichnung",back:"Zurück zum Vertrag",blocked:"Der Versand bleibt gesperrt.",state:"Signaturstatus",missing:"Noch kein Status",reasons:"Offene Prüfungen",approval_missing:"Interne Genehmigung fehlt",signing_request_missing:"Signaturanfrage fehlt",envelope_missing:"Documenso-Dokument fehlt",not_draft:"Vertrag ist kein Entwurf mehr",dispatch_disabled:"Versand ist noch nicht aktiviert",archive_verification_required:"Genehmigte PDF und Archivnachweis müssen noch geprüft werden"}
 } as const)[locale]
 const result=scopeUnavailable?null:verifiedPreflight(await withRequestDeadline(12_000,signal=>
  getArtistSigningDispatchPreflight({bookingId:id,agreementVersionId:versionId},signal)).catch(()=>null))
 const agreementPath="/portals/administration/modules/artists/"+id+"/agreement"
 const retryPath=adminEvent?eventArtistWorkspacePath(adminEvent,{view:"signing",bookingId:id,versionId}):
  agreementPath+"/signing-check/"+versionId
 return <main className="mx-auto w-full max-w-2xl space-y-4 p-5">
  <Link href={adminEvent?eventArtistWorkspacePath(adminEvent,{view:"agreement",bookingId:id}):agreementPath} className="text-violet-400">{words.back}</Link>
  <h1 className="text-2xl font-bold">{words.heading}</h1>
  {!result?<div role="alert" className="space-y-2 rounded-xl border p-4">
   <p>{words.unavailable}</p><a href={retryPath} className="text-violet-400">{words.retry}</a>
  </div>:<>
  <p role="status" className="rounded-xl border p-4">{words.blocked}</p>
  <p>{words.state}: {result.status===null?words.missing:signingStatusLabels[locale][result.status]}</p>
  <section className="rounded-xl border p-4"><h2 className="font-semibold">{words.reasons}</h2>
   <ul className="mt-2 list-inside list-disc space-y-2">{result.reasons.map(reason=><li key={reason}>{words[reason as keyof typeof words]??reason}</li>)}</ul>
  </section></>}
 </main>
}
