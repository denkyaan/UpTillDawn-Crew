import { ResponsibleNotificationFocus } from '@/components/responsible/responsible-notification-focus'
import { findResponsibleNotificationTarget, notificationTargetId, responsibleNotificationUnavailable } from '@/lib/responsible-notification-target'
import { createClient } from '@/lib/supabase/crew-server'
import { IncidentForm } from '@/components/crew/incident-form'
import { IncidentControls } from '@/components/crew/incident-controls'
import { EmergencyInformationPanel } from '@/components/crew/emergency-information-panel'
import { redirect } from 'next/navigation'
import { getCurrentUser } from '@/lib/actions/auth'
import {requestUiLocale} from '@/lib/server-locale'
import {readCompleteRowPages} from '@/lib/complete-row-pages'
import {withRequestDeadline} from '@/lib/request-deadline'
import {incidentMetadataLabel,incidentStatusLabel,incidentTimeFormatter,incidentTimelineCopy} from '@/lib/events/incident-presentation'
import {incidentDossierCopy} from '@/lib/events/incident-dossier-copy'
import {observeEventEmergencyRead} from '@/lib/events/emergency-observation'
import {hasHelpId,observeIncidentRows} from '@/lib/events/incident-observations'
import {comparePostgresJsonTimestamps,postgresJsonTimestamp} from '@/lib/postgres-json-timestamp'
import {readIncidentMedia} from '@/lib/crew/incident-media'

export const dynamic='force-dynamic'

function isVideo(path:string|null){
  return Boolean(path&&/\.(mp4|webm|mov)(?:$|\?)/i.test(path))
}

export default async function Page({searchParams,officeHelp=false,promotionHelp=false}:{searchParams?:Promise<{event?:string;workplace?:string;user?:string;focus?:string;incident?:string;scope?:string}>;officeHelp?:boolean;promotionHelp?:boolean}){
  const params=!promotionHelp&&searchParams?await searchParams:{}
  const locale=await requestUiLocale()
  const helpCopy=officeHelpCopy[locale]
  const incidentTime=incidentTimeFormatter(locale)
  const timeline=incidentTimelineCopy[locale]
  const s=await createClient()
  const current=await getCurrentUser()
  if(!current)return null
  const user={id:current.id}
  const now=new Date().toISOString()
  const isAdmin=!promotionHelp&&current.role==='admin'
  const isResponsible=!promotionHelp&&current.role==='responsible_lead'
  const manager=isAdmin||isResponsible
  const scopedHelp=officeHelp||promotionHelp
  const noShift=()=> <section className="mx-auto max-w-4xl space-y-3 p-4 md:p-8" data-no-translate><h1 className="text-2xl font-bold">{helpCopy.noShift}</h1><p role="status">{helpCopy.unavailable}</p></section>
  const retryRead=(kind:'context'|'list'|'emergency')=><section data-incident-read-retry={kind} data-no-translate className="space-y-3 rounded-xl border p-4">
    <p role="status" className="text-muted-foreground">{kind==='context'?helpCopy.load:kind==='list'?helpCopy.listFailed:helpCopy.emergencyFailed}</p>
    <a href="" className="inline-flex rounded-xl border px-4 py-3 font-semibold">{incidentDossierCopy[locale].retry}</a>
  </section>
  const helpLoadFailed=()=> <main className="mx-auto max-w-4xl space-y-3 p-4 md:p-8" data-no-translate>
    <h1 className="text-2xl font-bold">{helpCopy.heading}</h1>
    {retryRead('context')}
  </main>
  const dossier=!scopedHelp&&params.scope==='dossier'
  const dossierEvent=dossier?notificationTargetId(params.event):null
  const dossierCopy=incidentDossierCopy[locale]
  const dossierUnavailable=(failed:boolean)=><main data-incident-dossier-unavailable data-no-translate className="mx-auto max-w-4xl space-y-3 p-4 md:p-8">
    <h1 className="text-2xl font-bold">{dossierCopy.heading}</h1>
    <p role="status">{failed?dossierCopy.load:dossierCopy.unavailable}</p>
    <a href={failed?'':'?'} className="inline-flex rounded-xl border px-4 py-3 font-semibold">{failed?dossierCopy.retry:dossierCopy.overview}</a>
  </main>
  if(dossier&&!dossierEvent)return dossierUnavailable(false)

  const eventQuery=s.from('events').select('id,name,address').neq('status','archived')
  if(dossierEvent)eventQuery.eq('id',dossierEvent).limit(1)
  if(!dossierEvent||!isAdmin)eventQuery.lte('start_at',now).gte('end_at',now)
  const incidentColumns='id,user_id,reporter_id,message,status,created_at,acknowledged_at,resolved_at,escalated_at,escalation_reason,event_id,workplace_id,photo_path,category,urgency,people_involved,action_taken'
  const incidentQuery=s.from('incidents').select(incidentColumns,{count:'exact'}).order('created_at',{ascending:false}).order('id',{ascending:false}).limit(100)
  if(dossierEvent)incidentQuery.eq('event_id',dossierEvent)
  const contextRead=<T,>(load:(signal:AbortSignal)=>PromiseLike<T>)=>
    withRequestDeadline(4200,load).catch(error=>({data:null,error}))
  const ownShifts=(signal:AbortSignal)=>s.from('shifts').select('id,event_id,workplace_id,scheduled_start,scheduled_end,events(name),workplaces(name)')
    .eq('user_id',user.id).neq('status','cancelled').neq('response_status','declined').lte('scheduled_start',now).gte('scheduled_end',now).order('scheduled_start').abortSignal(signal)
  const currentWork=(signal:AbortSignal)=>s.rpc('upt_current_work_context').abortSignal(signal)
  // The Promotion module is personal Help, even for users who also have
  // a manager role. Fetch only events/workplaces from the signed own scope.
  const promotionContext=promotionHelp?await Promise.all([contextRead(ownShifts),contextRead(currentWork)]):null
  const shiftRow=(row:{event_id:unknown;workplace_id:unknown})=>hasHelpId(row.event_id)&&hasHelpId(row.workplace_id)
  if(promotionContext){
    const own=observeIncidentRows(promotionContext[0],shiftRow)
    const ongoing=observeIncidentRows(promotionContext[1],shiftRow)
    if(!own||!ongoing)return helpLoadFailed()
    const eventIds=[...new Set([...own.map(row=>row.event_id),...ongoing.map(row=>row.event_id)])]
    if(!eventIds.length)return noShift()
    eventQuery.in('id',eventIds)
  }

  const eventRead=contextRead(signal=>eventQuery.abortSignal(signal)).then(result=>
    observeIncidentRows(result,event=>hasHelpId(event.id)&&typeof event.name==='string'))
  const emergencyRead=dossier?{data:[],error:null}:eventRead.then(async currentEvents=>{
    if(!currentEvents)return {data:null,error:true}
    if(!currentEvents.length)return {data:[],error:null}
    const liveIds=[...new Set(currentEvents.map(event=>event.id))]
    // An explicitly selected live event only needs its own emergency
    // details. Unrelated records cannot obscure that event's valid contact.
    const selected=params.event&&liveIds.includes(params.event)?[params.event]:liveIds
    return contextRead(signal=>s.from('event_emergency_information').select('*')
      .in('event_id',selected).retry(false).abortSignal(signal))
  })
  const incidentRead=(async()=>{
    if(!dossier){
      // Apply the live event and personal scopes before ordering/limiting.
      // Older reports from other events must not crowd out today's queue.
      const currentEvents=await eventRead
      if(!currentEvents)return {data:null,error:true,count:null}
      if(!currentEvents.length)return {data:[],error:null,count:0}
      incidentQuery.in('event_id',[...new Set(currentEvents.map(event=>event.id))])
      if(!manager)incidentQuery.or(`reporter_id.eq.${user.id},user_id.eq.${user.id}`)
    }
    return withRequestDeadline(5000,signal=>incidentQuery.abortSignal(signal)).catch(error=>({data:null,error,count:null}))
  })()
  const [
    knownEvents,
    {data:incidents,error,count:incidentCount},
    {data:shifts,error:shiftError},
    {data:currentContexts,error:currentContextError},
    {data:emergencyRows,error:emergencyError},
  ]=await Promise.all([
    eventRead,
    incidentRead,
    promotionContext?.[0]??contextRead(ownShifts),
    promotionContext?.[1]??contextRead(currentWork),
    emergencyRead,
  ])

  const knownShifts=observeIncidentRows({data:shifts,error:shiftError},shiftRow)
  const knownContexts=observeIncidentRows({data:currentContexts,error:currentContextError},shiftRow)
  type Report=NonNullable<typeof incidents>[number]
  const validIncident=(incident:Report)=>Boolean(incident&&hasHelpId(incident.id)&&
    (incident.event_id===null||hasHelpId(incident.event_id))&&typeof incident.message==='string'&&typeof incident.status==='string'&&
    postgresJsonTimestamp(incident.created_at)&&[incident.acknowledged_at,incident.resolved_at,incident.escalated_at]
      .every(time=>time==null||postgresJsonTimestamp(time)!==null))
  const sample=observeIncidentRows({data:incidents,error},validIncident)
  const knownIncidents=sample&&incidentCount!==null&&Number.isSafeInteger(incidentCount)&&incidentCount>=0&&
    sample.length===Math.min(incidentCount,100)&&new Set(sample.map(report=>report.id)).size===sample.length?sample:null
  const scopedEvent=dossierEvent?knownEvents?.find(event=>event.id===dossierEvent):null
  if(dossier&&!knownEvents)return dossierUnavailable(true)
  if(dossier&&!scopedEvent)return dossierUnavailable(false)
  if(dossier&&!knownIncidents)return dossierUnavailable(true)
  const activeEventIds=new Set(knownEvents?.map(event=>event.id))
  const activeShifts=(knownShifts??[]).filter(shift=>activeEventIds.has(shift.event_id))
  const currentContext=knownContexts?.find(row=>activeEventIds.has(row.event_id))||null
  const emergencyByEvent=observeEventEmergencyRead({data:emergencyRows,error:emergencyError})
  const emergencyUnavailable=emergencyByEvent===null
  if(dossier&&!isAdmin&&(!knownContexts||(!knownShifts&&currentContext?.event_id!==dossierEvent)))return dossierUnavailable(true)
  if(!dossier&&(!knownEvents||(!isAdmin&&(!knownContexts||(!knownShifts&&!currentContext)))))return helpLoadFailed()

  const responsibleRead=isResponsible
    ? await contextRead(signal=>s.from('responsible_assignments').select('event_id,workplace_id').eq('user_id',user.id).abortSignal(signal))
    : {data:[],error:null}
  const responsibleAssignments=observeIncidentRows(responsibleRead,shiftRow)
  if(dossier&&!responsibleAssignments)return dossierUnavailable(true)
  if(dossier&&!isAdmin&&currentContext?.event_id!==dossierEvent&&!activeShifts.some(shift=>shift.event_id===dossierEvent))return dossierUnavailable(false)
  const responsiblePairs=new Set(responsibleAssignments?.map(row=>`${row.event_id}:${row.workplace_id}`))

  if(scopedHelp&&!isAdmin&&(!knownEvents?.length||!activeShifts.length&&!currentContext))return noShift()
  if(!isAdmin&&!activeShifts.length&&!currentContext)redirect('/events')
  if(!knownEvents?.length){
    if(!isAdmin)redirect('/events')
    return <main className="mx-auto max-w-4xl p-4 md:p-8" data-no-translate><p role="status" className="rounded-xl border p-4 text-muted-foreground">{incidentsNotOpen[locale]}</p></main>
  }

  const listFailed=!knownIncidents||!responsibleAssignments
  const canShowIncident=(incident:NonNullable<typeof incidents>[number])=>{
    if(!incident.event_id||!activeEventIds.has(incident.event_id)||(dossierEvent&&incident.event_id!==dossierEvent))return false
    if(isAdmin)return true
    if(isResponsible)return Boolean(incident.workplace_id&&responsiblePairs.has(`${incident.event_id}:${incident.workplace_id}`))
    if(promotionHelp&&incident.workplace_id&&
       !activeShifts.some(shift=>shift.event_id===incident.event_id&&shift.workplace_id===incident.workplace_id)&&
       !(currentContext?.event_id===incident.event_id&&currentContext?.workplace_id===incident.workplace_id))return false
    return incident.reporter_id===user.id||incident.user_id===user.id
  }
  let visibleIncidents=(listFailed?[]:knownIncidents).filter(canShowIncident)
  const scopedFocus=(i:typeof visibleIncidents[number])=>Boolean(
    (params.event&&i.event_id===params.event)||(params.workplace&&i.workplace_id===params.workplace)
    ||(params.user&&(i.reporter_id===params.user||i.user_id===params.user)))
  const requestedIncident=notificationTargetId(params.incident)
  let exactIncident=findResponsibleNotificationTarget(visibleIncidents,requestedIncident,params,i=>i)
  let targetReadFailed=false
  let olderSelectionIncluded=false
  if(!listFailed&&requestedIncident&&!exactIncident&&!visibleIncidents.some(row=>row.id===requestedIncident)){
    // Resolve the link only inside a verified event/workplace scope. The
    // requested incident ID is never passed to the database.
    const expectedEvent=dossierEvent??notificationTargetId(params.event)
    const expectedWorkplace=notificationTargetId(params.workplace)
    const permittedWorkplace=!isResponsible||Boolean(expectedWorkplace&&responsiblePairs.has(`${expectedEvent}:${expectedWorkplace}`))
    if(expectedEvent&&activeEventIds.has(expectedEvent)&&permittedWorkplace&&(params.workplace===undefined||expectedWorkplace)){
      const scopedRows=await withRequestDeadline(4200,signal=>readCompleteRowPages(async(from,to)=>{
        const query=s.from('incidents').select(incidentColumns,{count:'exact'}).eq('event_id',expectedEvent)
        if(expectedWorkplace)query.eq('workplace_id',expectedWorkplace)
        if(!manager)query.or(`reporter_id.eq.${user.id},user_id.eq.${user.id}`)
        const page=await query.order('id').retry(false).abortSignal(signal).range(from,to)
        if(page.error!==null)throw Error('incident_target_unavailable')
        return page
      },row=>validIncident(row)&&row.event_id===expectedEvent&&(!expectedWorkplace||row.workplace_id===expectedWorkplace)?row.id:null,
      'incident_target_unavailable',signal)).catch(()=>null)
      if(!scopedRows)targetReadFailed=true
      else {
        const allowed=findResponsibleNotificationTarget(scopedRows.filter(canShowIncident),requestedIncident,params,i=>i)
        if(allowed){exactIncident=allowed;visibleIncidents.push(allowed);olderSelectionIncluded=true}
      }
    }
  }
  const targetLoadCopy={
    nl:'De gekozen melding kon niet worden geladen.',
    fr:'Impossible de charger le signalement sélectionné.',
    en:'The selected report could not be loaded.',
    de:'Die ausgewählte Meldung konnte nicht geladen werden.',
  }[locale]
  const incidentAnchor=!listFailed&&exactIncident?'incident-'+exactIncident.id:null
  visibleIncidents=[...visibleIncidents].sort((a,b)=>{
    const score=(incident:typeof visibleIncidents[number])=>Number(Boolean(params.event&&incident.event_id===params.event))*4+Number(Boolean(params.workplace&&incident.workplace_id===params.workplace))*2+Number(Boolean(params.user&&(incident.reporter_id===params.user||incident.user_id===params.user)))
    return (Number(b===exactIncident)-Number(a===exactIncident))||score(b)-score(a)||(comparePostgresJsonTimestamps(b.created_at,a.created_at)??0)||b.id.localeCompare(a.id)
  })
  const legacyAnchor=!requestedIncident?visibleIncidents.find(scopedFocus)?.id:undefined
  const activeShift=activeShifts.find(shift=>shift.id===currentContext?.shift_id)||activeShifts[0]
  const contextMap=new Map(activeShifts.map(shift=>[
    `${shift.event_id}:${shift.workplace_id}`,
    {
      event_id:shift.event_id,
      workplace_id:shift.workplace_id,
      event_name:shift.events?.name||'Evenement',
      workplace_name:shift.workplaces?.name||'Werkplek',
    },
  ]))
  if(currentContext)contextMap.set(
    `${currentContext.event_id}:${currentContext.workplace_id}`,
    {
      event_id:currentContext.event_id,
      workplace_id:currentContext.workplace_id,
      event_name:currentContext.event_name||'Evenement',
      workplace_name:currentContext.workplace_name||'Werkplek',
    },
  )
  const contexts=[...contextMap.values()]
  const soleLiveEvent=isAdmin&&knownEvents.length===1?knownEvents[0]:null
  const selectedLiveEvent=params.event&&activeEventIds.has(params.event)?params.event:null
  const emergencyEvent=dossier?null:knownEvents.find(event=>event.id===(selectedLiveEvent||currentContext?.event_id||activeShift?.event_id||soleLiveEvent?.id))||null
  const emergencyInfo=emergencyEvent?emergencyByEvent?.get(emergencyEvent.id)||null:null

  const paths=[...new Set(visibleIncidents.flatMap(row=>row.photo_path?[row.photo_path]:[]))]
  const {urls:signedMedia,incomplete:mediaReadFailed}=await readIncidentMedia(paths,
    (batch,seconds)=>s.storage.from('incident-photos').createSignedUrls(batch,seconds))

  return <main className="mx-auto max-w-4xl space-y-5 p-4 pb-28 md:p-8">
    <div data-no-translate><h1 className="text-3xl font-black">{scopedHelp?helpCopy.heading:manager?timeline.managerHeading:timeline.heading}</h1>{manager&&<p className="text-sm text-muted-foreground">{timeline.managerIntro}</p>}</div>
    {!dossier&&isAdmin&&!knownContexts&&retryRead('context')}
    {!dossier&&emergencyUnavailable&&retryRead('emergency')}
    {emergencyEvent&&!emergencyUnavailable&&<EmergencyInformationPanel
      locale={locale}
      info={{
        eventId:emergencyEvent.id,
        eventName:emergencyEvent.name,
        eventAddress:emergencyEvent.address||'',
        emergencyNumber:emergencyInfo?.emergency_number||'',
        firstAidContact:emergencyInfo?.first_aid_contact||null,
        securityContact:emergencyInfo?.security_contact||null,
        assemblyPoint:emergencyInfo?.assembly_point||null,
        procedure:emergencyInfo?.procedure||null,
        updatedAt:emergencyInfo?.updated_at||null,
      }}
    />}
    {scopedEvent&&<div data-incident-dossier data-no-translate className="rounded-xl border p-4">
      <h2 className="font-bold">{dossierCopy.heading}: {scopedEvent.name}</h2>
      <a href="?" className="underline">{dossierCopy.overview}</a>
      {(incidentCount??0)>100&&<p role="status">{olderSelectionIncluded?dossierCopy.cappedWithSelection:dossierCopy.capped}</p>}
    </div>}
    {!isAdmin&&!dossier&&<IncidentForm
      locale={locale}
      userId={user.id}
      events={knownEvents.filter(event=>activeShifts.some(shift=>shift.event_id===event.id)||
        event.id===currentContext?.event_id)}
      contexts={contexts}
      defaultEventId={currentContext?.event_id||activeShift?.event_id}
      defaultWorkplaceId={currentContext?.workplace_id||activeShift?.workplace_id}
    />}

    <h2 data-no-translate className="text-xl font-bold">{manager?timeline.openReports:timeline.myReports}</h2>
    {mediaReadFailed&&<section data-incident-media-retry data-no-translate className="space-y-2 rounded-xl border p-3">
      <p role="status">{mediaRetryCopy[locale]}</p><a href="" className="inline-flex rounded-xl border px-4 py-3 font-semibold">{dossierCopy.retry}</a>
    </section>}
    {incidentAnchor&&<ResponsibleNotificationFocus anchor={incidentAnchor}/>}
    {targetReadFailed&&<section data-incident-target-retry data-no-translate className="space-y-2 rounded-xl border p-3">
      <p role="alert">{targetLoadCopy}</p><a href="" className="inline-flex rounded-xl border px-4 py-3 font-semibold">{dossierCopy.retry}</a>
    </section>}
    {!listFailed&&!targetReadFailed&&params.incident!==undefined&&!incidentAnchor&&<p role="status" className="rounded-xl border p-3 text-sm text-muted-foreground">{responsibleNotificationUnavailable[locale]}</p>}
    {listFailed
      ? retryRead('list')
      : !visibleIncidents.length
        ? <p data-no-translate className="text-muted-foreground">{timeline.empty}</p>
        : visibleIncidents.map(i=>{
          const focused=requestedIncident?i===exactIncident:scopedFocus(i)
          const id=i.id===legacyAnchor?'help-focus':'incident-'+i.id
          return <article id={id} tabIndex={i===exactIncident?-1:undefined} key={i.id} className={'scroll-mt-24 rounded-xl border p-4 '+(focused?'border-violet-500/70 ring-1 ring-violet-500/20':'')}>
            <div className="flex items-start justify-between gap-3">
              <p data-no-translate className="whitespace-pre-wrap">{i.message}</p>
              <div data-no-translate className="flex flex-wrap justify-end gap-2">
                <span className="rounded-full border px-2 py-1 text-xs font-bold">{incidentStatusLabel(i.status,locale)}</span>
                {i.escalated_at&&!i.resolved_at&&<span className="rounded-full border border-red-500/50 bg-red-500/10 px-2 py-1 text-xs font-black text-red-600">{timeline.escalated}</span>}
              </div>
            </div>
            <p data-incident-metadata data-no-translate className="mt-2 text-sm text-muted-foreground">{incidentTime(i.created_at)} · {incidentMetadataLabel(i.category,locale)} · {incidentMetadataLabel(i.urgency,locale)}</p>
            {i.people_involved&&<p data-no-translate className="mt-1 text-sm text-muted-foreground">{timeline.people}: {i.people_involved}</p>}
            {i.action_taken&&<p data-no-translate className="mt-1 text-sm text-muted-foreground">{timeline.action}: {i.action_taken}</p>}
            {i.escalated_at&&<p data-no-translate className="mt-1 text-sm font-semibold text-red-600">{timeline.escalation} · {incidentTime(i.escalated_at)}</p>}
            {i.acknowledged_at&&<p data-no-translate className="text-sm text-muted-foreground">{timeline.acknowledged}: {incidentTime(i.acknowledged_at)}</p>}
            {i.resolved_at&&<p data-no-translate className="text-sm text-muted-foreground">{timeline.resolved}: {incidentTime(i.resolved_at)}</p>}
            {i.photo_path&&<IncidentMedia url={signedMedia.get(i.photo_path)} video={isVideo(i.photo_path)} locale={locale}/>}
            {manager&&<IncidentControls id={i.id} status={i.status} resolved={Boolean(i.resolved_at)} locale={locale}/>}
          </article>})}
  </main>
}

const incidentsNotOpen={
 nl:'Incidenten zijn beschikbaar vanaf de start van een lopend evenement.',
 fr:'Les incidents sont disponibles dès le début d’un événement en cours.',
 en:'Incidents are available from the start of an active event.',
 de:'Vorfälle sind ab dem Start einer laufenden Veranstaltung verfügbar.',
} as const

const officeHelpCopy={
 nl:{heading:'Hulp melden',noShift:'Geen actieve shift',unavailable:'Hulp melden is beschikbaar tijdens je shift bij een lopend evenement.',load:'Huidige werkcontext kon niet worden geladen.',listFailed:'Incidentmeldingen konden niet worden geladen.',emergencyFailed:'Noodinformatie kon niet worden geladen.'},
 fr:{heading:'Demander de l’aide',noShift:'Aucun service actif',unavailable:'Vous pouvez demander de l’aide pendant votre service à un événement en cours.',load:'Impossible de charger le contexte de travail actuel.',listFailed:'Impossible de charger les signalements d’incident.',emergencyFailed:'Impossible de charger les informations d’urgence.'},
 en:{heading:'Request help',noShift:'No active shift',unavailable:'You can request help during your shift at an ongoing event.',load:'Unable to load your current work context.',listFailed:'Unable to load incident reports.',emergencyFailed:'Unable to load emergency information.'},
 de:{heading:'Hilfe anfordern',noShift:'Keine aktive Schicht',unavailable:'Du kannst während deiner Schicht bei einer laufenden Veranstaltung Hilfe anfordern.',load:'Der aktuelle Arbeitskontext konnte nicht geladen werden.',listFailed:'Vorfallmeldungen konnten nicht geladen werden.',emergencyFailed:'Notfallinformationen konnten nicht geladen werden.'},
} as const

const mediaRetryCopy={
 nl:'De meldingen zijn beschikbaar. Niet alle bijlagen konden worden geladen.',
 fr:'Les signalements sont disponibles. Certaines pièces jointes n’ont pas pu être chargées.',
 en:'Reports are available. Some attachments could not load.',
 de:'Die Meldungen sind verfügbar. Einige Anhänge konnten nicht geladen werden.'
} as const

const mediaUnavailable={
 nl:'Incidentmedia wordt gecontroleerd of is niet beschikbaar.',
 fr:'Média de l’incident en cours de contrôle ou indisponible.',
 en:'Incident media is being checked or is unavailable.',
 de:'Vorfallmedium wird geprüft oder ist nicht verfügbar.'
} as const
function IncidentMedia({url,video,locale}:{url?:string;video:boolean;locale:keyof typeof mediaUnavailable}){
  if(!url)return <span role="status" className="mt-2 block text-sm text-muted-foreground">{mediaUnavailable[locale]}</span>
  if(video)return <video src={url} controls playsInline className="mt-3 max-h-96 w-full rounded-xl border bg-black"/>
  return <a href={url} target="_blank" rel="noreferrer" className="mt-3 block overflow-hidden rounded-xl border">
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img src={url} alt="Incidentfoto" className="max-h-80 w-full object-contain bg-black/20"/>
  </a>
}
