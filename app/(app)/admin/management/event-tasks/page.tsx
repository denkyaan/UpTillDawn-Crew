import {confirmAdditionalTaskAssignment,confirmEventTaskEdit,confirmTaskAssignmentRemoval} from '@/lib/crew/task-assignment-confirmation'
import {TaskCreateForm} from '@/components/crew/task-create-form'
import Link from "next/link"
import {createTask} from "@/lib/actions/uptilldawn"
import {redirect} from "next/navigation"
import {revalidatePath} from "next/cache"
import {getCurrentUser} from "@/lib/actions/auth"
import {createClient} from "@/lib/supabase/crew-server"
import {eventTasksHref,eventTasksUseOfficeContext,officeEventTasksPath,officeEventTasksView} from "@/lib/event-tasks-workspace"
import {requestQueryOnce,withRequestDeadline} from "@/lib/request-deadline"
import {requestUiLocale} from "@/lib/server-locale"

export const dynamic="force-dynamic"
const copy={
 nl:{title:"Evenementtaken en promotie",intro:"Bekijk evenementtaken vanuit Admin. Nieuwe taken en toewijzingen beheer je via het bestaande taakbeheer.",tasks:"Taakbeheer openen",empty:"Geen evenementtaken gevonden.",error:"Taken konden niet geladen worden.",next:"Volgende",previous:"Vorige",back:"Centraal beheer",event:"Evenement",all:"Alle evenementen",filter:"Filter",clear:"Wissen",eventError:"Evenementen konden niet geladen worden.",create:"Taak aanmaken",name:"Taaknaam",description:"Omschrijving",member:"Medewerkers",selectMember:"Kies één of meerdere medewerkers",unavailable:"Geen beschikbare medewerkers gevonden.",directoryError:"Medewerkers konden niet geladen worden.",assigned:"Toegewezen medewerkers",assign:"Medewerker toevoegen",remove:"Verwijderen",assignmentError:"Toewijzingen konden niet geladen worden.",status:"Status",progress:"Voortgang",confirmed:"Bevestigd",edit:"Taak bewerken",save:"Wijzigingen opslaan"},
 fr:{title:"Tâches événementielles et promotion",intro:"Consultez les tâches événementielles depuis Admin. Gérez les tâches et affectations dans le module existant.",tasks:"Ouvrir les tâches",empty:"Aucune tâche événementielle.",error:"Chargement des tâches impossible.",next:"Suivant",previous:"Précédent",back:"Gestion centrale",event:"Événement",all:"Tous les événements",filter:"Filtrer",clear:"Effacer",eventError:"Chargement des événements impossible.",create:"Créer une tâche",name:"Nom de la tâche",description:"Description",member:"Membres",selectMember:"Choisissez un ou plusieurs membres",unavailable:"Aucun membre disponible.",directoryError:"Impossible de charger les membres.",assigned:"Membres affectés",assign:"Ajouter un membre",remove:"Supprimer",assignmentError:"Impossible de charger les affectations.",status:"Statut",progress:"Progression",confirmed:"Confirmé",edit:"Modifier la tâche",save:"Enregistrer"},
 en:{title:"Event tasks and promotion",intro:"Review event tasks in Admin. Create tasks and manage assignments in the existing task manager.",tasks:"Open task management",empty:"No event tasks found.",error:"Unable to load tasks.",next:"Next",previous:"Previous",back:"Central management",event:"Event",all:"All events",filter:"Filter",clear:"Clear",eventError:"Unable to load events.",create:"Create task",name:"Task name",description:"Description",member:"Members",selectMember:"Select one or more members",unavailable:"No available members found.",directoryError:"Unable to load members.",assigned:"Assigned members",assign:"Add member",remove:"Remove",assignmentError:"Unable to load assignments.",status:"Status",progress:"Progress",confirmed:"Confirmed",edit:"Edit task",save:"Save changes"},
 de:{title:"Eventaufgaben und Promotion",intro:"Eventaufgaben in Admin ansehen. Aufgaben und Zuweisungen in der bestehenden Aufgabenverwaltung bearbeiten.",tasks:"Aufgabenverwaltung öffnen",empty:"Keine Eventaufgaben gefunden.",error:"Aufgaben konnten nicht geladen werden.",next:"Weiter",previous:"Zurück",back:"Zentrale Verwaltung",event:"Event",all:"Alle Events",filter:"Filtern",clear:"Löschen",eventError:"Events konnten nicht geladen werden.",create:"Aufgabe erstellen",name:"Aufgabenname",description:"Beschreibung",member:"Mitarbeiter",selectMember:"Einen oder mehrere Mitarbeiter wählen",unavailable:"Keine verfügbaren Mitarbeiter gefunden.",directoryError:"Mitarbeiter konnten nicht geladen werden.",assigned:"Zugewiesene Mitarbeiter",assign:"Mitarbeiter hinzufügen",remove:"Entfernen",assignmentError:"Zuweisungen konnten nicht geladen werden.",status:"Status",progress:"Fortschritt",confirmed:"Bestätigt",edit:"Aufgabe bearbeiten",save:"Änderungen speichern"},
} as const

const officeIntro={
 nl:'Maak evenementtaken aan, bewerk ze en volg toewijzingen op vanuit Administratie.',
 fr:'Créez ou modifiez les tâches événementielles et suivez les affectations depuis Administration.',
 en:'Create or edit event tasks and track assignments from Administration.',
 de:'Veranstaltungsaufgaben in der Verwaltung erstellen, bearbeiten und Zuweisungen verfolgen.',
} as const

const assignmentChoiceCopy={
 nl:['Kies een medewerker','Alle beschikbare medewerkers zijn al toegewezen.'],
 fr:['Choisir un membre','Tous les membres disponibles sont déjà affectés.'],
 en:['Choose a crew member','All available crew are already assigned.'],
 de:['Mitarbeiter wählen','Alle verfügbaren Mitarbeiter sind bereits zugewiesen.'],
} as const

const eventScopeCopy={
 nl:['Het gekozen evenement is niet beschikbaar.','Het gekozen evenement kon niet worden gecontroleerd.','Opnieuw proberen'],
 fr:['L’événement sélectionné est indisponible.','Impossible de vérifier l’événement sélectionné.','Réessayer'],
 en:['The selected event is unavailable.','Could not verify the selected event.','Try again'],
 de:['Das ausgewählte Event ist nicht verfügbar.','Das ausgewählte Event konnte nicht überprüft werden.','Erneut versuchen'],
} as const

const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
async function updateAssignment(form:FormData){
 "use server"
 const actor=await getCurrentUser()
 if(!actor||(!actor.realIsAdmin&&!actor.isOwner)||(!actor.approved&&!actor.isOwner)||actor.account_blocked)throw new Error("Admin authorization required")
 const task=String(form.get("task_id")??"")
 const user=String(form.get("user_id")??"")
 const assignment=String(form.get("assignment_id")??"")
 const remove=form.get("operation")==="remove"
 if(remove?!uuid.test(assignment):!uuid.test(task)||!uuid.test(user))throw new Error("Invalid assignment input")
 const db=await createClient()
 if(remove){
  const target=await withRequestDeadline(6000,signal=>db.from("task_assignments")
   .select("id,tasks(event_id)").eq("id",assignment).retry(false).abortSignal(signal).maybeSingle())
  if(target.error!==null||target.data?.id!==assignment||!target.data.tasks?.event_id)throw Error("Event task required")
  if(!await confirmTaskAssignmentRemoval(()=>db.rpc("upt_remove_task_assignment",{p_assignment:assignment})))
   throw Error("Task assignment update failed")
 }else{
  const target=await withRequestDeadline(6000,signal=>db.from("tasks").select("id,event_id")
   .eq("id",task).retry(false).abortSignal(signal).maybeSingle())
  if(target.error!==null||target.data?.id!==task||!target.data.event_id)throw Error("Event task required")
  if(!await confirmAdditionalTaskAssignment(task,user,
   (id,recipient)=>db.rpc("upt_assign_task",{p_task:id,p_user:recipient}),
   (id,recipient,signal)=>db.from("task_assignments").select("id,task_id,user_id")
    .eq("task_id",id).eq("user_id",recipient).retry(false).abortSignal(signal).maybeSingle(),
  ))throw Error("Task assignment update failed")
 }
 revalidatePath("/admin/management/event-tasks")
 revalidatePath(officeEventTasksPath)
 revalidatePath("/tasks")
 return {saved:true} as const
}
async function editEventTask(form:FormData){
 "use server"
 const actor=await getCurrentUser()
 if(!actor||(!actor.realIsAdmin&&!actor.isOwner)||(!actor.approved&&!actor.isOwner)||actor.account_blocked)throw new Error("Admin authorization required")
 const task=String(form.get("task_id")??"")
 const title=String(form.get("title")??"").trim()
 const description=String(form.get("description")??"")
 if(!uuid.test(task)||!title||title.length>200||description.length>4000)throw new Error("Invalid task details")
 const db=await createClient()
 if(!await confirmEventTaskEdit({id:task,title,description},
  ()=>db.rpc("upt_admin_update_event_task",{p_task:task,p_title:title,p_description:description}),
  signal=>db.from("tasks").select("id,event_id,title,description").eq("id",task)
   .retry(false).abortSignal(signal).maybeSingle(),
 ))throw new Error("Task update failed")
 revalidatePath("/admin/management/event-tasks")
 revalidatePath(officeEventTasksPath)
 revalidatePath("/tasks")
 return {saved:true} as const
}
// A transport timeout is not equivalent to an empty task list.
async function readTaskWorkspace<T>(load:(signal:AbortSignal)=>PromiseLike<T>){
 return withRequestDeadline(7500,load).catch(()=>({data:null,error:true as const}))
}
export default async function AdminEventTasks({searchParams}:{searchParams:Promise<{page?:string;event?:string}>}){
 const params=await searchParams
 const office=eventTasksUseOfficeContext(params)
 const actor=await getCurrentUser()
 if(!actor?.isAdmin||(!actor.approved&&!actor.isOwner)||actor.account_blocked&&!actor.isOwner)redirect(office?officeEventTasksPath:"/")
 const locale=await requestUiLocale()
 const t=copy[locale]
 const page=typeof params.page==="string"&&/^[1-9]\d{0,3}$/.test(params.page)?Number(params.page):1
 const db=await createClient()
 const {data:listedEvents,error:eventsError}=await readTaskWorkspace(signal=>requestQueryOnce(db.from("events").select("id,name").order("start_at",{ascending:false}).limit(300),signal))
 const requestedEvent=typeof params.event==="string"&&params.event.length>0?params.event:null
 const listedMatch=(!eventsError?listedEvents??[]:[]).find(row=>row.id===requestedEvent)
 // The recent chooser is not authoritative for an older event linked from its dossier.
 const exactEvent=requestedEvent&&uuid.test(requestedEvent)&&!listedMatch
  ?await withRequestDeadline(7500,signal=>db.from("events").select("id,name").eq("id",requestedEvent).abortSignal(signal).maybeSingle())
   .catch(()=>({data:null,error:true}))
  :null
 const matchedEvent=listedMatch??(exactEvent?.data?.id===requestedEvent?exactEvent.data:null)
 const event=matchedEvent?.id??null
 if(requestedEvent&&!event){
  const [unavailable,unverified,retry]=eventScopeCopy[locale]
  return <main className="mx-auto max-w-4xl space-y-4 p-4 md:p-8" data-no-translate>
   <h1 className="text-2xl font-bold">{t.title}</h1>
   <p role="status">{exactEvent?.error?unverified:unavailable}</p>
   {exactEvent?.error&&<a href={eventTasksHref(office,page,requestedEvent)} className="inline-flex rounded-lg border px-3 py-2">{retry}</a>}
   <Link href={eventTasksHref(office)} prefetch={false} className="inline-flex rounded-lg border px-3 py-2">{t.clear}</Link>
  </main>
 }
 const trustedEvents=eventsError?[]:listedEvents??[]
 const events=matchedEvent&&!listedMatch?[matchedEvent,...trustedEvents]:trustedEvents
 let query=db.from("tasks").select("id,title,description,event_id,created_at").not("event_id","is",null)
 if(event)query=query.eq("event_id",event)
 const [{data,error},{data:upcomingEvent,error:upcomingError}]=await Promise.all([
  readTaskWorkspace(signal=>requestQueryOnce(query.order("created_at",{ascending:false}).order("id",{ascending:false}).range((page-1)*30,page*30),signal)),
  requestedEvent?{data:null,error:null}:readTaskWorkspace(signal=>requestQueryOnce(db.from("events").select("id")
   .gte("start_at",new Date().toISOString()).order("start_at",{ascending:true}).limit(1).maybeSingle(),signal)),
 ])
 const eventNames=new Map(events.map(item=>[item.id,item.name]))
 const rows=(data??[]).slice(0,30)
 const selectedEvent=requestedEvent?event:(upcomingError?null:(upcomingEvent?.id??events[0]?.id??null))
 const taskIds=error?[]:rows.map(row=>row.id)
 const [{data:available,error:availabilityError},{data:members,error:membersError},{data:assignments,error:assignmentError}]=await Promise.all([
  selectedEvent?readTaskWorkspace(signal=>requestQueryOnce(db.from("event_availability").select("user_id")
   .eq("event_id",selectedEvent).eq("response","can").limit(1001),signal)):{data:[],error:null},
  selectedEvent?readTaskWorkspace(signal=>requestQueryOnce(db.from("event_members").select("user_id")
   .eq("event_id",selectedEvent).limit(1001),signal)):{data:[],error:null},
  taskIds.length?readTaskWorkspace(signal=>requestQueryOnce(db.from("task_assignments").select("id,task_id,user_id,status,confirmed_at")
   .in("task_id",taskIds).limit(1001),signal)):{data:[],error:null},
 ])
 const availableIds=new Set((available??[]).map(row=>row.user_id))
 const eligibleIds=[...new Set((members??[]).map(row=>row.user_id).filter(id=>availableIds.has(id)))]
 const directoryIncomplete=(available?.length??0)>1000||(members?.length??0)>1000||eligibleIds.length>200
 const assignmentOverflow=(assignments?.length??0)>1000
 const assignedByTask=new Map<string,typeof assignments>()
 for(const item of assignments??[]){const list=assignedByTask.get(item.task_id)??[];list.push(item);assignedByTask.set(item.task_id,list)}
 const assignmentUsers=[...new Set((assignments??[]).map(item=>item.user_id))]
 const assignmentNamesIncomplete=assignmentUsers.length>1000
 const [{data:profiles,error:profilesError},{data:assignedProfiles,error:assignedProfilesError}]=await Promise.all([
  eligibleIds.length&&!availabilityError&&!membersError&&!directoryIncomplete
   ?readTaskWorkspace(signal=>requestQueryOnce(db.rpc("upt_visible_operational_profiles",undefined,{get:true})
    .select("id,full_name").eq("approved",true).in("id",eligibleIds),signal)):{data:[],error:null},
  assignmentUsers.length&&!assignmentError&&!assignmentOverflow&&!assignmentNamesIncomplete
   ?readTaskWorkspace(signal=>requestQueryOnce(db.rpc("upt_visible_operational_profiles",undefined,{get:true})
    .select("id,full_name").in("id",assignmentUsers),signal)):{data:[],error:null},
 ])
 const eligible=profiles??[]
 const assignedNames=new Map((assignedProfiles??[]).map(person=>[person.id,person.full_name]))
 const href=(p:number)=>eventTasksHref(office,p,event??undefined)
 const [assignLabel,allAssigned]=assignmentChoiceCopy[locale]
 const retryWorkspace=<a href={href(page)} className="inline-flex rounded-lg border px-3 py-2">{eventScopeCopy[locale][2]}</a>
 const directoryError=Boolean(upcomingError||availabilityError||membersError||profilesError||directoryIncomplete)
 const assignmentsUnavailable=Boolean(assignmentError||assignmentOverflow||assignedProfilesError||assignmentNamesIncomplete)
 const canAssign=!directoryError&&!assignmentsUnavailable&&eligible.length>0
 return <main className="mx-auto max-w-4xl space-y-5 p-4 pb-32 md:p-8">{!office&&<Link prefetch={false} href="/tasks" className="text-sm text-violet-400">← {t.back}</Link>}<header className="space-y-2"><h1 className="text-2xl font-bold">{t.title}</h1><p className="text-sm text-muted-foreground">{office?officeIntro[locale]:t.intro}</p></header><form method="get" className="flex flex-wrap items-end gap-2">{office&&<input type="hidden" name="view" value={officeEventTasksView}/>}<label className="grid gap-1 text-sm">{t.event}<select name="event" defaultValue={event??""} disabled={Boolean(eventsError)} className="rounded-lg border bg-background p-2"><option value="">{t.all}</option>{(events??[]).map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label><button type="submit" disabled={Boolean(eventsError)} className="rounded-lg border px-4 py-2">{t.filter}</button><Link prefetch={false} href={eventTasksHref(office)} className="rounded-lg border px-4 py-2">{t.clear}</Link></form>{eventsError&&<div><p role="alert">{t.eventError}</p>{retryWorkspace}</div>}<section className="rounded-xl border bg-card p-4"><h2 className="mb-3 font-semibold">{t.create}</h2>{directoryError?<div><p role="alert">{t.directoryError}</p>{!eventsError&&retryWorkspace}</div>:!selectedEvent||!eligible.length?<p>{t.unavailable}</p>:<TaskCreateForm createAction={createTask} locale={locale} className="grid gap-3" submitLabel={t.create} submitClassName="rounded-lg border border-violet-500 p-3 font-semibold"><label className="grid gap-1 text-sm">{t.event}<input type="hidden" name="event_id" value={selectedEvent}/><span className="rounded-lg border p-2">{eventNames.get(selectedEvent)??selectedEvent}</span></label><label className="grid gap-1 text-sm">{t.member}<span className="text-xs text-muted-foreground">{t.selectMember}</span><select name="user_id" required multiple size={Math.min(8,Math.max(3,eligible.length))} className="rounded-lg border bg-background p-2">{eligible.map(row=><option key={row.id} value={row.id}>{row.full_name||row.id}</option>)}</select></label><label className="grid gap-1 text-sm">{t.name}<input name="title" required maxLength={200} className="rounded-lg border bg-background p-2"/></label><label className="grid gap-1 text-sm">{t.description}<textarea name="description" maxLength={4000} className="rounded-lg border bg-background p-2"/></label></TaskCreateForm>}</section>{!office&&<Link prefetch={false} href="/tasks" className="inline-flex rounded-xl border border-violet-500/50 px-4 py-3 font-semibold text-violet-400">{t.tasks}</Link>}{error?<div><p role="alert">{t.error}</p>{!eventsError&&!directoryError&&retryWorkspace}</div>:rows.length?<ul className="space-y-3">{rows.map(task=>{
 const assigned=assignedByTask.get(task.id)??[]
 const assignedIds=new Set(assigned.map(item=>item.user_id))
 const remaining=eligible.filter(person=>!assignedIds.has(person.id))
 return <li key={task.id} className="rounded-xl border bg-card p-4"><p className="font-semibold">{task.title}</p><p className="text-xs text-muted-foreground">{t.event}: {task.event_id===null?null:eventNames.get(task.event_id)??task.event_id}</p>{task.description&&<p className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground">{task.description}</p>}<details className="mt-3 rounded-lg border p-3"><summary className="cursor-pointer text-sm font-semibold">{t.edit}</summary><TaskCreateForm createAction={editEventTask} locale={locale} className="mt-3 grid gap-2" submitLabel={t.save} submitClassName="rounded border p-2" keepValues><input type="hidden" name="task_id" value={task.id}/><label className="grid gap-1 text-sm">{t.name}<input name="title" defaultValue={task.title} required maxLength={200} className="rounded border bg-background p-2"/></label><label className="grid gap-1 text-sm">{t.description}<textarea name="description" defaultValue={task.description??""} maxLength={4000} className="rounded border bg-background p-2"/></label></TaskCreateForm></details><div className="mt-3 space-y-2"><h3 className="text-sm font-semibold">{t.assigned}</h3>{!assignmentError&&!assignmentOverflow&&<p className="text-xs text-muted-foreground">{t.progress}: {assigned.filter(item=>item.status==="COMPLETED").length}/{assigned.length}</p>}{assignmentsUnavailable?<p role="alert">{t.assignmentError}</p>:<>{assigned.map(item=><TaskCreateForm key={item.id} createAction={updateAssignment} locale={locale} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-2" submitLabel={t.remove} submitClassName="rounded border px-2 py-1 text-xs"><span className="text-xs">{assignedNames.get(item.user_id)||item.user_id} · {t.status}: {item.status}{item.status==="COMPLETED"&&item.confirmed_at?` · ${t.confirmed}: ${new Date(item.confirmed_at).toLocaleString(locale)}`:""}</span><input type="hidden" name="operation" value="remove"/><input type="hidden" name="assignment_id" value={item.id}/></TaskCreateForm>)}{selectedEvent===task.event_id&&canAssign&&(remaining.length?<TaskCreateForm createAction={updateAssignment} locale={locale} className="flex flex-wrap gap-2" submitLabel={t.assign} submitClassName="rounded-lg border px-3 py-2 text-sm"><input type="hidden" name="task_id" value={task.id}/><select name="user_id" aria-label={assignLabel} required defaultValue="" className="min-w-0 flex-1 rounded-lg border bg-background p-2 text-sm"><option value="" disabled>{assignLabel}</option>{remaining.map(person=><option key={person.id} value={person.id}>{person.full_name||person.id}</option>)}</select></TaskCreateForm>:<p className="text-sm text-muted-foreground">{allAssigned}</p>)}</>}</div></li>
 })}</ul>:<p className="rounded-xl border p-4">{t.empty}</p>}{assignmentsUnavailable&&!directoryError&&!eventsError&&!error&&retryWorkspace}<nav className="flex justify-between">{page>1?<Link prefetch={false} href={href(page-1)} className="rounded-lg border px-3 py-2">{t.previous}</Link>:<span/>}{!error&&(data?.length??0)>30&&<Link prefetch={false} href={href(page+1)} className="rounded-lg border px-3 py-2">{t.next}</Link>}</nav></main>
}
