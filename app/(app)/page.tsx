import Link from 'next/link'
import { Suspense } from 'react'
import { CalendarDays, Clock3, MapPin, AlertTriangle, ArrowRight, ClipboardCheck, PackageCheck, ListTodo } from 'lucide-react'
import { redirect } from 'next/navigation'
import {cookies} from 'next/headers'
import { createClient } from '@/lib/supabase/crew-server'
import { boundedQueries } from '@/lib/administration/bounded-queries'
import {dashboardOverviewRead,dashboardId,dashboardPeriod} from '@/lib/dashboard-overview-reads'
import { ManagerOnly } from '@/components/auth/manager-only'
import { AssignedEventOnly } from '@/components/auth/assigned-event-only'
import { getCurrentUser } from '@/lib/actions/auth'
import {requestUiLocale} from '@/lib/server-locale'
import {dashboardNextAction,dashboardActionCopy,DASHBOARD_EVENT_RETENTION_MS,dashboardEarliestEventEnd} from '@/lib/dashboard-next-action'
import {ResponsibleLivePersonnel} from '@/components/responsible/responsible-live-personnel'
import {StaffWorkplacePersonnel} from '@/components/crew/staff-workplace-personnel'
import {DashboardLiveStatusRecovery} from '@/components/crew/dashboard-live-status-recovery'
import {readDashboardResponsible,readDashboardStaff} from '@/lib/dashboard-live-personnel'

export const dynamic = 'force-dynamic'

function Card({ href, icon: Icon, title, value }: { href: string; icon: typeof CalendarDays; title: string; value: number|null }) {
  return <Link href={href} className="block w-full rounded-2xl border border-border bg-card p-5" prefetch={false}>
    <div className="flex items-center justify-between"><Icon className="h-5 w-5 text-violet-400"/><ArrowRight className="h-4 w-4 text-muted-foreground"/></div>
    <div className="mt-5 text-3xl font-black">{value??'—'}</div>
    <div className="text-sm text-muted-foreground">{title}</div>
  </Link>
}

async function DashboardOverview({current}:{current:NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>}) {
  const user={id:current.id}
  // Keep identity visible independently from the data-heavy overview below.
  // The authenticated shell can render the user's name without a duplicate profile lookup.
  const [s,locale] = await Promise.all([createClient(),requestUiLocale()])
  const nowDate = new Date()
  const nowMs = nowDate.getTime()
  const [eventsResult, shiftsResult, incidentsResult, membershipsResult, responsibleAssignmentsResult] = await boundedQueries([
    // Older rows cannot contribute to any of the dashboard's visible windows.
    // Filter them before PostgREST materializes and sends them to the Worker.
    dashboardOverviewRead(signal=>s.from('events').select('id,name,venue,start_at,end_at,status').neq('status','archived').gte('end_at',dashboardEarliestEventEnd(nowMs)).order('start_at', { ascending: true }).retry(false).abortSignal(signal),
      event=>dashboardId(event.id)&&typeof event.name==='string'&&dashboardPeriod(event.start_at,event.end_at),event=>event.id),
    dashboardOverviewRead(signal=>s.from('shifts').select('id,workplace_id,event_id,scheduled_start,scheduled_end,response_status').eq('user_id', user.id).neq('status','cancelled').neq('response_status','declined').gte('scheduled_end',nowDate.toISOString()).order('scheduled_start', { ascending: true }).retry(false).abortSignal(signal),
      shift=>dashboardId(shift.id)&&dashboardId(shift.event_id)&&dashboardId(shift.workplace_id)&&dashboardPeriod(shift.scheduled_start,shift.scheduled_end),shift=>shift.id),
    dashboardOverviewRead(signal=>s.from('incidents').select('id,event_id,workplace_id').neq('status', 'resolved').retry(false).abortSignal(signal),
      incident=>dashboardId(incident.id)&&(incident.event_id===null||dashboardId(incident.event_id))&&(incident.workplace_id===null||dashboardId(incident.workplace_id)),incident=>incident.id),
    dashboardOverviewRead(signal=>s.from('event_members').select('event_id,event_role').eq('user_id', user.id).retry(false).abortSignal(signal),
      member=>dashboardId(member.event_id),member=>member.event_id),
    dashboardOverviewRead(signal=>s.from('responsible_assignments').select('event_id,workplace_id').eq('user_id', user.id).retry(false).abortSignal(signal),
      assignment=>dashboardId(assignment.event_id)&&dashboardId(assignment.workplace_id),assignment=>assignment.event_id+':'+assignment.workplace_id),
  ],3)



  const rawEvents = eventsResult.data || []
  const eventById = new Map(rawEvents.map(event=>[event.id,event]))
  const shifts = shiftsResult.data || []
  const memberships = membershipsResult.data || []
  const activeEventIds = new Set(rawEvents.filter(event=>Date.parse(event.start_at)<=nowMs&&Date.parse(event.end_at)>=nowMs).map(event=>event.id))
  const openEventIds = new Set(rawEvents.filter(event=>Date.parse(event.end_at)>=nowMs).map(event=>event.id))
  const responsibleAssignments=responsibleAssignmentsResult.data||[]
  const assignedEventIds=new Set([
    ...memberships.map(member=>member.event_id),
    ...shifts.map(shift=>shift.event_id),
    ...(current.role==='responsible_lead'?responsibleAssignments.map(row=>row.event_id):[]),
  ])
  const events=rawEvents.filter(event=>{
    const end=Date.parse(event.end_at)
    const visibleWhileOpen=event.status!=='archived'&&nowMs<=end
    const assigned=assignedEventIds.has(event.id)&&nowMs<=end+DASHBOARD_EVENT_RETENTION_MS
    return visibleWhileOpen||assigned
  })
  const hasEventAssignment = memberships.some(member => openEventIds.has(member.event_id))
    || shifts.some(shift=>Date.parse(shift.scheduled_end)>=nowMs)
    || (current.role==='responsible_lead'&&responsibleAssignments.some(row=>{
      const event=eventById.get(row.event_id)
      return Boolean(event&&Date.parse(event.end_at)+DASHBOARD_EVENT_RETENTION_MS>=nowMs)
    }))
  const activeResponsibleAssignments=responsibleAssignments
    .filter(assignment=>activeEventIds.has(assignment.event_id))
  const activeResponsibleWorkplaces=new Set(activeResponsibleAssignments.map(assignment=>assignment.workplace_id))
  const hasActiveIncidentContext = !incidentsResult.error&&current.role === 'responsible_lead' && activeResponsibleAssignments.length>0
  const activeIncidentCount = (incidentsResult.data || []).filter(incident =>
    Boolean(
      incident.event_id
      && activeEventIds.has(incident.event_id)
      && incident.workplace_id
      && activeResponsibleWorkplaces.has(incident.workplace_id)
    )
  ).length

  // A delayed optional personnel feed must not take the event or next action offline.
  const staffLivePeople=current.role==='staff'&&!shiftsResult.error
    ?await readDashboardStaff(new Set(shifts.filter(shift=>Date.parse(shift.scheduled_start)<=nowMs&&Date.parse(shift.scheduled_end)>=nowMs).map(shift=>shift.workplace_id)),
      signal=>s.rpc('upt_staff_workplace_live_status_visible',undefined,{get:true}).abortSignal(signal).retry(false))
    :null
  const responsibleLivePeople=current.role==='responsible_lead'&&!responsibleAssignmentsResult.error&&!eventsResult.error
    ?await readDashboardResponsible(activeResponsibleWorkplaces,
      signal=>s.rpc('upt_manager_live_sessions_with_names',undefined,{get:true}).abortSignal(signal).retry(false),
      (sessionIds,signal)=>s.from('break_sessions').select('work_session_id,started_at,ended_at').in('work_session_id',sessionIds).order('started_at').abortSignal(signal).retry(false))
    :null

  const overviewSources=[eventsResult,shiftsResult,incidentsResult,membershipsResult,responsibleAssignmentsResult]
  const hasLoadError=overviewSources.some(result=>result.error)
  // Do not suggest a fallback action when event/shift assignments failed to load.
  const action=!shiftsResult.error&&!eventsResult.error&&!membershipsResult.error&&!responsibleAssignmentsResult.error
    ?dashboardNextAction(shifts,nowMs,hasEventAssignment):null
  const actionText=action?dashboardActionCopy[locale][action.kind]:null
  const upcomingEvents=events.filter(event=>Date.parse(event.end_at)>=nowMs)

  const recovery={
    nl:['Niet alle gegevens konden worden geladen. De beschikbare onderdelen blijven bruikbaar.','Opnieuw proberen'],
    fr:['Certaines données n’ont pas pu être chargées. Le reste reste disponible.','Réessayer'],
    en:['Some information could not be loaded. The available sections still work.','Try again'],
    de:['Einige Daten konnten nicht geladen werden. Die verfügbaren Bereiche bleiben nutzbar.','Erneut versuchen'],
  }[locale]
  return <>{hasLoadError && <div role="status" data-dashboard-overview-recovery data-no-translate className="flex flex-wrap gap-3 rounded-xl border border-amber-500/40 p-4">
    <p>{recovery[0]}</p><Link href="/" replace prefetch={false} className="font-bold underline">{recovery[1]}</Link>
  </div>}
    {action&&actionText&&<section data-next-action={action.kind} className="rounded-2xl border border-violet-500/40 bg-violet-500/5 p-5">
      <p className="text-xs font-bold uppercase tracking-widest text-violet-400">{dashboardActionCopy[locale].heading}</p>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0 flex-1"><h2 className="text-xl font-black">{actionText.title}</h2><p className="mt-1 text-sm text-muted-foreground">{actionText.description}</p>
          {action.shiftStart&&<time className="mt-2 block text-xs font-semibold" dateTime={action.shiftStart}>{new Date(action.shiftStart).toLocaleString(locale==='nl'?'nl-BE':locale==='fr'?'fr-BE':locale==='de'?'de-BE':'en-BE',{timeZone:'Europe/Brussels',dateStyle:'medium',timeStyle:'short'})}</time>}
        </div>
        <Link data-next-action-link href={action.href} className="inline-flex items-center gap-2 rounded-xl bg-violet-600 px-4 py-3 text-sm font-bold text-white" prefetch={false}>{actionText.button}<ArrowRight className="h-4 w-4"/></Link>
      </div>
    </section>}
    <section className="grid gap-4 md:grid-cols-3">
      <Card href="/events" icon={CalendarDays} title="Evenementen" value={eventsResult.error?null:upcomingEvents.length}/>
      <AssignedEventOnly available={hasEventAssignment}><Card href="/workplaces" icon={Clock3} title="Werkplaatsen & shifts" value={shiftsResult.error?null:shifts.length}/></AssignedEventOnly>
      {hasActiveIncidentContext && <ManagerOnly><Card href="/incidents" icon={AlertTriangle} title="Open incidenten" value={activeIncidentCount}/></ManagerOnly>}
    </section>
    {current.role==='staff'&&hasEventAssignment&&<details className="space-y-3 rounded-2xl border bg-card p-4"><summary className="cursor-pointer font-bold">Mijn evenement · Meer functies</summary>
      <div><h2 className="text-lg font-bold">Mijn evenement</h2><p className="text-sm text-muted-foreground">Directe toegang tot je toegewezen werk, instructies en materiaal.</p></div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Link href="/operations" className="rounded-xl border p-4" prefetch={false}><Clock3 className="mb-3 h-5 w-5 text-violet-400"/><p className="font-bold">Mijn werkuren</p><p className="text-xs text-muted-foreground">Start, pauze en stop je werk via de geldige workflow.</p></Link>
        <Link href="/briefings" className="rounded-xl border p-4" prefetch={false}><ClipboardCheck className="mb-3 h-5 w-5 text-violet-400"/><p className="font-bold">Briefing</p><p className="text-xs text-muted-foreground">Lees en bevestig je instructies vóór je shift.</p></Link>
        <Link href="/workplaces" className="rounded-xl border p-4" prefetch={false}><MapPin className="mb-3 h-5 w-5 text-violet-400"/><p className="font-bold">Werkplaats & shift</p><p className="text-xs text-muted-foreground">Bekijk waar en wanneer je bent ingepland.</p></Link>
        <Link href="/inventory" className="rounded-xl border p-4" prefetch={false}><PackageCheck className="mb-3 h-5 w-5 text-violet-400"/><p className="font-bold">Inventaris</p><p className="text-xs text-muted-foreground">Bekijk materiaal van je toegewezen werkplek.</p></Link>
      </div>
    </details>}
    {current.role==='staff'&&<section data-dashboard-live-personnel className="space-y-3 rounded-2xl border bg-card p-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold">Personeel van mijn werkplek</h2>
          <p className="text-sm text-muted-foreground">Live status van personeel op jouw werkplek.</p>
        </div>
        {staffLivePeople!==null&&<span data-dashboard-live-count className="text-sm text-muted-foreground">{staffLivePeople.length} actief</span>}
      </div>
      {staffLivePeople===null?<DashboardLiveStatusRecovery locale={locale} autoRefresh/>:<StaffWorkplacePersonnel people={staffLivePeople}/>}
    </section>}
    {current.role==='responsible_lead'&&activeResponsibleAssignments.length>0&&<details className="space-y-3 rounded-2xl border bg-card p-4"><summary className="cursor-pointer font-bold">Mijn operationele werkplek · Meer functies</summary>
      <div><h2 className="text-lg font-bold">Mijn operationele werkplek</h2><p className="text-sm text-muted-foreground">Directe toegang tot de functies die je als verantwoordelijke tijdens het evenement gebruikt.</p></div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Link href="/operations" className="rounded-xl border p-4" prefetch={false}><Clock3 className="mb-3 h-5 w-5 text-violet-400"/><p className="font-bold">Mijn werkuren</p><p className="text-xs text-muted-foreground">Werk, pauze en operationele opvolging.</p></Link>
        <Link href="/briefings" className="rounded-xl border p-4" prefetch={false}><ClipboardCheck className="mb-3 h-5 w-5 text-violet-400"/><p className="font-bold">Briefing & checklists</p><p className="text-xs text-muted-foreground">Instructies en opening- of sluitchecklists.</p></Link>
        <Link href="/inventory" className="rounded-xl border p-4" prefetch={false}><PackageCheck className="mb-3 h-5 w-5 text-violet-400"/><p className="font-bold">Inventaris</p><p className="text-xs text-muted-foreground">Controleer materiaal en meld ontbrekend of defect materiaal.</p></Link>
        <Link href="/tasks" className="rounded-xl border p-4" prefetch={false}><ListTodo className="mb-3 h-5 w-5 text-violet-400"/><p className="font-bold">Taken</p><p className="text-xs text-muted-foreground">Volg taken van je eigen werkplek op.</p></Link>
      </div>
    </details>}
    {current.role==='responsible_lead'&&<section data-dashboard-live-personnel className="space-y-3 rounded-2xl border bg-card p-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold">Personeel van mijn werkplek</h2>
          <p className="text-sm text-muted-foreground">Live status en lopende werk- of pauzetimer.</p>
        </div>
        {responsibleLivePeople!==null&&<span data-dashboard-live-count className="text-sm text-muted-foreground">{responsibleLivePeople.length} actief</span>}
      </div>
      {responsibleLivePeople===null?<DashboardLiveStatusRecovery locale={locale}/>:<ResponsibleLivePersonnel people={responsibleLivePeople}/>}
    </section>}
    <section>
      <h2 className="mb-3 text-lg font-bold">Komende evenementen</h2>
      <div className="grid gap-3">
        {eventsResult.error?null:upcomingEvents.length ? upcomingEvents.slice(0, 3).map(event => <Link href="/events" key={event.id} className="flex items-center justify-between rounded-2xl border border-border bg-card p-4" prefetch={false}><div><div className="font-bold">{event.name}</div><div className="flex gap-2 text-sm text-muted-foreground"><MapPin className="h-4 w-4"/>{event.venue || 'Locatie nog niet ingesteld'}</div></div><ArrowRight className="h-5 w-5"/></Link>) : <div className="rounded-2xl border border-dashed p-8 text-center text-muted-foreground">Geen evenementen beschikbaar.</div>}
      </div>
    </section>
</>
}

export default async function Dashboard() {
  const current=await getCurrentUser()
  if(!current)return null
  // Installed PWAs launch at '/'. A workspace preference is NOT an
  // authorization token: bind it to the authenticated account, then verify
  // the real God Mode session and portal assignment before any redirect.
  const savedRaw=(await cookies()).get('uptilldawn-last-workspace')?.value
  let saved:string|undefined
  try{saved=savedRaw?decodeURIComponent(savedRaw):undefined}catch{saved=undefined}
  const workspace=saved?.startsWith(current.id+':')?saved.slice(current.id.length+1):null
  const supabase=await createClient()
  if(workspace==='god-mode'&&current.isOwner){
    const token=(await cookies()).get('uptilldawn-god-session')?.value
    if(token){
      const {data:valid,error}=await supabase.rpc('upt_god_session_valid',{p_token:token})
      if(!error&&valid===true)redirect('/god-mode')
    }
    // Expired God Mode requires a new Maker action; never silently land in Admin.
    redirect('/maker-mode?portal=admin')
  }
  if(workspace==='promotion'||workspace==='administration'){
    if(current.isOwner||current.realIsAdmin)redirect('/portals/'+workspace)
    const {data:grants,error}=await supabase.rpc('upt_my_portal_assignments')
    if(!error&&current.approved&&!current.account_blocked&&grants?.some(grant=>
      grant.portal===workspace&&grant.approved===true&&grant.revoked_at===null))
      redirect('/portals/'+workspace)
  }
  if(current.isAdmin)redirect('/admin')
  // Preserve legacy Administration default for single-portal staff identities.
  const {data:assignments,error:assignmentError}=await supabase.rpc('upt_my_portal_assignments')
  if(!assignmentError && current.approved && !current.account_blocked &&
     assignments?.some(grant=>grant.portal==='administration' &&
       grant.role==='administrative_staff' && grant.approved===true && grant.revoked_at===null))
    redirect('/portals/administration')
  return <main className="mx-auto max-w-7xl space-y-7 p-4 pb-28 md:p-8">
    <div>
      <p className="text-xs font-bold tracking-[.2em] text-violet-400">UP TILL DAWN PERSONEELSBEHEER</p>
      <h1 className="mt-1 text-3xl font-black">Welkom, {current.full_name || 'Personeelslid'}</h1>
      <p className="text-muted-foreground">Je operationele personeelsoverzicht.</p>
    </div>
    <Suspense fallback={<section className="rounded-2xl border border-dashed p-6 text-sm text-muted-foreground">Operationeel overzicht laden…</section>}>
      <DashboardOverview current={current}/>
    </Suspense>
  </main>
}
