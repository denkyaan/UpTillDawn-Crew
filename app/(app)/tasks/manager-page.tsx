import {TaskCreateForm} from '@/components/crew/task-create-form'
import { ResponsibleNotificationFocus } from '@/components/responsible/responsible-notification-focus'
import { findResponsibleNotificationTarget, notificationTargetId, responsibleNotificationUnavailable } from '@/lib/responsible-notification-target'
import { requestUiLocale } from '@/lib/server-locale'
import { createTask, removeTaskAssignment } from '@/lib/actions/uptilldawn'
import { createClient } from '@/lib/supabase/crew-server'
import { readCompleteRowPages } from '@/lib/complete-row-pages'
import { boundedQueries } from '@/lib/administration/bounded-queries'
import { requestQueryOnce, withRequestDeadline } from '@/lib/request-deadline'
import { signedWorkMedia } from '@/lib/crew/signed-work-media'
import { TaskControls } from '@/components/crew/task-controls'
import { taskStatusLabel } from '@/lib/crew-task-copy'
import { ManagerOnly } from '@/components/auth/manager-only'
import { StaffAvailability, StaffUnavailableMessage } from '@/components/auth/staff-availability'
import {
  AssignmentScopeFields,
  type AssignmentMembership,
} from '@/components/crew/assignment-scope-fields'
import type { Tables } from '@/types/crew-database'
import { redirect } from 'next/navigation'
import { getCurrentUser } from '@/lib/actions/auth'
import { OperationalChecklistPanel } from '@/components/crew/operational-checklists'
import { InventoryPanel } from '@/components/crew/inventory-panel'


const taskFormCopy={
 nl:['Taaknaam','Gebruik een korte, herkenbare naam.','Omschrijving (optioneel)','Beschrijf wat er moet gebeuren en tegen wanneer.'],
 en:['Task name','Use a short, recognisable name.','Description (optional)','Describe what needs to happen and by when.'],
 fr:['Nom de la tâche','Choisissez un nom court et facile à reconnaître.','Description (facultative)','Indiquez ce qui doit être fait et pour quand.'],
 de:['Aufgabenname','Verwende einen kurzen, eindeutigen Namen.','Beschreibung (optional)','Beschreibe, was bis wann erledigt werden soll.'],
} as const

const taskShiftRetry={
 nl:['Je shift kon niet worden gecontroleerd. Probeer opnieuw.','Opnieuw proberen'],
 en:['Your shift could not be checked. Try again.','Try again'],
 fr:['Votre service n’a pas pu être vérifié. Réessayez.','Réessayer'],
 de:['Deine Schicht konnte nicht überprüft werden. Versuche es erneut.','Erneut versuchen'],
} as const

type CrewOption = { id: string; full_name: string | null }
type WorkplaceOption = { id: string; name: string; event_id: string; events: { name: string } | null }

export default async function Page({searchParams}:{searchParams?:Promise<{event?:string;workplace?:string;user?:string;task?:string}>}) {
  const params=searchParams?await searchParams:{}
  const current = await getCurrentUser()
  if (!current) return null
  const locale=await requestUiLocale()
  const [taskName,taskNameHelp,taskDescription,taskDescriptionHelp]=taskFormCopy[locale]
  // Staff task status, checklists and equipment now run through browser
  // RLS; never SSR the large manager form/checklist tree on Workers Free.
  const s = await createClient()
  const user = { id: current.id }
  const isAdmin = current.role === 'admin'
  const isResponsible = current.role === 'responsible_lead'
  const manager = isAdmin || isResponsible
  // Limit non-manager directory reads to the signed-in user's assignments.
  // RLS remains authoritative; manager-wide views are unchanged.
  const taskAssignmentQuery=s.from('task_assignments')
    .select('id,user_id,status,confirmed_at,tasks(id,title,description,event_id,workplace_id,updated_at)')
    .or('portal_scope.is.null,portal_scope.eq.event_operations')
    .order('created_at')
  const roleTaskAssignments=isAdmin||isResponsible?taskAssignmentQuery:taskAssignmentQuery.eq('user_id',user.id)

  const readActiveShifts=()=>withRequestDeadline(8_000,signal=>s.from('shifts')
    .select('event_id,workplace_id')
    .eq('user_id',user.id)
    .neq('status','cancelled')
    .lte('scheduled_start','now')
    .gte('scheduled_end','now')
    .retry(false).abortSignal(signal)).catch(()=>null)
  // Keep the request lazy so it still uses one of the three query slots.
  const activeShiftQuery:PromiseLike<Awaited<ReturnType<typeof readActiveShifts>>>={
    then(resolve,reject){return readActiveShifts().then(resolve,reject)}
  }

  // One RLS-authorized event listing supplies the names and all time-based
  // visibility checks. Do not ask Supabase for the same events three times
  // on every navigation. Staff does not need the manager-wide availability
  // queue; the task/shift entitlement still comes from the original RLS
  // queries and all writes remain server-authorized.
  const [
    { data: events },
    { data, error },
    { data: ownMemberships },
    { data: availabilityRows },
    shiftRead,
  ] = await boundedQueries([
    s.from('events').select('id,name,start_at,end_at').neq('status','archived').order('start_at'),
    roleTaskAssignments,
    s.from('event_members').select('event_id').eq('user_id',user.id),
    manager
      ? s.from('event_availability').select('event_id,user_id').eq('response','can')
      : Promise.resolve({data:[] as {event_id:string;user_id:string}[]}),
    activeShiftQuery,
  ],3)
  const ownActiveShifts=shiftRead?.data??null
  if(isResponsible&&(!shiftRead||shiftRead.error||!Array.isArray(ownActiveShifts))){
    const [message,retry]=taskShiftRetry[locale]
    return <main className="space-y-4 p-4 md:p-8">
      <h1 className="text-3xl font-black">Taken</h1>
      <section data-manager-task-shift-retry data-no-translate className="space-y-2 rounded-xl border p-4">
        <p role="alert">{message}</p>
        <a href="" className="inline-flex rounded-lg border px-3 py-2">{retry}</a>
      </section>
    </main>
  }
  const now=new Date().getTime()
  const activeEvents=(events||[]).filter(event=>
    Date.parse(event.start_at)<=now&&Date.parse(event.end_at)>=now)
  const openEvents=(events||[]).filter(event=>Date.parse(event.end_at)>=now)

  const hasActiveShift = Boolean(ownActiveShifts?.length)
  const activeShiftEventIds = new Set((ownActiveShifts || []).map(shift => shift.event_id))
  const runningEventId = (isAdmin&&params.event&&events?.some(event=>event.id===params.event)?params.event:null) || ownActiveShifts?.[0]?.event_id || activeEvents?.[0]?.id || ''

  const activeEventIds = new Set((activeEvents || []).map(event => event.id))
  const openEventIds = new Set((openEvents || []).map(event => event.id))
  const activeShiftWorkplaceIds = new Set((ownActiveShifts || []).map(shift => shift.workplace_id))
  const hasOpenAssignedEvent = (ownMemberships || []).some(member => openEventIds.has(member.event_id))
  if (!manager && !hasOpenAssignedEvent) redirect('/events')
  if (!isAdmin && !hasActiveShift) {
    return <main className="space-y-4 p-4 md:p-8">
      <h1 className="text-3xl font-black">Taken</h1>
      <p className="rounded-xl border p-4 text-muted-foreground">Taken zijn beschikbaar vanaf de start van je toegewezen shift.</p>
    </main>
  }

  const responsibleAssignmentsForRole = isResponsible
    ? (await s.from('responsible_assignments').select('event_id,workplace_id').eq('user_id', user.id)).data || []
    : []
  const activeResponsibleWorkplaceIds = new Set(
    responsibleAssignmentsForRole
      .filter(row => activeShiftWorkplaceIds.has(row.workplace_id))
      .map(row => row.workplace_id),
  )

  const canShowAssignment=(item:NonNullable<typeof data>[number])=>{
    const task=item.tasks
    if(!task?.event_id)return false
    if(isAdmin)return true
    if(item.user_id===user.id&&activeShiftEventIds.has(task.event_id))return true
    return Boolean(isResponsible&&task.workplace_id&&activeResponsibleWorkplaceIds.has(task.workplace_id))
  }
  let visibleAssignments=(data||[]).filter(canShowAssignment)
  const requestedTask=notificationTargetId(params.task)
  let exactAssignment=findResponsibleNotificationTarget(visibleAssignments,requestedTask,params,item=>item.tasks)
  let targetReadFailed=false
  if(!error&&requestedTask&&!exactAssignment){
    const event=notificationTargetId(params.event)
    const workplace=notificationTargetId(params.workplace)
    const activeResponsibility=isResponsible&&Boolean(workplace&&activeShiftWorkplaceIds.has(workplace)&&
      responsibleAssignmentsForRole.some(row=>row.event_id===event&&row.workplace_id===workplace))
    const permittedEvent=event&&(isAdmin?Boolean(events?.some(row=>row.id===event)):activeResponsibility||activeShiftEventIds.has(event))
    if(permittedEvent&&event&&(params.workplace===undefined||workplace)){
      // Only read an authorized event/workplace roster; never look up the
      // requested task ID separately or broaden the current user's scope.
      const assignments=await readCompleteRowPages((from,to)=>{
        const query=s.from('task_assignments')
          .select('id,user_id,status,confirmed_at,tasks!inner(id,title,description,event_id,workplace_id,updated_at)',{count:'exact'})
          .or('portal_scope.is.null,portal_scope.eq.event_operations').eq('tasks.event_id',event)
        if(workplace)query.eq('tasks.workplace_id',workplace)
        if(!isAdmin&&!activeResponsibility)query.eq('user_id',user.id)
        return query.order('id').range(from,to)
      },row=>row?.tasks?.event_id===event&&(!workplace||row.tasks.workplace_id===workplace)?row.id:null).catch(()=>null)
      if(!assignments)targetReadFailed=true
      else {
        const match=findResponsibleNotificationTarget(assignments.filter(canShowAssignment),requestedTask,params,item=>item.tasks)
        if(match){exactAssignment=match;if(!visibleAssignments.some(row=>row.id===match.id))visibleAssignments.push(match)}
      }
    }
  }
  const targetLoadCopy={
    nl:['De gekozen taak kon niet worden geladen.','Opnieuw proberen'],
    en:['The selected task could not be loaded.','Try again'],
    fr:['Impossible de charger la tâche sélectionnée.','Réessayer'],
    de:['Die ausgewählte Aufgabe konnte nicht geladen werden.','Erneut versuchen'],
  }[locale]
  const taskAnchor=!error&&exactAssignment&&requestedTask?'task-'+requestedTask:null
  const unavailableCopy=params.task!==undefined&&!taskAnchor&&!error&&!targetReadFailed
    ?responsibleNotificationUnavailable[locale]
    :null
  visibleAssignments=[...visibleAssignments].sort((a,b)=>{
    const score=(item:typeof visibleAssignments[number])=>Number(Boolean(params.user&&item.user_id===params.user))*4+Number(Boolean(params.workplace&&item.tasks?.workplace_id===params.workplace))*2+Number(Boolean(params.event&&item.tasks?.event_id===params.event))
    return Number(b===exactAssignment)-Number(a===exactAssignment)||score(b)-score(a)
  })
  const hasActiveAssignedEvent = (ownMemberships || []).some(member => activeEventIds.has(member.event_id))

  const taskIds=[...new Set(visibleAssignments.map(item=>item.tasks?.id).filter((id):id is string=>Boolean(id)))]
  const scope=new Set(taskIds)
  const attachmentRead=taskIds.length?await withRequestDeadline(3400,signal=>requestQueryOnce(
    s.from('work_attachments').select('id,task_id,storage_path,mime_type').in('task_id',taskIds).order('created_at'),signal,
  )).catch(()=>null):{data:[],error:null}
  type Attachment=Pick<Tables<'work_attachments'>,'id'|'task_id'|'storage_path'|'mime_type'>
  const listed=attachmentRead?.error===null&&Array.isArray(attachmentRead.data)?attachmentRead.data:null
  const attachmentRows:Attachment[]=(listed??[]).filter(row=>row&&typeof row.id==='string'&&
    typeof row.task_id==='string'&&scope.has(row.task_id)&&typeof row.storage_path==='string'&&Boolean(row.storage_path)&&
    (row.mime_type===null||typeof row.mime_type==='string'))
  // Private media is optional; task titles and actions remain usable when Storage stalls.
  const photoUrls=await signedWorkMedia(attachmentRows.map(row=>row.storage_path),
    (paths,ttl)=>s.storage.from('work-media').createSignedUrls(paths,ttl))
  const attachmentsUnavailable=!listed||listed.length!==attachmentRows.length||
    attachmentRows.some(row=>!photoUrls.has(row.storage_path))
  const mediaRetry=({
    nl:['Niet alle taakbijlagen konden worden geladen.','Opnieuw proberen'],
    fr:['Certaines pièces jointes de la tâche n’ont pas pu être chargées.','Réessayer'],
    en:['Some task attachments could not be loaded.','Try again'],
    de:['Einige Aufgabenanhänge konnten nicht geladen werden.','Erneut versuchen'],
  } as const)[locale]

  let selectableEvents: {id:string;name:string}[] = events || []
  let workplaces: WorkplaceOption[] = []
  let people: CrewOption[] = []
  let memberships: AssignmentMembership[] = []

  if (isAdmin) {
    const [{ data: w }, { data: p }, { data: eventMembers }, { data: shiftRows }] = await Promise.all([
      s.from('workplaces').select('id,name,event_id,events(name)').eq('is_active', true).order('sort_order'),
      s.rpc('upt_visible_operational_profiles',undefined,{get:true}).select('id,full_name').eq('approved', true).order('full_name'),
      s.from('event_members').select('event_id,user_id'),
      s.from('shifts').select('event_id,workplace_id,user_id').neq('status', 'cancelled'),
    ])
    workplaces = [...(w || [])].sort((a,b)=>Number(b.id===params.workplace)-Number(a.id===params.workplace))
    people = [...(p || [])].sort((a,b)=>Number(b.id===params.user)-Number(a.id===params.user))
    memberships = [
      ...(eventMembers || []).map(row => ({ event_id: row.event_id, workplace_id: null, user_id: row.user_id })),
      ...(shiftRows || []).map(row => ({ event_id: row.event_id, workplace_id: row.workplace_id, user_id: row.user_id })),
    ]
  } else if (isResponsible) {
    const activeAssignments = responsibleAssignmentsForRole.filter(row =>
      activeShiftWorkplaceIds.has(row.workplace_id),
    )
    const eventIds = [...new Set(activeAssignments.map(row => row.event_id))]
    const workplaceIds = [...new Set(activeAssignments.map(row => row.workplace_id))]

    if (eventIds.length && workplaceIds.length) {
      const [{ data: eventRows }, { data: workplaceRows }] = await Promise.all([
        s.from('events')
          .select('id,name')
          .in('id', eventIds)
          .neq('status', 'archived')
          .gte('end_at', 'now')
          .order('start_at'),
        s.from('workplaces')
          .select('id,name,event_id,events(name)')
          .in('id', workplaceIds)
          .eq('is_active', true)
          .order('sort_order'),
      ])

      selectableEvents = eventRows || []
      workplaces = workplaceRows || []

      const directories = await Promise.all(activeAssignments.map(async assignment => ({
        eventId: assignment.event_id,
        workplaceId: assignment.workplace_id,
        result: await s.rpc('upt_responsible_event_members', {
          p_event: assignment.event_id,
          p_workplace: assignment.workplace_id,
        }),
      })))
      const unique = new Map<string, CrewOption>()
      for (const directory of directories) {
        for (const member of directory.result.data || []) {
          unique.set(member.id, { id: member.id, full_name: member.full_name })
          memberships.push({
            event_id: directory.eventId,
            workplace_id: directory.workplaceId,
            user_id: member.id,
          })
        }
      }
      people = [...unique.values()].sort((a, b) => (a.full_name || '').localeCompare(b.full_name || '', 'nl'))
    } else {
      selectableEvents = []
    }
  }

  if (isResponsible && !isAdmin && !selectableEvents.length) redirect('/events')

  return <main className="space-y-4 p-4 md:p-8">
    <div>
      <h1 className="text-3xl font-black">Taken</h1>
      {isAdmin&&<p className="text-sm text-muted-foreground">Maak en wijs taken toe per evenement, werkplek of persoon. Context uit Overzicht of Werkplaatsen wordt automatisch vooraf ingevuld.</p>}
      {isAdmin&&<details className="mt-2 rounded-lg border p-3 text-sm"><summary className="cursor-pointer font-semibold">Evenementtaken bewerken en toewijzingen controleren</summary><p className="mt-2 text-xs text-muted-foreground">Uitgebreide bewerking en voortgang van evenementtaken, binnen de bestaande takenfunctie.</p><a href="/admin/management/event-tasks" className="mt-2 inline-block text-violet-400 underline">Evenementtaken beheren</a></details>}
      {isAdmin&&<details className="mt-2 rounded-lg border p-3 text-sm"><summary className="cursor-pointer font-semibold">Promotietaken en bewijzen</summary><p className="mt-2 text-xs text-muted-foreground">Promotietoewijzingen, bewijzen en blokkeringen beheer je via deze bestaande takenfunctie.</p><a href="/admin/management/promotion-tasks" className="mt-2 inline-block text-violet-400 underline">Promotietaken beheren</a></details>}
      {isResponsible && <p className="text-sm text-muted-foreground">Je kunt alleen taken aanmaken en toewijzen binnen je eigen toegewezen werkplek.</p>}
      <StaffUnavailableMessage available={isAdmin || hasActiveShift}>
        <p className="mt-3 rounded-xl border p-4 text-muted-foreground">Taken zijn beschikbaar vanaf de start van je toegewezen shift.</p>
      </StaffUnavailableMessage>
    </div>

    {manager && (isAdmin || selectableEvents.length > 0) && <ManagerOnly><TaskCreateForm createAction={createTask} locale={locale} className="grid gap-3 rounded-xl border p-4 md:grid-cols-2" submitLabel="TAAK AANMAKEN & TOEWIJZEN" submitClassName="rounded-xl bg-violet-600 p-3 font-bold md:col-span-2">
      <AssignmentScopeFields
        events={selectableEvents}
        workplaces={workplaces.map(workplace => ({ id: workplace.id, name: workplace.name, event_id: workplace.event_id }))}
        people={people}
        memberships={memberships}
        isAdmin={isAdmin}
        showEventSelect
        workplaceRequired={!isAdmin}
        multiplePeople
        availability={availabilityRows || []}
        defaultEventId={runningEventId}
        defaultWorkplaceId={params.workplace||''}
        defaultPersonId={params.user||''}
      />
      <div data-no-translate className="grid gap-1 text-sm">
        <label className="grid gap-1"><span>{taskName}</span>
          <input name="title" required maxLength={200} aria-describedby="new-task-name-help" className="border bg-background p-3"/>
        </label>
        <span id="new-task-name-help" className="text-xs text-muted-foreground">{taskNameHelp}</span>
      </div>
      <div data-no-translate className="grid gap-1 text-sm md:col-span-2">
        <label className="grid gap-1"><span>{taskDescription}</span>
          <textarea name="description" maxLength={4000} aria-describedby="new-task-description-help" className="border bg-background p-3"/>
        </label>
        <span id="new-task-description-help" className="text-xs text-muted-foreground">{taskDescriptionHelp}</span>
      </div>
      <label className="grid gap-1 text-sm md:col-span-2">
        Foto&apos;s of video&apos;s
        <input name="photos" type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime" multiple className="rounded-lg border bg-background p-2"/>
        <span className="text-xs text-muted-foreground">Maximaal 5 bestanden per taak. Foto maximaal 10 MB, video maximaal 50 MB.</span>
      </label>
      </TaskCreateForm></ManagerOnly>}

    {!manager&&<OperationalChecklistPanel
      userId={user.id}
      canManage={false}
      workplaceOptions={[]}
      locale={locale}
    />}

    {!manager&&<InventoryPanel
      userId={user.id}
      canManage={false}
      workplaceOptions={[]}
      crewOptions={[]}
      locale={locale}
    />}

    {taskAnchor&&<ResponsibleNotificationFocus anchor={taskAnchor}/>}
    {targetReadFailed&&<section data-task-target-retry data-no-translate className="space-y-2 rounded-xl border p-3">
      <p role="alert">{targetLoadCopy[0]}</p><a href="" className="inline-flex rounded-lg border px-3 py-2">{targetLoadCopy[1]}</a>
    </section>}
    {unavailableCopy&&<p role="status" className="rounded-xl border p-3 text-sm text-muted-foreground">{unavailableCopy}</p>}
    {attachmentsUnavailable&&<section data-no-translate className="space-y-2 rounded-xl border p-3 text-sm">
      <p role="alert">{mediaRetry[0]}</p><a href="" className="inline-flex rounded-lg border px-3 py-2">{mediaRetry[1]}</a>
    </section>}
    {error
      ? <p>Taken konden niet worden geladen.</p>
      : !visibleAssignments.length
        ? (manager || hasActiveAssignedEvent ? <p>Geen toegewezen taken.</p> : null)
        : visibleAssignments.map(t => {
      const task = t.tasks
      const canManage = Boolean(manager && task)
      const focused=t===exactAssignment&&taskAnchor!==null
      const article = <article id={focused?taskAnchor:undefined} tabIndex={focused?-1:undefined} className={'rounded-xl border p-4 '+(focused?'scroll-mt-24 border-violet-500/70 ring-1 ring-violet-500/20':'')}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-bold">{task?.title}</h2>
            <p className="whitespace-pre-wrap">{task?.description}</p>
            {!!task && attachmentRows.some(item => item.task_id === task.id) && <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
              {attachmentRows.filter(item => item.task_id === task.id).map(item => {
                const url = photoUrls.get(item.storage_path)
                if (!url) return null
                return item.mime_type?.startsWith('video/')
                  ? <video key={item.id} src={url} controls playsInline className="h-48 w-full rounded-xl border bg-black object-contain"/>
                  : <a key={item.id} href={url} target="_blank" rel="noreferrer" className="overflow-hidden rounded-xl border bg-black/10">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={url} alt="Media bij taak" className="h-36 w-full object-cover"/>
                    </a>
              })}
            </div>}
            <p className="mt-2 text-sm text-muted-foreground">Voor: {t.user_id === user.id ? 'Jij' : people.find(p => p.id === t.user_id)?.full_name || 'Personeelslid'} · {t.confirmed_at ? taskStatusLabel(locale,t.status) : 'Wacht op bevestiging'}</p>
          </div>
          {t.user_id === user.id && <TaskControls id={t.id} userId={user.id} confirmed={Boolean(t.confirmed_at)} locale={locale}/>}
        </div>
        {canManage && <ManagerOnly><form action={removeTaskAssignment} className="mt-3 border-t pt-3">
          <input type="hidden" name="assignment_id" value={t.id}/>
          <button className="rounded-lg border px-3 py-2 text-sm">Toewijzing verwijderen</button>
        </form></ManagerOnly>}
      </article>
      return t.user_id === user.id
        ? <StaffAvailability key={t.id} available={Boolean(task?.event_id && activeEventIds.has(task.event_id))}>{article}</StaffAvailability>
        : <ManagerOnly key={t.id}>{article}</ManagerOnly>
    })}
  </main>
}
