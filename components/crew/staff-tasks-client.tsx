"use client"

import {materialFieldCopy} from '@/lib/workplace-material-field-copy'
import {StaffStatusWriteForm} from './staff-material-write-form'
import {ConfirmedWriteForm} from './task-create-form'
import {readChecklistItemPages} from "@/lib/crew/checklist-item-pages"
import {validOperationalChecklistItems} from "@/lib/crew/checklist-read-shapes"
import {checklistCompletionMessages} from '@/lib/crew/checklist-completion-result'

import {browserTimeoutSignal} from '@/lib/browser-timeout-signal'
import {withRequestDeadline} from '@/lib/request-deadline'
import {useEffect,useMemo,useState} from "react"
import Link from "next/link"
import {useRouter} from "next/navigation"
import {createClient} from "@/lib/supabase/crew-client"
import {boundedQueries} from "@/lib/administration/bounded-queries"
import {ResponsibleNotificationFocus} from "@/components/responsible/responsible-notification-focus"
import {findResponsibleNotificationTarget,notificationTargetId,responsibleNotificationUnavailable} from "@/lib/responsible-notification-target"
import {TaskControls} from "@/components/crew/task-controls"
import {taskStatusLabel} from "@/lib/crew-task-copy"
import {staffEquipmentLabel} from "@/lib/staff-equipment-copy"
import {readStaffTaskAttachments,type StaffTaskAttachment} from "@/lib/crew/staff-task-attachments"
import {signedWorkMediaWithExpiry} from "@/lib/crew/signed-work-media"
import {loadStaffEquipmentStatus,staffEquipmentMovements,staffEquipmentNames,type StaffEquipmentMovement,type StaffEquipmentName} from "@/lib/staff-equipment-status"
import {completeOperationalChecklistItem,reopenOperationalChecklistItem,requestInventorySettlement,cancelInventorySettlement} from "@/lib/actions/uptilldawn"
import {activeUiLocale,LANGUAGE_APPLIED_EVENT,type SupportedUiLocale} from "@/lib/locale-preferences"

type TaskContext={task?:unknown;event?:unknown;workplace?:unknown;user?:unknown}
type Task={id:string;user_id:string;portal_scope:string|null;status:string;confirmed_at:string|null;tasks:{id:string;title:string;description:string|null;event_id:string|null;workplace_id:string|null}|null}
type Checklist={id:string;event_id:string;workplace_id:string|null;title:string;description:string|null;kind:string;status:string}
type Item={id:string;checklist_id:string;label:string;required:boolean;requires_photo:boolean;completed_at:string|null;completed_by:string|null;photo_path:string|null}
type Issue={id:string;item_id:string;user_id:string;quantity:number;outstanding_quantity:number;issued_at:string;notes:string|null}
type Request={id:string;issue_id:string;status:string;condition:string;quantity:number;notes:string|null;decision_note:string|null;user_id:string}
type Movement=StaffEquipmentMovement
type Inventory=StaffEquipmentName
const noAttachments:StaffTaskAttachment[]=[]
const noChecklistItems:Item[]=[]
const checklistItemsCopy={
 nl:['Checklistpunten laden…','De checklistpunten konden niet volledig worden geladen.','Checklistpunten opnieuw laden'],
 fr:['Chargement des points de checklist…','Impossible de charger tous les points de checklist.','Recharger les points de checklist'],
 en:['Loading checklist items…','Could not load all checklist items.','Reload checklist items'],
 de:['Checklistenpunkte werden geladen…','Nicht alle Checklistenpunkte konnten geladen werden.','Checklistenpunkte neu laden'],
} as const
const attachmentCopy={
 nl:['Taakbijlagen zijn niet beschikbaar.','Taakbijlagen opnieuw laden'],
 fr:['Les pièces jointes des tâches sont indisponibles.','Recharger les pièces jointes'],
 en:['Task attachments are unavailable.','Reload task attachments'],
 de:['Aufgabenanhänge sind nicht verfügbar.','Aufgabenanhänge neu laden'],
} as const
const translations={
 nl:{title:"Taken",loading:"Taken en werkmateriaal laden…",failed:"Taken konden niet worden geladen.",retry:"Opnieuw proberen",wait:"Taken zijn beschikbaar vanaf de start van je toegewezen shift.",noTasks:"Geen toegewezen taken.",confirm:"Wacht op bevestiging",check:"Operationele checklists",noCheck:"Geen checklists beschikbaar.",done:"KLAAR",open:"OPEN",complete:"PUNT VOLTOOIEN",reopen:"PUNT HEROPENEN",required:"VERPLICHT",photo:"FOTO VERPLICHT",proof:"Bekijk bewijsfoto",material:"Mijn materiaal",noMaterial:"Er staat momenteel geen materiaal op jouw naam.",outstanding:"Uitstaand",pending:"Melding wacht op controle",cancel:"MELDING ANNULEREN",note:"Notitie (optioneel)",quantity:"Aantal verwerken",returned:"RETOUR MELDEN",damaged:"BESCHADIGD MELDEN",missing:"VERMIST MELDEN",history:"Recente materiaalmeldingen",movements:"Recente materiaalmutaties",stateError:"Huidige status is tijdelijk niet beschikbaar.",attachments:"Bijlagen",openFile:"OPENEN",waiting:"Wacht op bevestiging",confirmed:"Bevestigd",event:"Evenement",workplace:"Werkplek",reload:"Vernieuwen"},
 fr:{title:"Tâches",loading:"Chargement des tâches et du matériel…",failed:"Impossible de charger les tâches.",retry:"Réessayer",wait:"Les tâches sont disponibles à partir du début de votre service.",noTasks:"Aucune tâche assignée.",confirm:"En attente de confirmation",check:"Checklists opérationnelles",noCheck:"Aucune checklist disponible.",done:"TERMINÉ",open:"OUVERT",complete:"TERMINER LE POINT",reopen:"ROUVRIR LE POINT",required:"OBLIGATOIRE",photo:"PHOTO OBLIGATOIRE",proof:"Voir la photo",material:"Mon matériel",noMaterial:"Aucun matériel à votre nom.",outstanding:"En attente",pending:"Déclaration en attente de validation",cancel:"ANNULER LA DÉCLARATION",note:"Note (facultatif)",quantity:"Quantité à traiter",returned:"SIGNALER UN RETOUR",damaged:"SIGNALER UN DOMMAGE",missing:"SIGNALER UNE PERTE",history:"Déclarations récentes",movements:"Mouvements récents",stateError:"État temporairement indisponible.",attachments:"Pièces jointes",openFile:"OUVRIR",waiting:"En attente de confirmation",confirmed:"Confirmé",event:"Événement",workplace:"Poste",reload:"Actualiser"},
 en:{title:"Tasks",loading:"Loading tasks and equipment…",failed:"Could not load tasks.",retry:"Try again",wait:"Tasks are available once your assigned shift starts.",noTasks:"No assigned tasks.",confirm:"Awaiting confirmation",check:"Operational checklists",noCheck:"No checklists available.",done:"DONE",open:"OPEN",complete:"COMPLETE ITEM",reopen:"REOPEN ITEM",required:"REQUIRED",photo:"PHOTO REQUIRED",proof:"View evidence photo",material:"My equipment",noMaterial:"No equipment assigned to you.",outstanding:"Outstanding",pending:"Report waiting for review",cancel:"CANCEL REPORT",note:"Note (optional)",quantity:"Quantity",returned:"REPORT RETURN",damaged:"REPORT DAMAGE",missing:"REPORT MISSING",history:"Recent equipment reports",movements:"Recent equipment movements",stateError:"Current status unavailable.",attachments:"Attachments",openFile:"OPEN",waiting:"Awaiting confirmation",confirmed:"Confirmed",event:"Event",workplace:"Workplace",reload:"Refresh"},
 de:{title:"Aufgaben",loading:"Aufgaben und Material werden geladen…",failed:"Aufgaben konnten nicht geladen werden.",retry:"Erneut versuchen",wait:"Aufgaben sind ab Beginn deiner Schicht verfügbar.",noTasks:"Keine Aufgaben zugeteilt.",confirm:"Bestätigung ausstehend",check:"Betriebliche Checklisten",noCheck:"Keine Checklisten verfügbar.",done:"ERLEDIGT",open:"OFFEN",complete:"PUNKT ABSCHLIESSEN",reopen:"PUNKT WIEDER ÖFFNEN",required:"PFLICHT",photo:"FOTO ERFORDERLICH",proof:"Beweisfoto ansehen",material:"Mein Material",noMaterial:"Dir ist aktuell kein Material zugeteilt.",outstanding:"Ausstehend",pending:"Meldung wartet auf Prüfung",cancel:"MELDUNG STORNIEREN",note:"Notiz (optional)",quantity:"Menge bearbeiten",returned:"RÜCKGABE MELDEN",damaged:"SCHADEN MELDEN",missing:"VERLUST MELDEN",history:"Letzte Materialmeldungen",movements:"Letzte Materialbewegungen",stateError:"Status derzeit nicht verfügbar.",attachments:"Anhänge",openFile:"ÖFFNEN",waiting:"Bestätigung ausstehend",confirmed:"Bestätigt",event:"Event",workplace:"Arbeitsplatz",reload:"Aktualisieren"},
} as const

const mediaCopy={
 nl:['Bijlagelinks ophalen…','Sommige bijlagen of bewijsfoto’s zijn nu niet beschikbaar.','Bijlagelinks opnieuw ophalen'],
 fr:['Chargement des liens des pièces jointes…','Certaines pièces jointes ou photos ne sont pas disponibles pour le moment.','Recharger les liens des pièces jointes'],
 en:['Loading attachment links…','Some attachments or evidence photos are unavailable right now.','Reload attachment links'],
 de:['Links zu Anhängen werden geladen…','Einige Anhänge oder Beweisfotos sind zurzeit nicht verfügbar.','Links zu Anhängen neu laden'],
} as const
const noMedia=new Map<string,string>()

const settlementCopy={
 nl:['Materiaalstatus laden…','De materiaalstatus is niet beschikbaar. Een melding maken of annuleren kan pas na controle.','Materiaalstatus opnieuw controleren'],
 fr:['Chargement du statut du matériel…','Le statut du matériel est indisponible. Vérifiez-le avant de créer ou d’annuler une déclaration.','Revérifier le statut du matériel'],
 en:['Loading equipment status…','Equipment status is unavailable. Check it before submitting or cancelling a report.','Check equipment status again'],
 de:['Materialstatus wird geladen…','Der Materialstatus ist nicht verfügbar. Prüfe ihn, bevor du eine Meldung sendest oder stornierst.','Materialstatus erneut prüfen'],
} as const

const equipmentCopy={
 nl:['Een deel van de materiaalinformatie kon niet worden geladen.','Materiaal opnieuw laden'],
 fr:['Impossible de charger certaines informations sur le matériel.','Recharger le matériel'],
 en:['Could not load some equipment information.','Reload equipment information'],
 de:['Einige Materialinformationen konnten nicht geladen werden.','Materialinformationen neu laden'],
} as const

export function StaffTasksClient({userId,context}:{userId:string;context?:TaskContext}){
 const db=useMemo(()=>createClient(),[])
 const router=useRouter()
 const [locale,setLocale]=useState<SupportedUiLocale>("nl")
 const [reload,setReload]=useState(0)
 const [loading,setLoading]=useState(true)
 const [error,setError]=useState(false)
 const [active,setActive]=useState(false)
 const [hasOpenAssigned,setHasOpenAssigned]=useState(false)
 const [assignments,setAssignments]=useState<Task[]>([])
 const [checklists,setChecklists]=useState<Checklist[]>([])
 const [checklistRetry,setChecklistRetry]=useState(0)
 const [checklistList,setChecklistList]=useState<{scope:string;attempt:number;rows:Item[]|null}|null>(null)
 const checklistIds=useMemo(()=>checklists.map(row=>row.id),[checklists])
 const [issues,setIssues]=useState<Issue[]>([])
 const [inventory,setInventory]=useState<Inventory[]>([])
 const [requests,setRequests]=useState<Request[]>([])
 const [movements,setMovements]=useState<Movement[]>([])
 const [equipmentVerified,setEquipmentVerified]=useState<string|null>(null)
 const [equipmentRetry,setEquipmentRetry]=useState(0)
 const [equipmentFailed,setEquipmentFailed]=useState(false)
 const [equipmentBusy,setEquipmentBusy]=useState(false)
 const taskKey=JSON.stringify([userId,reload])
 const checklistReading=checklistIds.length>0&&(checklistList?.scope!==taskKey||checklistList.attempt!==checklistRetry)
 const checklistFailed=!checklistReading&&checklistIds.length>0&&checklistList?.rows===null
 const checklistItems=checklistReading?noChecklistItems:checklistList?.scope===taskKey?checklistList.rows??noChecklistItems:noChecklistItems
 const [activeTaskKey,setActiveTaskKey]=useState<string|null>(null)
 const [settlementRetry,setSettlementRetry]=useState(0)
 const equipmentKey=JSON.stringify([taskKey,settlementRetry])
 const [settlementFailedKey,setSettlementFailedKey]=useState<string|null>(null)
 const [attachmentRetry,setAttachmentRetry]=useState(0)
 const [attachmentList,setAttachmentList]=useState<{scope:string;attempt:number;rows:StaffTaskAttachment[]|null}|null>(null)
 const attachmentFailed=attachmentList?.scope===taskKey&&attachmentList.attempt===attachmentRetry&&attachmentList.rows===null
 const attachments=attachmentList?.scope===taskKey?attachmentList.rows??noAttachments:noAttachments
 const taskIds=useMemo(()=>assignments.flatMap(row=>row.tasks?[row.tasks.id]:[]),[assignments])
 const initialMediaRead=(taskIds.length>0&&attachmentList?.scope!==taskKey)||
  (checklistIds.length>0&&checklistList?.scope!==taskKey)
 const [mediaRetry,setMediaRetry]=useState(0)
 const [signedMedia,setSignedMedia]=useState<{scope:string;attempt:number;urls:Map<string,string>;expiresAt:number}|null>(null)
 const paths=useMemo(()=>[...new Set([
  ...attachments.map(x=>x.storage_path),...checklistItems.map(x=>x.photo_path||""),
 ].filter(Boolean))],[attachments,checklistItems])
 const currentMedia=activeTaskKey===taskKey&&signedMedia?.scope===taskKey?signedMedia:null
 const urls=currentMedia?.urls??noMedia
 useEffect(()=>{const f=()=>setLocale(activeUiLocale());f();window.addEventListener(LANGUAGE_APPLIED_EVENT,f);return()=>window.removeEventListener(LANGUAGE_APPLIED_EVENT,f)},[])
 useEffect(()=>{
  let alive=true
  void(async()=>{
   try{
    const signal=browserTimeoutSignal(14_000)
    // First enforce the same active-shift and open membership gates as the
    // original server task view. All reads use signed browser JWT and RLS.
    const [events,memberships,shifts]=await boundedQueries([
     db.from("events").select("id,end_at").neq("status","archived").gte("end_at",new Date().toISOString()).abortSignal(signal),
     db.from("event_members").select("event_id").eq("user_id",userId).abortSignal(signal),
     db.from("shifts").select("event_id,workplace_id,scheduled_start,scheduled_end").eq("user_id",userId).neq("status","cancelled").abortSignal(signal),
    ],2)
    if(events.error||memberships.error||shifts.error)throw Error("Work shift authorization unavailable")
    const now=Date.now()
    const ids=new Set((events.data??[]).filter(row=>Date.parse(row.end_at)>=now).map(row=>row.id))
    const assignedOpen=new Set((memberships.data??[]).filter(row=>ids.has(row.event_id)).map(row=>row.event_id))
    const open=assignedOpen.size>0
    const current=(shifts.data??[]).filter(row=>assignedOpen.has(row.event_id)&&Date.parse(row.scheduled_start)<=now&&Date.parse(row.scheduled_end)>=now)
    if(!alive)return
    setHasOpenAssigned(open);setActive(current.length>0)
    if(!open||!current.length){
     setAssignments([]);setChecklists([]);setActiveTaskKey(null)
     setLoading(false);setError(false);return
    }
    const eventIds=new Set(current.map(row=>row.event_id))
    const [tasks,checks]=await boundedQueries([
     db.from("task_assignments").select("id,user_id,portal_scope,status,confirmed_at,tasks(id,title,description,event_id,workplace_id)").eq("user_id",userId).or("portal_scope.is.null,portal_scope.eq.event_operations").order("created_at").abortSignal(signal),
     db.from("operational_checklists").select("id,event_id,workplace_id,title,description,kind,status").in("event_id",[...eventIds]).order("created_at",{ascending:false}).abortSignal(signal),
    ],2)
    if(tasks.error||checks.error)throw Error("Staff task read unavailable")
    const ownTasks=(tasks.data??[]).filter(row=>row.user_id===userId&&
     (row.portal_scope===null||row.portal_scope==="event_operations")&&row.tasks?.event_id&&eventIds.has(row.tasks.event_id)) as Task[]
    const checkRows=(checks.data??[]).filter(row=>eventIds.has(row.event_id)) as Checklist[]
    if(!alive)return
    setAssignments(ownTasks);setChecklists(checkRows)
    setActiveTaskKey(taskKey)
    setLoading(false);setError(false)
   }catch{if(alive){setError(true);setLoading(false)}}
  })()
  return()=>{alive=false}
 },[db,userId,taskKey])
 // Verify all checklist pages before enabling any item controls. A second
 // page failure is not an empty or complete list, and does not hide tasks.
 useEffect(()=>{
  if(!active||loading||error||activeTaskKey!==taskKey||!checklistIds.length)return
  const controller=new AbortController()
  const finish=(rows:Item[]|null)=>{
   if(!controller.signal.aborted)setChecklistList({scope:taskKey,attempt:checklistRetry,rows})
  }
  void withRequestDeadline(7000,signal=>readChecklistItemPages(checklistIds,(ids,from,to)=>db.from("checklist_items")
   .select("id,checklist_id,label,required,requires_photo,completed_at,completed_by,photo_path")
   .in("checklist_id",ids).order("sort_order").order("id").range(from,to).retry(false).abortSignal(signal)),
   controller.signal).then(rows=>finish(validOperationalChecklistItems(rows)?rows:null),()=>finish(null))
  return()=>controller.abort()
 },[db,active,loading,error,activeTaskKey,taskKey,checklistIds,checklistRetry])
 // Attachment metadata is optional; the signed task and checklist controls
 // remain usable. A retry rereads metadata, not assignments or writes.
 useEffect(()=>{
  if(!active||loading||error||activeTaskKey!==taskKey||!taskIds.length)return
  const controller=new AbortController()
  const finish=(rows:StaffTaskAttachment[]|null)=>{
   if(!controller.signal.aborted)setAttachmentList({scope:taskKey,attempt:attachmentRetry,rows})
  }
  void readStaffTaskAttachments(taskIds,signal=>db.from("work_attachments")
   .select("id,task_id,storage_path").in("task_id",taskIds).order("created_at").retry(false).abortSignal(signal),
   controller.signal).then(finish,()=>finish(null))
  return()=>controller.abort()
 },[db,active,loading,error,activeTaskKey,taskKey,taskIds,attachmentRetry])
 // The issued paths belong to the currently verified tasks and checklists.
 // Independent link recovery never reloads tasks or bypasses Storage access.
 useEffect(()=>{
  if(!active||loading||error||activeTaskKey!==taskKey||!paths.length||initialMediaRead)return
  let alive=true, expiry:ReturnType<typeof setTimeout>|undefined
  const result=signedWorkMediaWithExpiry(paths,
   (batch,seconds)=>db.storage.from("work-media").createSignedUrls(batch,seconds),3500)
   .catch(()=>({urls:noMedia,expiresAt:0}))
  void result.then(({urls,expiresAt})=>{
   if(!alive)return
   const snapshot={scope:taskKey,attempt:mediaRetry,urls,expiresAt}
   setSignedMedia(snapshot)
   if(urls.size)expiry=setTimeout(()=>setSignedMedia(current=>current===snapshot
    ?{...snapshot,urls:noMedia}:current),Math.max(0,expiresAt-Date.now()))
  })
  return()=>{alive=false;clearTimeout(expiry)}
 },[db,active,loading,error,activeTaskKey,taskKey,paths,mediaRetry,initialMediaRead])
 // An unverified material read must not take working tasks and checklists down.
 // Recheck only signed reads; the retry never resubmits a material report.
 useEffect(()=>{
  if(!active||loading||error||activeTaskKey!==taskKey)return
  const controller=new AbortController()
  void loadStaffEquipmentStatus(userId,
   signal=>db.from("inventory_issues").select("id,item_id,user_id,quantity,outstanding_quantity,issued_at,notes").eq("user_id",userId).order("issued_at",{ascending:false}).limit(200).retry(false).abortSignal(signal),
   signal=>db.from("inventory_settlement_requests").select("id,issue_id,status,condition,quantity,notes,decision_note,user_id").eq("user_id",userId).order("created_at",{ascending:false}).limit(100).retry(false).abortSignal(signal),
   controller.signal,
  ).then(([issueRows,requestRows])=>{
   if(controller.signal.aborted)return
   setInventory([]);setMovements([]);setEquipmentFailed(false);setEquipmentBusy(false)
   setIssues(issueRows);setRequests(requestRows);setEquipmentVerified(equipmentKey)
  },()=>{
   if(!controller.signal.aborted)setSettlementFailedKey(equipmentKey)
  })
  return()=>controller.abort()
 },[db,userId,taskKey,equipmentKey,activeTaskKey,active,loading,error])
 // Names and movement history are contextual, not authorization or open
 // settlement state. Neither an outage nor a retry here should hide tasks.
 useEffect(()=>{
  if(!active||loading||error||equipmentVerified!==equipmentKey)return
  const controller=new AbortController()
  void Promise.all([
   withRequestDeadline(3500,signal=>db.from("inventory_items").select("id,name").eq("is_active",true).order("name").retry(false).abortSignal(signal),controller.signal).catch(()=>null),
   withRequestDeadline(3500,signal=>db.from("inventory_movements").select("id,item_id,movement_type,notes,created_at,quantity").order("created_at",{ascending:false}).limit(10).retry(false).abortSignal(signal),controller.signal).catch(()=>null),
  ]).then(([materials,history])=>{
   if(controller.signal.aborted)return
   const names=staffEquipmentNames(materials),movements=staffEquipmentMovements(history)
   if(names)setInventory(names)
   if(movements)setMovements(movements)
   setEquipmentFailed(!names||!movements)
   setEquipmentBusy(false)
  })
  return()=>controller.abort()
 },[db,active,loading,error,equipmentVerified,equipmentKey,equipmentRetry])
 const t=translations[locale]
 const equipmentFields=materialFieldCopy[locale]
 const [equipmentNotice,retryEquipment]=equipmentCopy[locale]
 const [settlementLoading,settlementNotice,retrySettlement]=settlementCopy[locale]
 const [mediaLoading,mediaUnavailable,retryMedia]=mediaCopy[locale]
 const [attachmentUnavailable,retryAttachments]=attachmentCopy[locale]
 const [itemsLoading,itemsUnavailable,retryItems]=checklistItemsCopy[locale]
 const mediaInFlight=currentMedia?.attempt!==mediaRetry
 const renewMedia=()=>setMediaRetry(n=>n+1)
 const mediaLinkClick=(event:React.MouseEvent<HTMLAnchorElement>)=>{
  if(!currentMedia||Date.now()>=currentMedia.expiresAt){event.preventDefault();if(!mediaInFlight)renewMedia()}
 }
 const refresh=()=>{setReload(x=>x+1);router.refresh()}
 const complete=async(fd:FormData)=>{const result=await completeOperationalChecklistItem(fd);if(result&&'saved' in result&&result.saved===true)refresh();return result}
 const completionCopy=checklistCompletionMessages(locale)
 // Notification context can only select a row from the signed, currently visible set.
 const requested=notificationTargetId(context?.task)
 const exact=!loading&&!error&&active&&context&&(context.user===undefined||notificationTargetId(context.user)===userId)
  ?findResponsibleNotificationTarget(assignments,requested,context,row=>row.tasks):undefined
 const anchor=exact&&requested?"task-"+requested:null
 const liveTasks=exact?[exact,...assignments.filter(row=>row!==exact)]:assignments
 const recheckChecklist=()=>setChecklistRetry(n=>n+1)
 const recheckSettlement=()=>setSettlementRetry(n=>n+1)
 const pending=new Map(requests.filter(x=>x.status==="pending").map(x=>[x.issue_id,x]))
 const inventoryById=new Map(inventory.map(x=>[x.id,x.name]))
 return <main data-staff-tasks-hydrated="true" className="space-y-5 p-4 pb-24 md:p-8">
  <header className="flex justify-between gap-3"><h1 className="text-3xl font-black">{t.title}</h1><button type="button" className="rounded-lg border px-3 py-2 text-sm" onClick={()=>{setLoading(true);refresh()}}>{t.reload}</button></header>
  {loading?<p role="status">{t.loading}</p>:null}
  {error?<p role="alert">{t.failed} <button type="button" className="underline" onClick={()=>{setError(false);setLoading(true);refresh()}}>{t.retry}</button></p>:null}
  {anchor?<ResponsibleNotificationFocus anchor={anchor}/>:null}
  {!loading&&!error&&context?.task!==undefined&&!anchor?<p role="status" data-staff-task-target-unavailable>{responsibleNotificationUnavailable[locale]}</p>:null}
  {!loading&&!error&&!hasOpenAssigned?<p className="text-muted-foreground">{t.wait} <Link prefetch={false} href="/events" className="underline">{t.event}</Link></p>:null}
  {!loading&&!error&&hasOpenAssigned&&!active?<p className="rounded-xl border p-4 text-muted-foreground">{t.wait}</p>:null}
  {!loading&&!error&&active?<div className="space-y-5">
   {attachmentFailed?<p role="status" data-staff-attachment-list-retry data-no-translate className="text-sm text-muted-foreground">
    {attachmentUnavailable}{' '}<button type="button" className="underline" onClick={()=>setAttachmentRetry(n=>n+1)}>{retryAttachments}</button>
   </p>:null}
   {activeTaskKey===taskKey&&paths.length>0&&(mediaInFlight||paths.some(path=>!urls.has(path)))?<p role="status" data-staff-media-retry data-no-translate className="text-sm text-muted-foreground">
    {mediaInFlight?mediaLoading:<>{mediaUnavailable}{' '}<button type="button" className="underline" onClick={renewMedia}>{retryMedia}</button></>}
   </p>:null}
   {liveTasks.length===0?<p>{t.noTasks}</p>:liveTasks.map(row=><article key={row.id} id={row===exact&&anchor?anchor:undefined} tabIndex={row===exact?-1:undefined} className="scroll-mt-24 space-y-3 rounded-xl border p-4">
    <h2 className="font-bold">{row.tasks?.title}</h2>
    <p className="whitespace-pre-wrap text-sm">{row.tasks?.description}</p>
    <p className="text-xs text-muted-foreground">{row.confirmed_at?t.confirmed:t.waiting} · {taskStatusLabel(locale,row.status)}</p>
    {attachments.filter(x=>x.task_id===row.tasks?.id).length>0?<div className="flex flex-wrap gap-2">
     {attachments.filter(x=>x.task_id===row.tasks?.id).map(att=>urls.has(att.storage_path)
      ?<a key={att.id} href={urls.get(att.storage_path)} onClick={mediaLinkClick} target="_blank" rel="noreferrer" className="rounded-lg border px-3 py-2 text-sm">{t.openFile}</a>
      :null)}
    </div>:null}
    <TaskControls id={row.id} userId={userId} confirmed={Boolean(row.confirmed_at)} locale={locale} onSaved={refresh}/>
   </article>)}
   <section className="space-y-3 rounded-xl border p-4"><h2 className="text-xl font-bold">{t.check}</h2>
    {checklistReading?<p role="status" data-no-translate>{itemsLoading}</p>:checklistFailed?
     <p role="alert" data-staff-checklist-items-retry data-no-translate>{itemsUnavailable}{' '}
      <button type="button" className="underline" onClick={()=>setChecklistRetry(n=>n+1)}>{retryItems}</button>
     </p>:null}
    {checklists.length===0?<p className="text-sm text-muted-foreground">{t.noCheck}</p>:checklists.map(check=><article key={check.id} className="space-y-3 rounded-lg border p-3">
     <div><h3 className="font-semibold">{check.title}</h3>{check.description?<p className="text-sm">{check.description}</p>:null}<p className="text-xs text-muted-foreground">{check.kind} · {check.status}</p></div>
     {checklistItems.filter(item=>item.checklist_id===check.id).map(item=><div key={item.id} className="space-y-2 rounded-lg border p-3">
      <p className={item.completed_at?"line-through opacity-70":"font-semibold"}>{item.label}</p>
      <p className="text-xs">{item.required?t.required:""} {item.requires_photo?t.photo:""} {item.completed_at?t.done:t.open}</p>
      {item.photo_path&&urls.has(item.photo_path)?<a className="underline text-sm" href={urls.get(item.photo_path)} onClick={mediaLinkClick} target="_blank" rel="noreferrer">{t.proof}</a>:null}
      {check.status!=="completed"&&!item.completed_at?<ConfirmedWriteForm createAction={complete} messages={completionCopy} className="flex flex-wrap gap-2" submitLabel={t.complete} submitClassName="rounded-lg bg-emerald-600 px-3 py-2 font-semibold text-white">
       <input type="hidden" name="item_id" value={item.id}/>
       {item.requires_photo?<input type="file" name="photo" required aria-label={t.photo} accept="image/jpeg,image/png,image/webp" className="rounded border p-2"/>:null}
      </ConfirmedWriteForm>:null}
      {check.status!=="completed"&&item.completed_at&&item.completed_by===userId?<StaffStatusWriteForm kind="checklist" locale={locale} action={reopenOperationalChecklistItem} onSaved={recheckChecklist} onCheck={recheckChecklist}>
       <input type="hidden" name="item_id" value={item.id}/>
       <button className="rounded-lg border px-3 py-2 text-sm">{t.reopen}</button>
      </StaffStatusWriteForm>:null}
     </div>)}
    </article>)}
   </section>
   <section className="space-y-3 rounded-xl border p-4"><h2 className="text-xl font-bold">{t.material}</h2>
    {equipmentVerified!==equipmentKey?(settlementFailedKey===equipmentKey
     ?<p role="alert" data-staff-settlement-retry data-no-translate>{settlementNotice}{' '}<button type="button" className="underline" onClick={recheckSettlement}>{retrySettlement}</button></p>
     :<p role="status" data-no-translate>{settlementLoading}</p>):<>
    {equipmentVerified===equipmentKey&&equipmentFailed&&<div role="status" data-staff-equipment-retry className="text-sm text-muted-foreground" data-no-translate>
      {equipmentNotice}{' '}<button type="button" className="underline" disabled={equipmentBusy}
        onClick={()=>{setEquipmentBusy(true);setEquipmentRetry(n=>n+1)}}>{retryEquipment}</button>
    </div>}
    {issues.filter(x=>x.outstanding_quantity>0).length===0?<p className="text-sm text-muted-foreground">{t.noMaterial}</p>:issues.filter(x=>x.outstanding_quantity>0).map(issue=><article key={issue.id} className="space-y-3 rounded-lg border p-3">
     <h3 className="font-semibold">{inventoryById.get(issue.item_id)||t.material}</h3>
     <p className="text-sm">{t.outstanding}: {issue.outstanding_quantity}/{issue.quantity}</p>
     {issue.notes?<p className="text-sm text-muted-foreground">{issue.notes}</p>:null}
     {pending.has(issue.id)?<div><p className="text-sm">{t.pending}: {staffEquipmentLabel(locale,pending.get(issue.id)?.condition??"")} · {pending.get(issue.id)?.quantity}</p>
      <StaffStatusWriteForm locale={locale} action={cancelInventorySettlement} onSaved={recheckSettlement} onCheck={recheckSettlement}>
       <input type="hidden" name="request_id" value={pending.get(issue.id)!.id}/>
       <button className="rounded-lg border px-3 py-2">{t.cancel}</button>
      </StaffStatusWriteForm>
     </div>:<StaffStatusWriteForm locale={locale} action={requestInventorySettlement} onSaved={recheckSettlement} onCheck={recheckSettlement} className="space-y-2">
      <input type="hidden" name="issue_id" value={issue.id}/>
      <div className="flex gap-2">
       <div className="grid min-w-0 content-start gap-1 text-sm">
        <label className="grid gap-1"><span>{t.quantity}</span><input name="quantity" type="number" min="1" max={issue.outstanding_quantity} defaultValue={issue.outstanding_quantity} required aria-describedby={`equipment-${issue.id}-quantity`} className="w-28 rounded border bg-background p-2"/></label>
        <span id={`equipment-${issue.id}-quantity`} data-no-translate className="max-w-32 text-xs text-muted-foreground">{equipmentFields.quantity[1]}</span>
       </div>
       <div className="grid min-w-0 flex-1 content-start gap-1 text-sm">
        <label className="grid min-w-0 gap-1"><span>{t.note}</span><input name="notes" maxLength={1000} aria-describedby={`equipment-${issue.id}-note`} className="min-w-0 rounded border bg-background p-2"/></label>
        <span id={`equipment-${issue.id}-note`} data-no-translate className="text-xs text-muted-foreground">{equipmentFields.note[1]}</span>
       </div>
      </div>
      <div className="flex flex-wrap gap-2">
       <button name="condition" value="returned" className="rounded-lg border p-2">{t.returned}</button>
       <button name="condition" value="damaged" className="rounded-lg border p-2 text-amber-500">{t.damaged}</button>
       <button name="condition" value="missing" className="rounded-lg border p-2 text-red-500">{t.missing}</button>
      </div>
     </StaffStatusWriteForm>}
    </article>)}
    {requests.some(x=>x.status!=="pending")?<details className="rounded-lg border p-3"><summary>{t.history}</summary>
     {requests.filter(x=>x.status!=="pending").slice(0,5).map(req=><p key={req.id} className="text-sm">{inventoryById.get(issues.find(i=>i.id===req.issue_id)?.item_id||"")||t.material} · {staffEquipmentLabel(locale,req.condition)} · {req.quantity} · {staffEquipmentLabel(locale,req.status)}</p>)}
    </details>:null}
    {movements.length>0?<details data-staff-equipment-movements className="rounded-lg border p-3"><summary>{t.movements}</summary>
     {movements.map(row=><p key={row.id} className="text-sm">{inventoryById.get(row.item_id)||t.material} · {staffEquipmentLabel(locale,row.movement_type)} · {row.quantity} · {new Date(row.created_at).toLocaleString(locale)}</p>)}
    </details>:null}
    </>}
   </section>
  </div>:null}
 </main>
}
