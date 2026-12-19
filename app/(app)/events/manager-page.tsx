
import {operationalClock} from '@/lib/events/operational-clock'
import Link from 'next/link'
import {ConfirmedWriteForm} from '@/components/crew/task-create-form'
import {availabilityFormCopy} from '@/lib/crew/event-availability-copy'
import {shiftPlanCopy} from '@/lib/crew/shift-plan-copy'
import {workplaceMaintenanceCopy} from '@/lib/crew/workplace-maintenance'
import {eventCreateCopy,eventTemplateCopy,eventUpdateCopy} from '@/lib/events/event-update-copy'
import { DateInput } from '@/components/crew/date-input'
import { AdminOnly } from '@/components/auth/admin-only'
import { GeoapifyPlaceFields } from '@/components/events/geoapify-place-fields'
import { FacebookEventField } from '@/components/events/facebook-event-field'
import { ArchiveEventButton } from '@/components/events/archive-event-button'
import { ArchiveCenter } from '@/components/events/archive-center'
import { ContextLink } from '@/components/admin/context-link'
import {eventCommandPath,eventCommandDestination,eventWorkplaceRecoveryPath,type EventCommandWorkspace} from '@/lib/events/event-command-navigation'
import {observeManagerEventList,observeManagerTemplateList} from '@/lib/events/event-manager-list-observation'
import {observeEventMembership,observeEventAvailability,observeEventStaffingRoster,observeEventStaffingShifts} from '@/lib/events/event-staffing-observation'
import {observeEventEmergencyRead} from '@/lib/events/emergency-observation'
import { EmergencyInformationPanel } from '@/components/crew/emergency-information-panel'
import { EventDocumentsPanel } from '@/components/crew/event-documents-panel'
import { nlStatus } from '@/lib/ui-nl'
import { requestUiLocale } from '@/lib/server-locale'
import { createClient } from '@/lib/supabase/crew-server'
import {withRequestDeadline} from '@/lib/request-deadline'
import { boundedQueries } from '@/lib/administration/bounded-queries'
import { getCurrentUser } from '@/lib/actions/auth'
import { applyEventTemplate, captureEventTemplate, createEvent } from '@/lib/actions/events'
import { syncCatalogToEvent } from '@/lib/actions/workplace-catalog'
import {
  addWorkplace,
  assignAvailableCrewShift,
  duplicateEvent,
  setEventAvailability,
  updateEvent,
} from '@/lib/actions/uptilldawn'

const unconfirmedSetupRead={data:null,error:{code:'event_setup_read_unconfirmed'}}
function boundedSetupRead<T>(build:(signal:AbortSignal)=>PromiseLike<T>){
  return withRequestDeadline(3400,build).catch(()=>unconfirmedSetupRead)
}
const workplaceSetupCopy={
 nl:{unavailable:'Werkplekken konden niet worden geladen. Probeer opnieuw vóór je een werkplek toevoegt of iemand toewijst.',nameLabel:'Naam werkplek',descriptionLabel:'Omschrijving (optioneel)',start:'Standaard beginuur',end:'Standaard einduur',zone:'Tijdzone van je toestel',help:'De uren van het evenement zijn alvast ingevuld. Pas ze aan als de standaarddienst afwijkt.'},
 fr:{unavailable:'Impossible de charger les postes. Réessayez avant d’ajouter un poste ou d’affecter quelqu’un.',nameLabel:'Nom du poste',descriptionLabel:'Description (facultative)',start:'Heure de début par défaut',end:'Heure de fin par défaut',zone:'Fuseau horaire de votre appareil',help:'Les heures de l’événement sont préremplies. Modifiez-les si le service par défaut est différent.'},
 en:{unavailable:'Could not load workplaces. Retry before adding a workplace or assigning someone.',nameLabel:'Workplace name',descriptionLabel:'Description (optional)',start:'Default start time',end:'Default end time',zone:'Your device’s time zone',help:'The event times are prefilled. Adjust them if the default shift uses different hours.'},
 de:{unavailable:'Arbeitsplätze konnten nicht geladen werden. Versuche es erneut, bevor du einen Arbeitsplatz hinzufügst oder jemanden einteilst.',nameLabel:'Name des Arbeitsplatzes',descriptionLabel:'Beschreibung (optional)',start:'Standardbeginn',end:'Standardende',zone:'Zeitzone deines Geräts',help:'Die Veranstaltungszeiten sind vorausgefüllt. Passe sie an, wenn die Standardschicht andere Zeiten hat.'},
} as const
const input='rounded-lg border bg-background p-3'

export default async function Page({searchParams,workspace='crew'}:{searchParams?:Promise<{event?:string;workplace_setup?:string}>;workspace?:EventCommandWorkspace}){
  const params=searchParams?await searchParams:{}
  const user=await getCurrentUser()
  if(!user||(workspace==='administration'&&(!user.isAdmin||user.account_blocked)))return null
  // Keep full Admin/Responsible SSR and all actions unchanged. Staff does
  // not need the costly Manager/archival page tree in the Free Worker.
  const s=await createClient()
  // Keep the existing RLS-backed Admin-wide availability queue. Staff and
  // responsible portals need only their own recorded response here.
  const availabilityQuery=s.from('event_availability')
    .select('event_id,user_id,response,setup_available,breakdown_available,updated_at,queue_joined_at')
  const scopedAvailability=user.isAdmin?availabilityQuery:availabilityQuery.eq('user_id',user.id)

  const [eventsResult,membershipResult,shiftResult,availabilityResult,responsibleResult]=await boundedQueries([
    s.from('events').select('id,name,venue,address,start_at,end_at,registration_deadline,max_joiners,status,latitude,longitude,checkin_radius_m,archived_at,archived_by,archive_reason,restored_at,restored_by,pre_archive_status').order('start_at'),
    s.from('event_members').select('event_id,user_id'),
    s.from('shifts').select('event_id,workplace_id,workplaces(name)').eq('user_id',user.id).neq('status','cancelled').neq('response_status','declined'),
    scopedAvailability,
    s.from('responsible_assignments').select('event_id,workplace_id,workplaces(name,is_active)').eq('user_id',user.id),
  ],3)
  const locale=await requestUiLocale()
  const workplaceSetup={
    nl:{saved:"Evenement opgeslagen. De standaardwerkplekken en bijbehorende voorraad konden niet worden gekopieerd.",retry:"Standaardwerkplekken opnieuw toepassen",help:"Dit maakt geen nieuw evenement aan. Het past de huidige standaardinstellingen toe op gekoppelde werkplekken."},
    fr:{saved:"Événement enregistré. Les postes de travail par défaut et leur stock n’ont pas pu être copiés.",retry:"Réappliquer les postes de travail par défaut",help:"Aucun nouvel événement ne sera créé. Les réglages par défaut actuels seront appliqués aux postes liés."},
    en:{saved:"Event saved. The default workplaces and their inventory could not be copied.",retry:"Reapply default workplaces",help:"This does not create another event. It applies the current defaults to linked workplaces."},
    de:{saved:"Veranstaltung gespeichert. Die Standardarbeitsplätze und ihr Bestand konnten nicht kopiert werden.",retry:"Standardarbeitsplätze erneut anwenden",help:"Dadurch wird keine weitere Veranstaltung erstellt. Die aktuellen Vorgaben werden auf verknüpfte Arbeitsplätze angewendet."},
  }[locale]
  const checklistLabel=user.isAdmin?({nl:"Dossier & checklist",en:"Dossier & checklist",fr:"Dossier et checklist",de:"Dossier und Checkliste"})[locale]:"COMMAND CENTER"
  const staffingReadHelp={
    nl:'Personeel of diensten konden niet worden geladen. Laad de planning opnieuw voordat je iemand inplant.',
    fr:'Impossible de charger le personnel ou les services. Rechargez le planning avant une affectation.',
    en:'Could not load staff or shifts. Reload the schedule before assigning anyone.',
    de:'Personal oder Schichten konnten nicht geladen werden. Lade den Dienstplan neu, bevor du jemanden einteilst.',
  }[locale]
  const recoveryCopy={
    nl:{events:'Evenementen konden niet worden geladen.',templates:'De evenementsjablonen konden niet worden geladen.',members:'Bevestigde deelnemers konden niet worden geladen.',availability:'De beschikbaarheid kon niet worden geladen.',emergency:'Noodinformatie kon niet worden geladen.',retry:'Opnieuw proberen'},
    fr:{events:'Impossible de charger les événements.',templates:'Impossible de charger les modèles d’événement.',members:'Impossible de charger les participants confirmés.',availability:'Impossible de charger les disponibilités.',emergency:'Impossible de charger les informations d’urgence.',retry:'Réessayer'},
    en:{events:'Unable to load events.',templates:'Unable to load event templates.',members:'Unable to load confirmed participants.',availability:'Unable to load availability.',emergency:'Unable to load emergency information.',retry:'Try again'},
    de:{events:'Veranstaltungen konnten nicht geladen werden.',templates:'Veranstaltungsvorlagen konnten nicht geladen werden.',members:'Bestätigte Teilnehmende konnten nicht geladen werden.',availability:'Die Verfügbarkeit konnte nicht geladen werden.',emergency:'Notfallinformationen konnten nicht geladen werden.',retry:'Erneut versuchen'},
  }[locale]
  const retryHref=params.event
    ? eventWorkplaceRecoveryPath(workspace,params.event,params.workplace_setup==='retry')
    : workspace==='administration'?eventCommandDestination(workspace,'events')+'?view=management':eventCommandDestination(workspace,'events')
  const retryRead=(message:string,emergency=false)=><div role="alert" data-event-emergency-recovery={emergency||undefined} className="flex flex-wrap items-center gap-3 rounded-xl border border-amber-500/60 p-3">
    <p data-no-translate={emergency||undefined}>{message}</p>
    <Link prefetch={false} href={retryHref} replace className="rounded-lg border px-3 py-2 text-sm font-bold">{recoveryCopy.retry}</Link>
  </div>
  const [templateResult,emergencyResult]=await Promise.all([
    user.isAdmin
      ? boundedSetupRead(signal=>s.from('event_templates').select('id,name,sections,source_event_id,created_at').order('updated_at',{ascending:false}).abortSignal(signal))
      : {data:[],error:null},
    boundedSetupRead(signal=>s.from('event_emergency_information').select('*').abortSignal(signal)),
  ])
  const [peopleResult,workplacesResult,adminShiftsResult]=user.isAdmin
    ? await Promise.all([
        boundedSetupRead(signal=>s.rpc('upt_visible_operational_profiles',undefined,{get:true}).select('id,full_name,preferred_workplace_id').eq('approved',true).order('full_name').retry(false).abortSignal(signal)),
        boundedSetupRead(signal=>s.from('workplaces').select('id,event_id,name,is_active,catalog_workplace_id').order('sort_order').retry(false).abortSignal(signal)),
        boundedSetupRead(signal=>s.from('shifts').select('id,event_id,workplace_id,user_id,role_name,scheduled_start,scheduled_end,status,shift_kind').order('scheduled_start').retry(false).abortSignal(signal)),
      ])
    : [{data:[],error:null},{data:[],error:null},{data:[],error:null}]

  const nowMs=new Date().getTime()
  const eventRead=observeManagerEventList(eventsResult)
  const templateRead=observeManagerTemplateList(templateResult)
  const events=eventRead??[]
  const peopleRead=observeEventStaffingRoster(peopleResult)
  const people=peopleRead??[]
  const activeEvents=events.filter(event=>event.status!=='archived')
  const archivedEvents=events.filter(event=>event.status==='archived').sort((a,b)=>Number(b.id===params.event)-Number(a.id===params.event)||Date.parse(b.archived_at||b.end_at)-Date.parse(a.archived_at||a.end_at))
  const workplaceListKnown=!workplacesResult.error
  const workplaces=workplaceListKnown?(workplacesResult.data||[]):[]
  const workplaceCopy=workplaceSetupCopy[locale]
  const adminShiftsRead=observeEventStaffingShifts(adminShiftsResult)
  const adminShifts=adminShiftsRead??[]
  const schedulingReadComplete=peopleRead!==null&&adminShiftsRead!==null
  const membershipRead=observeEventMembership(membershipResult)
  const availabilityRead=observeEventAvailability(availabilityResult,user.isAdmin?undefined:user.id)
  const membershipsKnown=membershipRead!==null
  const availabilityKnown=availabilityRead!==null
  const staffingKnown=membershipsKnown&&availabilityKnown&&peopleRead!==null
  const memberships=membershipRead??[]
  const availability=availabilityRead??[]
  // start_at is already present on every fetched event; no second event query.
  const startedEventIds=new Set(events.filter(event=>Date.parse(event.start_at)<=nowMs).map(event=>event.id))
  const assignedEventIds=new Set([
    ...memberships.filter(row=>row.user_id===user.id).map(row=>row.event_id),
    ...(shiftResult.data||[]).map(row=>row.event_id),
    ...(user.role==='responsible_lead'?(responsibleResult.data||[]).map(row=>row.event_id):[]),
  ])
  const baseVisibleEvents=user.isAdmin
    ? activeEvents
    : activeEvents.filter(event=>{
        const end=Date.parse(event.end_at)
        const visibleWhileOpen=event.status!=='archived'&&nowMs<=end
        const assigned=assignedEventIds.has(event.id)&&nowMs<=end+3*24*60*60*1000
        return visibleWhileOpen||assigned
      })
  const visibleEvents=[...baseVisibleEvents].sort((a,b)=>Number(b.id===params.event)-Number(a.id===params.event)||Date.parse(a.start_at)-Date.parse(b.start_at))
  const memberKeys=new Set(memberships.map(row=>`${row.event_id}:${row.user_id}`))
  // Pre-index for linear SSR preparation, rather than scanning the entire
  // personnel/availability/shifts lists once per rendered event.
  const confirmedCounts=new Map<string,number>()
  for(const member of memberships)confirmedCounts.set(member.event_id,(confirmedCounts.get(member.event_id)||0)+1)
  const availabilityByEvent=new Map<string,typeof availability>()
  const ownAvailabilityByEvent=new Map<string,(typeof availability)[number]>()
  for(const item of availability){
    const rows=availabilityByEvent.get(item.event_id)||[]
    rows.push(item)
    availabilityByEvent.set(item.event_id,rows)
    if(item.user_id===user.id)ownAvailabilityByEvent.set(item.event_id,item)
  }
  const workplacesByEvent=new Map<string,typeof workplaces>()
  for(const workplace of workplaces){
    if(!workplace.is_active)continue
    const rows=workplacesByEvent.get(workplace.event_id)||[]
    rows.push(workplace)
    workplacesByEvent.set(workplace.event_id,rows)
  }
  const adminShiftsByEventAndUser=new Map<string,typeof adminShifts>()
  for(const shift of adminShifts){
    if(shift.status==='cancelled')continue
    const key=`${shift.event_id}:${shift.user_id}`
    const rows=adminShiftsByEventAndUser.get(key)||[]
    rows.push(shift)
    adminShiftsByEventAndUser.set(key,rows)
  }
  const peopleById=new Map(people.map(person=>[person.id,person]))
  const emergencyByEvent=observeEventEmergencyRead(emergencyResult)

  const focusedArchiveId=archivedEvents.find(event=>event.id===params.event)?.id
  const archiveCenter=user.isAdmin&&eventRead!==null?<AdminOnly><ArchiveCenter workspace={workspace} locale={locale} focusedEventId={focusedArchiveId} events={archivedEvents.map(event=>({id:event.id,name:event.name,venue:event.venue,address:event.address,startAt:event.start_at,endAt:event.end_at,archivedAt:event.archived_at,archivedByName:event.archived_by?peopleById.get(event.archived_by)?.full_name||null:null,archiveReason:event.archive_reason,preArchiveStatus:event.pre_archive_status}))}/></AdminOnly>:null

  return <main id="eventbeheer" className="scroll-mt-24 space-y-6 p-4 md:p-8">
    <div>
      <h1 className="text-3xl font-black">Evenementen</h1>
      <p className="text-sm text-muted-foreground">Beheer de volledige eventlevenscyclus: planning, briefing, readiness, documenten, afsluiting en archief. Klik op een evenement om de context mee te nemen naar andere modules.</p>
    </div>

    {eventRead===null&&retryRead(recoveryCopy.events)}
    {eventRead!==null&&!membershipsKnown&&retryRead(recoveryCopy.members)}
    {eventRead!==null&&!availabilityKnown&&retryRead(recoveryCopy.availability)}
    {eventRead!==null&&user.isAdmin&&!workplaceListKnown&&retryRead(workplaceCopy.unavailable)}
    {eventRead!==null&&user.isAdmin&&!schedulingReadComplete&&<div data-event-staffing-recovery data-no-translate>{retryRead(staffingReadHelp)}</div>}
    {focusedArchiveId&&archiveCenter}
    {user.isAdmin&&<AdminOnly><ConfirmedWriteForm id="event-aanmaken" createAction={createEvent} messages={eventCreateCopy(locale)} timeoutMs={25000} submitLabel="EVENEMENT AANMAKEN" submitClassName="rounded-xl bg-violet-600 p-3 font-bold disabled:opacity-50" className="grid scroll-mt-24 gap-3 rounded-2xl border p-4">
      <input type="hidden" name="event_workspace" value={workspace}/>
      <FacebookEventField locale={locale}/>
      <div className="rounded-xl border p-3">
        <p className="mb-3 text-sm font-semibold">Handmatige gegevens / fallback</p>
        <div className="grid gap-3">
          <input name="name" maxLength={200} placeholder="Evenementnaam" className={input}/>
          <GeoapifyPlaceFields/>
          <div className="grid gap-3 md:grid-cols-3">
            <DateInput name="start_at" required={false}/>
            <DateInput name="end_at" required={false}/>
            <DateInput name="registration_deadline" label="Aanmelddeadline (leeg = start evenement)" required={false}/>
            <label className="grid gap-1 text-sm">Maximum bevestigde deelnemers<input name="max_joiners" type="number" min="1" max="10000" placeholder="Onbeperkt" className={input}/></label>
            <label className="grid gap-1 text-sm">GPS-radius (m)<input name="radius" type="number" defaultValue="100" min="10" max="10000" className={input}/></label>
          </div>
        </div>
      </div>
      <p className="text-xs text-muted-foreground">Bij een openbare Facebook-link worden gevonden naam, locatie en evenementuren automatisch gebruikt. Ontbrekende gegevens worden uit de handmatige velden genomen.</p>
    </ConfirmedWriteForm></AdminOnly>}

    {user.isAdmin&&<AdminOnly><section className="space-y-4 rounded-2xl border p-4">
      <div>
        <p className="text-xs font-black uppercase tracking-[.2em] text-violet-400">EVENTTEMPLATES</p>
        <h2 className="text-xl font-black">Event hergebruiken</h2>
        <p className="text-sm text-muted-foreground">Sla een bestaand event op als template of maak een nieuw event vanuit werkplekken, briefing, taken, checklists en inventory.</p>
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <ConfirmedWriteForm createAction={captureEventTemplate} timeoutMs={15000} messages={eventTemplateCopy(locale)} disabled={eventRead===null} submitClassName="rounded-xl bg-violet-600 p-3 font-bold text-white disabled:opacity-50" submitLabel="TEMPLATE OPSLAAN" className="grid gap-2 rounded-xl border p-3">
          <b>Template maken van bestaand event</b>
          <select name="event_id" disabled={eventRead===null} required className={input}><option value="">Bron-event…</option>{activeEvents.map(event=><option key={event.id} value={event.id}>{event.name}</option>)}</select>
          <input name="template_name" required minLength={3} maxLength={200} placeholder="Templatenaam" className={input}/>
          <div className="grid grid-cols-2 gap-2 text-sm">
            {['workplaces','briefing','tasks','checklists','inventory'].map(section=><label key={section} className="flex items-center gap-2 rounded-lg border p-2"><input type="checkbox" name={'section_'+section} defaultChecked/>{section}</label>)}
          </div>
        </ConfirmedWriteForm>
        <ConfirmedWriteForm createAction={applyEventTemplate} timeoutMs={15000} messages={eventTemplateCopy(locale)} disabled={templateRead===null} submitClassName="rounded-xl bg-violet-600 p-3 font-bold text-white disabled:opacity-50" submitLabel="EVENT VAN TEMPLATE MAKEN" className="grid gap-2 rounded-xl border p-3">
          <input type="hidden" name="event_workspace" value={workspace}/>
          <b>Nieuw event vanuit template</b>
          {templateRead===null&&retryRead(recoveryCopy.templates)}
          <select name="template_id" disabled={templateRead===null} required className={input}><option value="">Template…</option>{(templateRead??[]).map(template=><option key={template.id} value={template.id}>{template.name}</option>)}</select>
          <input name="name" required maxLength={200} placeholder="Naam nieuw evenement" className={input}/>
          <DateInput name="start_at" required/>
          <DateInput name="end_at" required/>
          <GeoapifyPlaceFields withCoordinates={false}/>
        </ConfirmedWriteForm>
      </div>
    </section></AdminOnly>}

    {eventRead!==null&&!visibleEvents.length&&<p className="rounded-xl border p-4 text-muted-foreground">Geen evenementen beschikbaar.</p>}

    <div className="space-y-3">{visibleEvents.map(event=>{
      const started=startedEventIds.has(event.id)
      const ended=nowMs>Date.parse(event.end_at)
      const registrationDeadline=event.registration_deadline||event.start_at
      const registrationOpen=event.status!=='archived'&&nowMs<Date.parse(registrationDeadline)
      const confirmedCount=confirmedCounts.get(event.id)||0
      const capacityFull=membershipsKnown&&event.max_joiners!==null&&confirmedCount>=event.max_joiners
      const myAvailability=ownAvailabilityByEvent.get(event.id)
      const myResponse=myAvailability?.response
      const eventWorkplaces=user.isAdmin?workplacesByEvent.get(event.id)||[]:[]
      const preferenceName=(userId:string)=>{
        const preferred=peopleById.get(userId)?.preferred_workplace_id
        if(!preferred)return 'Geen voorkeur'
        return eventWorkplaces.find(workplace=>workplace.catalog_workplace_id===preferred)?.name||'Andere voorkeur'
      }
      const canRows=user.isAdmin&&staffingKnown
        ? (availabilityByEvent.get(event.id)||[])
            .filter(row=>row.response==='can'||row.setup_available===true||row.breakdown_available===true)
            .sort((a,b)=>{
              const aMember=memberKeys.has(`${event.id}:${a.user_id}`)
              const bMember=memberKeys.has(`${event.id}:${b.user_id}`)
              if(aMember!==bMember)return aMember?-1:1
              const preferenceCompare=preferenceName(a.user_id).localeCompare(preferenceName(b.user_id),'nl')
              if(preferenceCompare!==0)return preferenceCompare
              const aq=a.queue_joined_at?Date.parse(a.queue_joined_at):Number.MAX_SAFE_INTEGER
              const bq=b.queue_joined_at?Date.parse(b.queue_joined_at):Number.MAX_SAFE_INTEGER
              return aq-bq||a.user_id.localeCompare(b.user_id)
            })
        :[]
      const responsibleWorkplaces=user.role==='responsible_lead'
        ? (responsibleResult.data||[])
            .filter(row=>row.event_id===event.id&&row.workplaces?.is_active!==false)
            .map(row=>({id:row.workplace_id,label:row.workplaces?.name||'Werkplek'}))
        : []
      const staffWorkplaces=user.role==='staff'
        ? (shiftResult.data||[])
            .filter(row=>row.event_id===event.id&&row.workplace_id)
            .map(row=>({id:row.workplace_id,label:row.workplaces?.name||'Werkplek'}))
        : []
      const rawDocumentWorkplaces=user.isAdmin
        ? eventWorkplaces.map(workplace=>({id:workplace.id,label:workplace.name}))
        : user.role==='responsible_lead'
          ? responsibleWorkplaces
          : staffWorkplaces
      const documentWorkplaceOptions=[...new Map(rawDocumentWorkplaces.map(item=>[item.id,item])).values()]
      const canManageDocuments=user.isAdmin||(user.role==='responsible_lead'&&responsibleWorkplaces.length>0)
      const chatUntil=new Date(new Date(event.end_at).getTime()+3*24*60*60*1000)
      const assigned=assignedEventIds.has(event.id)
      return <details key={event.id} open={event.id===params.event||undefined} className={'rounded-2xl border bg-card '+(event.id===params.event?'border-violet-500/70 ring-1 ring-violet-500/20':'')}>
        <summary className="cursor-pointer list-none p-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-xl font-bold">{event.name}</h2>
              <p className="text-sm text-muted-foreground">{event.venue||'Locatie nog niet ingesteld'} · {operationalClock(event.start_at,locale)} · {nlStatus(event.status)}</p>
              {event.address&&<p className="text-xs text-muted-foreground">{event.address}</p>}
              {membershipsKnown&&event.max_joiners!==null&&<p className="text-xs font-semibold text-muted-foreground">{confirmedCount}/{event.max_joiners} bevestigd{capacityFull?' · VOL':''}</p>}
            </div>
            {!started&&<span className="rounded-full border px-2 py-1 text-xs font-bold">Toekomstig</span>}
            {started&&!ended&&<span className="rounded-full border border-emerald-500/50 px-2 py-1 text-xs font-bold text-emerald-600">LOPEND</span>}
            {assigned&&<span className="rounded-full border px-2 py-1 text-xs font-bold">Toegewezen</span>}
          </div>
        </summary>

        <div className="space-y-4 border-t p-4">
          {user.isAdmin&&params.event===event.id&&params.workplace_setup==='retry'&&<AdminOnly>
            <section className="grid gap-2 rounded-xl border border-amber-500/60 p-3">
              <p role="status" className="font-semibold">{workplaceSetup.saved}</p>
              <p className="text-sm text-muted-foreground">{workplaceSetup.help}</p>
              <form action={syncCatalogToEvent}>
                <input type="hidden" name="event_id" value={event.id}/>
                <input type="hidden" name="event_workspace" value={workspace}/>
                <input type="hidden" name="workplace_setup" value="retry"/>
                <button className="rounded-xl border px-3 py-2 text-sm font-bold">{workplaceSetup.retry}</button>
              </form>
            </section>
          </AdminOnly>}
          <div className="flex flex-wrap gap-2">
            <ContextLink href={eventCommandPath(workspace,event.id)} context={{eventId:event.id}} className="inline-flex rounded-xl bg-violet-600 px-3 py-2 text-sm font-bold text-white">{checklistLabel}</ContextLink>
            {user.isAdmin&&<ContextLink href={eventCommandDestination(workspace,'briefings')} context={{eventId:event.id,focus:'briefing'}} className="inline-flex rounded-xl border px-3 py-2 text-sm font-bold" title="Beheer briefing, bevestigingen en eventchecklists.">Briefing beheren</ContextLink>}
            <ContextLink href={eventCommandDestination(workspace,'timesheets')} context={{eventId:event.id}} className="inline-flex rounded-xl border px-3 py-2 text-sm font-bold">Werkstaten</ContextLink>
            {user.isAdmin&&<ContextLink href={eventCommandDestination(workspace,'workplaces')} context={{eventId:event.id}} className="inline-flex rounded-xl border px-3 py-2 text-sm font-bold" title="Open werkplaatsen, verantwoordelijken, personeel en shifts voor dit evenement.">Werkplaatsen & shifts</ContextLink>}
          </div>
          {!user.isAdmin&&assigned&&<Link prefetch={false} href={'/briefings?event='+encodeURIComponent(event.id)} className="inline-flex rounded-xl border px-3 py-2 text-sm font-bold">Briefing</Link>}
          {emergencyByEvent?<EmergencyInformationPanel
            locale={locale}
            compact
            canEdit={user.isAdmin}
            info={{
              eventId:event.id,
              eventName:event.name,
              eventAddress:event.address||'',
              emergencyNumber:emergencyByEvent.get(event.id)?.emergency_number||'',
              firstAidContact:emergencyByEvent.get(event.id)?.first_aid_contact||null,
              securityContact:emergencyByEvent.get(event.id)?.security_contact||null,
              assemblyPoint:emergencyByEvent.get(event.id)?.assembly_point||null,
              procedure:emergencyByEvent.get(event.id)?.procedure||null,
              updatedAt:emergencyByEvent.get(event.id)?.updated_at||null,
            }}
          />:retryRead(recoveryCopy.emergency,true)}

          <EventDocumentsPanel
            eventId={event.id}
            canManage={canManageDocuments}
            allowEventWide={user.isAdmin}
            workplaceOptions={documentWorkplaceOptions}
          />

          {!user.isAdmin&&<div className="rounded-xl border p-3 text-sm">
            <p><span className="font-semibold">Aanmelddeadline:</span> {operationalClock(registrationDeadline,locale)}</p>
            {!registrationOpen&&<p className="mt-1 font-semibold text-amber-600">Aanmelddeadline verstreken. Je kunt dit evenement nog bekijken, maar niet meer joinen.</p>}
            {capacityFull&&<p className="mt-1 font-semibold text-amber-600">Maximum aantal bevestigde deelnemers bereikt. Als er een plaats vrijkomt, krijgt de wachtlijst voorrang.</p>}
          </div>}

          {!user.isAdmin&&availabilityKnown&&registrationOpen&&<section className="space-y-3">
            <p className="font-semibold">Beschikbaarheid bevestigen</p>
            <ConfirmedWriteForm createAction={setEventAvailability} messages={availabilityFormCopy(locale)} timeoutMs={11_000} keepValues
              submitLabel="BESCHIKBAARHEID OPSLAAN" submitClassName="rounded-xl bg-violet-600 p-3 font-bold text-white md:col-span-3" className="grid gap-3 rounded-xl border p-3 md:grid-cols-3">
              <input type="hidden" name="event_id" value={event.id}/>
              <fieldset className="space-y-2">
                <legend className="text-sm font-semibold">Evenement</legend>
                <label className="flex items-center gap-2"><input required type="radio" name="response" value="can" defaultChecked={myResponse==='can'}/> Ja</label>
                <label className="flex items-center gap-2"><input required type="radio" name="response" value="cannot" defaultChecked={myResponse==='cannot'}/> Nee</label>
              </fieldset>
              <fieldset className="space-y-2">
                <legend className="text-sm font-semibold">Opbouw</legend>
                <label className="flex items-center gap-2"><input required type="radio" name="setup_available" value="yes" defaultChecked={myAvailability?.setup_available===true}/> Ja</label>
                <label className="flex items-center gap-2"><input required type="radio" name="setup_available" value="no" defaultChecked={myAvailability?.setup_available===false}/> Nee</label>
              </fieldset>
              <fieldset className="space-y-2">
                <legend className="text-sm font-semibold">Afbouw</legend>
                <label className="flex items-center gap-2"><input required type="radio" name="breakdown_available" value="yes" defaultChecked={myAvailability?.breakdown_available===true}/> Ja</label>
                <label className="flex items-center gap-2"><input required type="radio" name="breakdown_available" value="no" defaultChecked={myAvailability?.breakdown_available===false}/> Nee</label>
              </fieldset>
            </ConfirmedWriteForm>
          </section>}

          {!user.isAdmin&&availabilityKnown&&!registrationOpen&&!ended&&(assigned||myResponse==='can')&&<ConfirmedWriteForm createAction={setEventAvailability} messages={availabilityFormCopy(locale)} timeoutMs={11_000} keepValues
            submitLabel="IK KAN TOCH NIET" submitClassName="rounded-lg border border-red-500/50 px-3 py-2 text-sm font-bold text-red-500" className="rounded-xl border border-amber-500/40 p-3">
            <input type="hidden" name="event_id" value={event.id}/>
            <input type="hidden" name="response" value="cannot"/>
            <input type="hidden" name="setup_available" value="no"/>
            <input type="hidden" name="breakdown_available" value="no"/>
            <p className="mb-2 text-sm">Kun je toch niet meer deelnemen? Afmelden blijft mogelijk na de aanmelddeadline.</p>
            <label className="mb-3 grid gap-1 text-sm font-semibold">Reden van afmelding
              <textarea name="reason" required minLength={3} maxLength={1000} placeholder="Geef kort aan waarom je niet meer kunt deelnemen." className={input}/>
            </label>
          </ConfirmedWriteForm>}

          {!user.isAdmin&&started&&assigned&&<div className="rounded-xl border border-violet-500/30 bg-violet-500/5 p-3 text-sm">
            <p className="text-muted-foreground">Na afloop blijft de eventchat beschikbaar tot {operationalClock(chatUntil,locale)}.</p>
            <Link prefetch={false} href="/chat" className="mt-2 inline-block rounded-lg bg-violet-600 px-3 py-2 font-bold text-white">Chats openen</Link>
          </div>}

          {user.isAdmin&&<AdminOnly><div className="space-y-4">
            {(staffingKnown||(workplaceListKnown&&!eventWorkplaces.length))&&<section className="space-y-3 rounded-xl border p-3">
              {staffingKnown&&<div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="font-bold">Beschikbare mensen</h3>
                  <p className="text-sm text-muted-foreground">Wijs hier meteen een werkplek, diensturen en functie toe.</p>
                </div>
                <span className="text-sm text-muted-foreground">{canRows.length}</span>
              </div>}

              {workplaceListKnown&&!eventWorkplaces.length&&<div className="rounded-xl border border-amber-500/40 p-3">
                <p className="text-sm font-semibold">Maak eerst minstens één werkplek voor dit evenement.</p>
                <ConfirmedWriteForm createAction={addWorkplace} timeoutMs={15000} messages={workplaceMaintenanceCopy(locale)} submitClassName="rounded-xl bg-violet-600 px-4 py-3 font-bold text-white md:col-span-2" submitLabel="WERKPLEK TOEVOEGEN" className="mt-3 grid gap-2 md:grid-cols-2">
                  <input type="hidden" name="event_id" value={event.id}/>
                  <label data-no-translate className="grid gap-1 text-sm">{workplaceCopy.nameLabel}<input name="name" required maxLength={200} className={input}/></label>
                  <label data-no-translate className="grid gap-1 text-sm">{workplaceCopy.descriptionLabel}<input name="description" maxLength={1000} className={input}/></label>
                  <div data-no-translate><DateInput name="default_shift_start" initial={event.start_at} label={workplaceCopy.start} timeZoneLabel={workplaceCopy.zone}/></div>
                  <div data-no-translate><DateInput name="default_shift_end" initial={event.end_at} label={workplaceCopy.end} timeZoneLabel={workplaceCopy.zone}/></div>
                  <p data-no-translate className="text-sm text-muted-foreground md:col-span-2">{workplaceCopy.help}</p>
                </ConfirmedWriteForm>
              </div>}

              {staffingKnown&&(canRows.length
                ? <div className="space-y-3">{canRows.map(row=>{
                    const person=peopleById.get(row.user_id)
                    const alreadyAdded=memberKeys.has(`${event.id}:${row.user_id}`)
                    const waitingRows=canRows.filter(candidate=>candidate.response==='can'&&!memberKeys.has(`${event.id}:${candidate.user_id}`))
                    const waitlistPosition=!alreadyAdded&&row.response==='can'
                      ? waitingRows.findIndex(candidate=>candidate.user_id===row.user_id)+1
                      : 0
                    const existingShifts=adminShiftsByEventAndUser.get(`${event.id}:${row.user_id}`)||[]
                    return <article key={row.user_id} className="rounded-xl border p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="font-semibold">{person?.full_name||row.user_id}</p>
                          <p className="text-xs font-semibold text-violet-500">Voorkeur: {preferenceName(row.user_id)}</p>
                          <p className="text-xs text-muted-foreground">
                            {alreadyAdded?'Toegevoegd aan evenement':waitlistPosition>0?`Wachtlijst #${waitlistPosition}`:'Nog niet toegewezen'}
                            {existingShifts.length?` · ${existingShifts.length} dienst(en)`:''}
                          </p>
                        </div>
                        <div className="flex flex-wrap gap-1 text-xs font-bold">
                          {row.response==='can'&&<span className="rounded-full border border-emerald-500/50 px-2 py-1 text-emerald-600">EVENT</span>}
                          {row.setup_available&&<span className="rounded-full border border-sky-500/50 px-2 py-1 text-sky-500">OPBOUW</span>}
                          {row.breakdown_available&&<span className="rounded-full border border-amber-500/50 px-2 py-1 text-amber-500">AFBOUW</span>}
                        </div>
                      </div>

                      {existingShifts.length>0&&<div className="mt-2 space-y-1 rounded-lg bg-muted/40 p-2 text-xs">
                        {existingShifts.map(shift=>{
                          const workplace=eventWorkplaces.find(item=>item.id===shift.workplace_id)
                          return <p key={shift.id}>
                            {workplace?.name||'Werkplek'} · {shift.shift_kind==='setup'?'Opbouw':shift.shift_kind==='breakdown'?'Afbouw':'Evenement'} · {shift.role_name} · {operationalClock(shift.scheduled_start,locale)} → {operationalClock(shift.scheduled_end,locale)}
                          </p>
                        })}
                      </div>}

                      {schedulingReadComplete&&person&&eventWorkplaces.length>0&&<ConfirmedWriteForm createAction={assignAvailableCrewShift} messages={shiftPlanCopy(locale)} timeoutMs={15_000}
                        submitLabel={alreadyAdded?'DIENST TOEVOEGEN':'TOEWIJZEN + DIENST AANMAKEN'}
                        submitClassName="rounded-xl bg-violet-600 px-4 py-3 font-bold text-white md:col-span-2" className="mt-3 grid gap-2 md:grid-cols-2">
                        <input type="hidden" name="event_id" value={event.id}/>
                        <input type="hidden" name="user_id" value={row.user_id}/>
                        <label className="grid gap-1 text-sm">Werkplek
                          <select name="workplace_id" required className={input}>
                            <option value="">Werkplek kiezen…</option>
                            {eventWorkplaces.map(workplace=><option key={workplace.id} value={workplace.id}>{workplace.name}</option>)}
                          </select>
                        </label>
                        <label className="grid gap-1 text-sm">Rol / functie
                          <input name="role_name" required maxLength={200} placeholder="bv. Ticket Scan, Bar, Artistbegeleiding" className={input}/>
                        </label>
                        <label className="grid gap-1 text-sm">Shift-type
                          <select name="shift_kind" defaultValue={row.response==='can'?'event':row.setup_available?'setup':'breakdown'} className={input}>
                            {row.response==='can'&&<option value="event">Evenement</option>}
                            {row.setup_available&&<option value="setup">Opbouw — max. 3 dagen vooraf</option>}
                            {row.breakdown_available&&<option value="breakdown">Afbouw — max. 3 dagen nadien</option>}
                          </select>
                        </label>
                        <DateInput name="start" initial={event.start_at}/>
                        <DateInput name="end" initial={event.end_at}/>
                        <label className="flex items-center gap-2 text-sm md:col-span-2">
                          <input type="checkbox" name="overlap_allowed"/> Overlappende dienst expliciet toestaan
                        </label>
                      </ConfirmedWriteForm>}
                    </article>
                  })}</div>
                : <p className="text-sm text-muted-foreground">Nog niemand heeft beschikbaarheid bevestigd.</p>)}
            </section>}

            <details className="rounded-xl border p-3">
              <summary className="cursor-pointer font-semibold">Alle informatie bewerken</summary>
              <ConfirmedWriteForm createAction={updateEvent} messages={eventUpdateCopy(locale)} keepValues timeoutMs={15_000}
                className="mt-3 grid gap-3" submitLabel="WIJZIGINGEN OPSLAAN" submitClassName="rounded-xl bg-violet-600 p-3 font-bold">
                <input type="hidden" name="event_id" value={event.id}/>
                <input aria-label="Evenementnaam" name="name" required maxLength={200} defaultValue={event.name} className={input}/>
                <GeoapifyPlaceFields defaultVenue={event.venue} defaultAddress={event.address} defaultLatitude={event.latitude} defaultLongitude={event.longitude}/>
                <div className="grid gap-3 md:grid-cols-3">
                  <DateInput name="start_at" initial={event.start_at}/>
                  <DateInput name="end_at" initial={event.end_at}/>
                  <DateInput name="registration_deadline" label="Aanmelddeadline (leeg = start evenement)" initial={registrationDeadline} required={false}/>
                  <label className="grid gap-1 text-sm">Maximum bevestigde deelnemers<input name="max_joiners" type="number" min="1" max="10000" defaultValue={event.max_joiners??''} placeholder="Onbeperkt" className={input}/></label>
                  <label className="grid gap-1 text-sm">GPS-radius (m)<input name="radius" type="number" min={10} max={10000} defaultValue={event.checkin_radius_m} className={input}/></label>
                </div>
              </ConfirmedWriteForm>
            </details>

            <details className="rounded-xl border p-3">
              <summary className="cursor-pointer font-semibold">Evenement dupliceren</summary>
              <ConfirmedWriteForm createAction={duplicateEvent} messages={eventCreateCopy(locale)} timeoutMs={15000} submitLabel="Configuratie kopiëren" submitClassName="rounded-xl border p-3 disabled:opacity-50" className="mt-3 grid gap-2">
                <input type="hidden" name="event_id" value={event.id}/>
                <input name="name" required maxLength={200} defaultValue={`${event.name} — kopie`} className={input}/>
                <DateInput name="start_at"/>
                <DateInput name="end_at"/>
              </ConfirmedWriteForm>
            </details>

            <ArchiveEventButton eventId={event.id} eventName={event.name} eventStatus={event.status} locale={locale}/>
          </div></AdminOnly>}
        </div>
      </details>
    })}</div>

    {!focusedArchiveId&&archiveCenter}
  </main>
}
