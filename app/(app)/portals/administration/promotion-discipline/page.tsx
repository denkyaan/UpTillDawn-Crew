import {ConfirmedWriteForm} from "@/components/crew/task-create-form"
import {promotionModerationCopy} from "@/lib/promotion-moderation-feedback"
import {promotionPhotoFields,promotionPhotoReceipt,promotionPhotoUpload,promotionReceipt} from "@/lib/promotion-action-receipt"
import Link from "next/link"
import {PromotionVisualReview} from "@/components/promotion-visual-review"
import {createHash,randomUUID} from "node:crypto"
import {redirect} from "next/navigation"
import {revalidatePath} from "next/cache"
import {getCurrentUser} from "@/lib/actions/auth"
import {createClient} from "@/lib/supabase/crew-server"
import {requestUiLocale} from "@/lib/server-locale"
import {readCompleteRowPages} from "@/lib/complete-row-pages"
import {confirmPromotionReviewRows} from "@/lib/promotion-review-observation"
import {withRequestDeadline} from "@/lib/request-deadline"
import {signedWorkMedia} from "@/lib/crew/signed-work-media"
export const dynamic="force-dynamic"
const messages={
 nl:{title:"Promotieblokkeringen",intro:"Beheer strikes en hef blokkeringen op met een geregistreerde reden.",empty:"Geen sancties geregistreerd.",user:"Gebruiker",strikes:"Strikes",blocks:"Blokkeringen",until:"Geblokkeerd tot",permanent:"Definitief geblokkeerd",active:"Actief",reason:"Reden voor opheffing (minimaal 10 tekens)",unblock:"Blokkering opheffen",back:"Administratie",error:"Gegevens konden niet worden geladen.",retry:"Opnieuw proberen",noTask:"Er zijn geen taken om een referentie aan te koppelen."},
 fr:{title:"Blocages promotion",intro:"Consultez les sanctions et levez un blocage avec une justification enregistrée.",empty:"Aucune sanction enregistrée.",user:"Utilisateur",strikes:"Avertissements",blocks:"Blocages",until:"Bloqué jusqu’au",permanent:"Bloqué définitivement",active:"Actif",reason:"Motif de levée (10 caractères minimum)",unblock:"Lever le blocage",back:"Administration",error:"Impossible de charger les données.",retry:"Réessayer",noTask:"Aucune tâche à laquelle associer une référence."},
 en:{title:"Promotion restrictions",intro:"Review strikes and lift restrictions with an audited reason.",empty:"No restrictions recorded.",user:"User",strikes:"Strikes",blocks:"Blocks",until:"Blocked until",permanent:"Permanently blocked",active:"Active",reason:"Reason for lifting (at least 10 characters)",unblock:"Lift restriction",back:"Administration",error:"Unable to load records.",retry:"Try again",noTask:"There are no tasks to attach a reference to."},
 de:{title:"Promotion-Sperren",intro:"Verwarnungen prüfen und Sperren mit protokollierter Begründung aufheben.",empty:"Keine Sanktionen erfasst.",user:"Benutzer",strikes:"Verwarnungen",blocks:"Sperren",until:"Gesperrt bis",permanent:"Dauerhaft gesperrt",active:"Aktiv",reason:"Grund für die Aufhebung (mindestens 10 Zeichen)",unblock:"Sperre aufheben",back:"Verwaltung",error:"Datensätze konnten nicht geladen werden.",retry:"Erneut versuchen",noTask:"Es gibt keine Aufgabe, der eine Referenz zugeordnet werden kann."}
} as const
async function unblock(form:FormData){
 "use server"
 const actor=await getCurrentUser()
 if(!actor||( !actor.realIsAdmin&&!actor.isOwner)||(!actor.approved&&!actor.isOwner)||(actor.account_blocked&&!actor.isOwner))throw new Error("Admin required")
 const user=String(form.get("user")??"")
 const reason=String(form.get("reason")??"").trim()
 if(!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(user)||reason.length<10)throw new Error("Invalid unblock request")
 const db=await createClient()
 const outcome=await promotionReceipt(()=>db.rpc("upt_admin_unblock_promotion" as never,{p_user:user,p_reason:reason} as never),null)
 if(outcome!=="confirmed")throw Error("Could not lift restriction",{cause:"promotion_moderation_unconfirmed"})
 revalidatePath("/portals/administration/promotion-discipline")
 revalidatePath("/admin/management/promotion-discipline")
 return {saved:true} as const
}
async function registerReference(form:FormData){
 "use server"
 const actor=await getCurrentUser()
 if(!actor||( !actor.realIsAdmin&&!actor.isOwner)||(!actor.approved&&!actor.isOwner)||(actor.account_blocked&&!actor.isOwner))throw new Error("Admin required")
 const task=String(form.get("task_id")??"")
 const file=form.get("reference")
 if(!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(task)||!(file instanceof File)||!["image/jpeg","image/png","image/webp"].includes(file.type)||file.size<1||file.size>10*1024*1024)throw new Error("Invalid reference")
 const db=await createClient()
 const bytes=Buffer.from(await file.arrayBuffer())
 if(bytes.length!==file.size||bytes.length<1||bytes.length>10*1024*1024)throw new Error("Invalid reference image size")
 const isJpeg=bytes.length>=4&&bytes[0]===0xff&&bytes[1]===0xd8&&bytes[2]===0xff
 const isPng=bytes.length>=24&&bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))&&bytes.toString("ascii",12,16)==="IHDR"
 const isWebp=bytes.length>=16&&bytes.toString("ascii",0,4)==="RIFF"&&bytes.toString("ascii",8,12)==="WEBP"
 if(!((file.type==="image/jpeg"&&isJpeg)||(file.type==="image/png"&&isPng)||(file.type==="image/webp"&&isWebp)))throw new Error("Invalid reference image format")
 const sha=createHash("sha256").update(bytes).digest("hex")
 const ext=file.type==="image/png"?"png":file.type==="image/webp"?"webp":"jpg"
 const path=`${actor.id}/promotion-reference/${randomUUID()}.${ext}`
 const upload=await promotionPhotoUpload(()=>db.storage.from("work-media").upload(path,bytes,{contentType:file.type,upsert:false}))
 if(upload==="rejected")throw new Error("Reference upload failed")
 if(upload!=="confirmed")throw new Error("Foto-opslag niet bevestigd. Controleer de referenties voordat je opnieuw uploadt.")
 const expected=promotionPhotoFields(actor.id,task,true,path,sha)
 const receipt=await promotionPhotoReceipt(
  ()=>db.rpc("upt_admin_register_promotion_reference" as never,{p_task:task,p_path:path,p_sha256:sha} as never),
  signal=>db.from("promotion_reference_media" as never).select("id,task_id,created_by,storage_path,sha256")
   .eq("task_id",task).eq("created_by",actor.id).eq("storage_path",path).eq("sha256",sha).retry(false).abortSignal(signal).maybeSingle(),expected)
 if(receipt==="rejected"){await db.storage.from("work-media").remove([path]);throw new Error("Reference registration failed")}
 if(receipt!=="confirmed")throw new Error("Foto-opslag niet bevestigd. Controleer de referenties voordat je opnieuw uploadt.")
 revalidatePath("/portals/administration/promotion-discipline")
 revalidatePath("/admin/management/promotion-discipline")
}
async function reviewEvidence(form:FormData){
 "use server"
 const actor=await getCurrentUser()
 if(!actor||( !actor.realIsAdmin&&!actor.isOwner)||(!actor.approved&&!actor.isOwner)||(actor.account_blocked&&!actor.isOwner))throw new Error("Admin required")
 const evidence=String(form.get("evidence_id")??"")
 const status=String(form.get("status")??"")
 const reason=String(form.get("reason")??"").trim()
 if(!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(evidence)||!["verified","rejected","inconclusive"].includes(status)||reason.length<10)
  throw new Error("Invalid evidence review")
 const db=await createClient()
 const outcome=await promotionReceipt(()=>db.rpc("upt_admin_review_promotion_evidence" as never,{p_evidence:evidence,p_status:status,p_details:reason} as never),null)
 if(outcome!=="confirmed")throw Error("Could not save evidence review",{cause:"promotion_moderation_unconfirmed"})
 revalidatePath("/portals/administration/promotion-discipline")
 revalidatePath("/admin/management/promotion-discipline")
 return {saved:true} as const
}
const reviewPageSize=50
const reviewMaxPage=1000000
const reviewLabels={
 nl:{next:"Volgende pagina",previous:"Vorige pagina",emptyPage:"Op deze pagina staat geen openstaand bewijs meer."},
 fr:{next:"Page suivante",previous:"Page précédente",emptyPage:"Il ne reste aucune preuve en attente sur cette page."},
 en:{next:"Next page",previous:"Previous page",emptyPage:"No pending evidence remains on this page."},
 de:{next:"Nächste Seite",previous:"Vorherige Seite",emptyPage:"Auf dieser Seite gibt es keine offenen Nachweise mehr."},
} as const

export default async function PromotionDisciplinePage({entry="administration",searchParams}:{entry?:"admin"|"administration";searchParams?:Promise<{reviewPage?:string}>}={}){
 const actor=await getCurrentUser()
 if(!actor)redirect("/login")
 if((!actor.realIsAdmin&&!actor.isOwner)||(!actor.approved&&!actor.isOwner)||(actor.account_blocked&&!actor.isOwner))redirect(entry==="admin"?"/unauthorized":"/portals/administration")
 const locale=await requestUiLocale()
 const t=messages[locale]
 const db=await createClient()
 // Restrictions are independent of evidence review. A failed read cannot
 // turn into an empty sanctions list or prevent the evidence from opening.
 const restrictions=withRequestDeadline(4700,signal=>db.rpc("upt_admin_promotion_discipline_list" as never).abortSignal(signal))
  .catch(()=>({data:null,error:true}))
 const requestedPage=(await searchParams)?.reviewPage
 const page=typeof requestedPage==="string"&&/^[1-9]\d{0,6}$/.test(requestedPage)&&Number(requestedPage)<=reviewMaxPage?Number(requestedPage):1
 const first=(page-1)*reviewPageSize
 const listPath=entry==="admin"?"/admin/management/promotion-discipline":"/portals/administration/promotion-discipline"
 const reviewHref=(n:number)=>n===1?listPath:listPath+"?reviewPage="+n
 const reviewCopy=reviewLabels[locale]
 type EvidenceRow={id:string;assignment_id:string;submitted_by:string;submitted_at:string;verification_status:string;verification_details:Record<string,unknown>;storage_path:string|null}
 type ReferenceRow={id:string;task_id:string;storage_path:string;created_at:string}
 type RestrictionRow={user_id:string;strikes:number;suspension_count:number;blocked_until:string|null;permanently_blocked:boolean}
 // The publisher catalogue and the moderation inbox recover independently.
 const taskRequest=withRequestDeadline(4_500,signal=>readCompleteRowPages((from,to)=>db.from("tasks").select("id,title",{count:"exact"})
  .order("created_at",{ascending:false}).order("id").range(from,to).retry(false).abortSignal(signal),
  row=>row?.id,"promotion_task_catalogue_unavailable",signal)).catch(()=>null)
 const result=await withRequestDeadline(4_500,signal=>db.from("promotion_evidence" as never)
  .select("id,assignment_id,submitted_by,submitted_at,verification_status,verification_details,storage_path")
  .in("verification_status",["pending","inconclusive"]).order("submitted_at",{ascending:false}).order("id",{ascending:false})
  .range(first,first+reviewPageSize).retry(false).abortSignal(signal)).catch(()=>({data:null,error:true}))
 const observed=confirmPromotionReviewRows<EvidenceRow>(result.data,result.error,row=>typeof row.assignment_id==="string"&&typeof row.submitted_by==="string"&&
  typeof row.submitted_at==="string"&&(row.verification_status==="pending"||row.verification_status==="inconclusive")&&
  (row.storage_path===null||typeof row.storage_path==="string")?row.id:null)
 const pendingRows=observed?.slice(0,reviewPageSize)??[]
 const nextPage=Boolean(observed&&observed.length>reviewPageSize&&page<reviewMaxPage)
 // Link issuance is optional and bounded. Load proof and reference links
 // independently using the same private, user-scoped bucket.
 const sign=(paths:string[],seconds:number)=>db.storage.from("work-media").createSignedUrls(paths,seconds)
 const proofLinks=signedWorkMedia(pendingRows.flatMap(row=>row.storage_path?[row.storage_path]:[]),sign)
 // References are loaded only for the tasks associated with the visible evidence.
 // This avoids losing an older campaign's reference to a global result limit.
 const evidenceAssignmentIds=[...new Set(pendingRows.map(e=>e.assignment_id))]
 const assignmentResult=evidenceAssignmentIds.length
  ?await withRequestDeadline(3_500,signal=>db.from("task_assignments").select("id,task_id")
   .in("id",evidenceAssignmentIds).retry(false).abortSignal(signal)).catch(()=>({data:null,error:true}))
  :{data:[],error:null}
 const assignmentIds=new Set(evidenceAssignmentIds)
 const referenceAssignments=confirmPromotionReviewRows<{id:string;task_id:string}>(assignmentResult.data,assignmentResult.error,
  row=>row.id&&assignmentIds.has(row.id)&&typeof row.task_id==="string"&&row.task_id?row.id:null)
 const referenceTaskIds=[...new Set((referenceAssignments??[]).map(a=>a.task_id))]
 const referenceResult=referenceTaskIds.length
  ?await withRequestDeadline(3_500,signal=>db.from("promotion_reference_media" as never).select("id,task_id,storage_path,created_at")
   .in("task_id",referenceTaskIds).order("created_at",{ascending:false}).limit(500).retry(false).abortSignal(signal)).catch(()=>({data:null,error:true}))
  :{data:[],error:null}
 const referenceTasks=new Set(referenceTaskIds)
 const observedReferences=confirmPromotionReviewRows<ReferenceRow>(referenceResult.data,referenceResult.error,
  row=>row.task_id&&referenceTasks.has(row.task_id)&&typeof row.storage_path==="string"?row.id:null)
 const referenceUnavailable=referenceAssignments===null||referenceAssignments.length!==assignmentIds.size||observedReferences===null
 const references=referenceUnavailable?[]:observedReferences??[]
 const referenceLinks=signedWorkMedia(references.map(row=>row.storage_path),sign)
 // A reference can be attached to a task regardless of its age. Do not
 // render a truncated or unverified list as a complete set of choices.
 const taskRows=await taskRequest
 const tasksAvailable=!!taskRows?.length
 const taskTitles=new Map(taskRows?.map(task=>[task.id,task.title]))
 const evidenceAssignments=referenceAssignments??[]
 const taskIds=referenceTaskIds
 const taskDetails=taskIds.length
  ?await withRequestDeadline(3_500,signal=>db.from("tasks").select("id,title").in("id",taskIds).retry(false).abortSignal(signal))
   .catch(()=>({data:null,error:true}))
  :{data:[],error:null}
 const requestedTasks=new Set(taskIds)
 const observedTaskDetails=confirmPromotionReviewRows<{id:string;title:string}>(taskDetails.data,taskDetails.error,
  row=>row.id&&requestedTasks.has(row.id)&&typeof row.title==="string"&&row.title.trim()?row.id:null)
 const evidenceTitles=new Map((observedTaskDetails??[]).map(row=>[row.id,row.title]))
 const titleUnavailable=taskIds.some(id=>!evidenceTitles.has(id)&&!taskTitles.has(id))
 const evidenceTaskByAssignment=new Map(evidenceAssignments.map(a=>[a.id,evidenceTitles.get(a.task_id)??taskTitles.get(a.task_id)??a.task_id]))
 const evidenceTaskIdByAssignment=new Map(evidenceAssignments.map(a=>[a.id,a.task_id]))
 const referenceIdsByTask=new Map<string,string[]>()
 for(const reference of references){
  referenceIdsByTask.set(reference.task_id,[...(referenceIdsByTask.get(reference.task_id)??[]),reference.id])
 }
 const [proofUrls,referenceUrlsByPath,{data,error}]=await Promise.all([proofLinks,referenceLinks,restrictions])
 const evidenceUrlById=new Map(pendingRows.map(row=>[row.id,row.storage_path?proofUrls.get(row.storage_path):undefined]))
 const referenceUrlById=new Map(references.map(row=>[row.id,referenceUrlsByPath.get(row.storage_path)]))
 const mediaIncomplete=pendingRows.some(row=>row.storage_path&&!evidenceUrlById.get(row.id))||
  references.some(row=>row.storage_path&&!referenceUrlById.get(row.id))

 const rows=confirmPromotionReviewRows<RestrictionRow>(data,error,row=>typeof row.strikes==="number"&&typeof row.suspension_count==="number"&&typeof row.permanently_blocked==="boolean"?row.user_id:null)
 return <main className="mx-auto max-w-4xl space-y-5 p-4 sm:p-6">
 <Link href={entry==="admin"?"/admin/management":"/portals/administration/modules/marketing"} className="text-sm text-violet-400">← {entry==="admin"?"Admin":t.back}</Link>
 <h1 className="text-2xl font-bold">{t.title}</h1>{(mediaIncomplete||!observed||referenceUnavailable||taskRows===null||!rows||titleUnavailable)&&
  <a className="inline-flex rounded-lg border px-3 py-2 text-sm" href={reviewHref(page)}>{t.retry}</a>
 }{mediaIncomplete&&<aside className="space-y-1 rounded-xl border p-3 text-sm text-amber-600">
  <p role="alert">{({nl:"Niet alle privélinks naar afbeeldingen zijn beschikbaar.",fr:"Certains liens privés vers les images sont indisponibles.",en:"Some private image links are unavailable.",de:"Einige private Bildlinks sind nicht verfügbar."} as const)[locale]}</p>

 </aside>}<section className="space-y-2 rounded-xl border p-4"><h2 className="font-semibold">{({nl:"Bewijs in afwachting van controle",fr:"Preuves en attente de vérification",en:"Evidence awaiting verification",de:"Nachweise zur Überprüfung"} as const)[locale]}</h2>{titleUnavailable&&<p role="alert" className="text-sm text-amber-600">{({nl:"Niet alle taaknamen konden worden geladen.",fr:"Certains noms de tâches n’ont pas pu être chargés.",en:"Some task names could not be loaded.",de:"Einige Aufgabennamen konnten nicht geladen werden."} as const)[locale]}</p>}{!observed?<div><p role="alert">{t.error}</p></div>:pendingRows.length===0?<p className="text-sm text-muted-foreground">{page>1?reviewCopy.emptyPage:({nl:"Geen openstaande bewijzen.",fr:"Aucune preuve en attente.",en:"No pending evidence.",de:"Keine offenen Nachweise."} as const)[locale]}</p>:<ul className="space-y-2">{pendingRows.map(e=><li key={e.id} className="rounded-lg border p-2 text-xs"><p className="font-semibold">{evidenceTaskByAssignment.get(e.assignment_id)??e.assignment_id}</p><p className="break-all text-muted-foreground">{e.submitted_by} · {e.assignment_id}</p><p>{e.verification_status} · {new Date(e.submitted_at).toLocaleString(locale)}</p><p>{String(e.verification_details?.reference_check??"—")}</p><p className="text-amber-600">{({nl:"Niet automatisch geverifieerd: publicatiebewijs en inhoud vereisen onafhankelijke controle.",fr:"Non vérifié automatiquement : la publication et le contenu exigent une vérification indépendante.",en:"Not automatically verified: publication and content require independent review.",de:"Nicht automatisch verifiziert: Veröffentlichung und Inhalt erfordern eine unabhängige Prüfung."} as const)[locale]}</p>{(referenceIdsByTask.get(evidenceTaskIdByAssignment.get(e.assignment_id)??"")??[]).map(refId=>referenceUrlById.get(refId)?<span key={refId} className="ml-3"><a href={referenceUrlById.get(refId)??"#"} target="_blank" rel="noopener noreferrer" className="text-violet-400 underline">{({nl:"Bijhorende referentie (5 min)",fr:"Référence associée (5 min)",en:"Matching reference (5 min)",de:"Zugehörige Referenz (5 Min.)"} as const)[locale]}</a></span>:null)}{evidenceUrlById.get(e.id)&&(referenceIdsByTask.get(evidenceTaskIdByAssignment.get(e.assignment_id)??"")??[]).some(refId=>referenceUrlById.has(refId))&&<PromotionVisualReview locale={locale} evidenceUrl={evidenceUrlById.get(e.id)!} referenceUrls={(referenceIdsByTask.get(evidenceTaskIdByAssignment.get(e.assignment_id)??"")??[]).map(refId=>referenceUrlById.get(refId)).filter((url):url is string=>Boolean(url))}/>} {evidenceUrlById.get(e.id)&&<a href={evidenceUrlById.get(e.id)??"#"} target="_blank" rel="noopener noreferrer" className="text-violet-400 underline">{({nl:"Screenshot bekijken (5 min)",fr:"Voir la capture (5 min)",en:"View screenshot (5 min)",de:"Screenshot ansehen (5 Min.)"} as const)[locale]}</a>}<ConfirmedWriteForm createAction={reviewEvidence} messages={promotionModerationCopy[locale]} className="mt-3 space-y-2 rounded-lg border p-2" submitClassName="rounded bg-violet-600 px-3 py-2 text-white" submitLabel={({nl:"Beoordeling opslaan",fr:"Enregistrer la décision",en:"Save review",de:"Prüfung speichern"} as const)[locale]}>
 <input type="hidden" name="evidence_id" value={e.id}/>
 <label className="block">{({nl:"Beoordeling",fr:"Décision",en:"Review decision",de:"Prüfentscheidung"} as const)[locale]}
 <select name="status" required defaultValue="" className="mt-1 w-full rounded border bg-background p-2">
 <option value="" disabled>{({nl:"Kies een beslissing",fr:"Choisir une décision",en:"Select decision",de:"Entscheidung wählen"} as const)[locale]}</option>
 <option value="verified">{({nl:"Geverifieerd",fr:"Vérifié",en:"Verified",de:"Verifiziert"} as const)[locale]}</option>
 <option value="rejected">{({nl:"Afgewezen",fr:"Rejeté",en:"Rejected",de:"Abgelehnt"} as const)[locale]}</option>
 <option value="inconclusive">{({nl:"Onbeslist",fr:"Non concluant",en:"Inconclusive",de:"Nicht eindeutig"} as const)[locale]}</option>
 </select></label>
 <label className="block">{({nl:"Motivering (minstens 10 tekens)",fr:"Motif (10 caractères minimum)",en:"Reason (at least 10 characters)",de:"Begründung (mindestens 10 Zeichen)"} as const)[locale]}
 <textarea name="reason" required minLength={10} maxLength={2000} className="mt-1 w-full rounded border bg-background p-2"/></label>
 </ConfirmedWriteForm></li>)}</ul>}{(page>1||nextPage)&&<div className="flex flex-wrap gap-4 text-sm">
 {page>1&&<Link className="underline" href={reviewHref(page-1)}>{reviewCopy.previous}</Link>}
 {nextPage&&<Link className="underline" href={reviewHref(page+1)}>{reviewCopy.next}</Link>}
 </div>}</section><section className="space-y-2 rounded-xl border p-4"><h2 className="font-semibold">{({nl:"Geregistreerd promotiemateriaal",fr:"Supports promotionnels enregistrés",en:"Registered promotion media",de:"Registriertes Werbematerial"} as const)[locale]}</h2>{referenceUnavailable?<div><p role="alert">{t.error}</p></div>:references.length===0?<p className="text-sm text-muted-foreground">{({nl:"Nog geen referenties.",fr:"Aucune référence pour le moment.",en:"No references yet.",de:"Noch keine Referenzen."} as const)[locale]}</p>:<ul className="space-y-2">{references.map(r=><li key={r.id} className="rounded-lg border p-2 text-xs"><p>{taskTitles.get(r.task_id)??r.task_id}</p><p className="text-muted-foreground">{new Date(r.created_at).toLocaleString(locale)}</p>{referenceUrlById.get(r.id)&&<a href={referenceUrlById.get(r.id)??"#"} target="_blank" rel="noopener noreferrer" className="text-violet-400 underline">{({nl:"Referentie bekijken (5 min)",fr:"Voir la référence (5 min)",en:"View reference (5 min)",de:"Referenz ansehen (5 Min.)"} as const)[locale]}</a>}</li>)}</ul>}</section><form action={registerReference} className="rounded-xl border p-4"><fieldset disabled={!tasksAvailable} className="space-y-2"><label className="block text-sm">{({nl:"Taak-ID",fr:"ID de tâche",en:"Task ID",de:"Aufgaben-ID"} as const)[locale]}<select name="task_id" required className="mt-1 w-full rounded-lg border bg-background p-2"><option value="">{({nl:"Selecteer een taak",fr:"Sélectionner une tâche",en:"Select a task",de:"Aufgabe auswählen"} as const)[locale]}</option>{taskRows?.map(task=><option key={task.id} value={task.id}>{task.title}</option>)}</select></label>{taskRows===null?<div className="text-xs"><p role="alert">{t.error}</p></div>:!tasksAvailable?<p role="status" className="text-xs">{t.noTask}</p>:null}<label className="block text-sm">{({nl:"Officiële referentieafbeelding",fr:"Image de référence officielle",en:"Official reference image",de:"Offizielles Referenzbild"} as const)[locale]}<input type="file" name="reference" accept="image/jpeg,image/png,image/webp" required className="mt-1 block max-w-full"/></label><button className="rounded-lg bg-violet-600 px-4 py-2 text-white disabled:opacity-50">{({nl:"Referentie registreren",fr:"Enregistrer la référence",en:"Register reference",de:"Referenz registrieren"} as const)[locale]}</button></fieldset></form><p className="text-sm text-muted-foreground">{t.intro}</p>
 {!rows?<div><p role="alert">{t.error}</p></div>:rows.length===0?<p>{t.empty}</p>:<ul className="space-y-3">{rows.map(r=><li key={r.user_id} className="space-y-2 rounded-xl border p-4">
 <p className="break-all text-sm">{t.user}: {r.user_id}</p>
 <p>{t.strikes}: {r.strikes} · {t.blocks}: {r.suspension_count}</p>
 <p>{r.permanently_blocked?t.permanent:r.blocked_until&&new Date(r.blocked_until)>new Date()?t.until+": "+new Date(r.blocked_until).toLocaleDateString(locale):t.active}</p>
 {(r.permanently_blocked||r.blocked_until&&new Date(r.blocked_until)>new Date())&&<ConfirmedWriteForm createAction={unblock} messages={promotionModerationCopy[locale]} className="space-y-2" submitClassName="rounded-lg bg-violet-600 px-4 py-2 text-white" submitLabel={t.unblock}><input type="hidden" name="user" value={r.user_id}/><label className="block text-sm">{t.reason}<textarea name="reason" minLength={10} required className="mt-1 w-full rounded-lg border bg-background p-2"/></label></ConfirmedWriteForm>}
 </li>)}</ul>}
 </main>
}
