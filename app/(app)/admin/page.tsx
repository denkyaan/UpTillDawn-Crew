import {requestUiLocale} from '@/lib/server-locale'
import {operationalClock} from '@/lib/events/operational-clock'
import {browserTimeoutSignal} from '@/lib/browser-timeout-signal'
import {withRequestDeadline} from '@/lib/request-deadline'
import {adminDashboardHref,usesOfficeDashboard,type DashboardSearch} from '@/lib/admin-dashboard-workspace'
import {eventCommandPath} from '@/lib/events/event-command-navigation'
import { dashboardTimestamp } from '@/lib/admin-dashboard-timing'
import {confirmDashboardRows,confirmDashboardCount,dashboardFields,dashboardDates} from '@/lib/admin-dashboard-observations'
import {readCompleteRowPages} from '@/lib/complete-row-pages'
import { boundedQueryObservations } from '@/lib/admin-dashboard-query-observations'
import { redirect } from 'next/navigation'
import Link from 'next/link'
import { getCurrentUser } from '@/lib/actions/auth'
import { createClient } from '@/lib/supabase/crew-server'
import { nlStatus } from '@/lib/ui-nl'
import { AdminActivePersonnel, AdminRunningShifts } from '@/components/admin/live-operations-timers'
import { RealtimeRefresh } from '@/components/realtime-refresh'
import { ContextLink } from '@/components/admin/context-link'
import { AdminActionCenter, type ActionQueueItem } from '@/components/admin/action-center'
import { FirstUseReadiness } from '@/components/admin/first-use-readiness'

export const dynamic = 'force-dynamic'

// Dependent detail reads cannot hold the whole overview open after the
// primary batch has settled. Unconfirmed data stays explicitly unavailable.
function readOverviewDetail<T extends {data:unknown;error:unknown}>(load:(signal:AbortSignal)=>PromiseLike<T>){
 return withRequestDeadline(3500,load).catch(()=>({data:null,error:new Error('Overview detail unavailable')}))
}

function Stat({href,label,value,detail}:{href?:string;label:string;value:number|null;detail?:string}){
 const content=<><p className="text-sm text-muted-foreground">{label}</p><p className="mt-2 text-3xl font-black">{value===null?"—":value}</p>{value===null?<p className="mt-1 text-xs text-amber-500">Status tijdelijk niet beschikbaar</p>:detail&&<p className="mt-1 text-xs text-muted-foreground">{detail}</p>}</>
 const cls="block rounded-2xl border bg-card p-5"+(href?" transition hover:border-violet-500/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-500":"")
 return href?<Link href={href} className={cls} aria-label={label+": "+(value===null?"status niet beschikbaar":value)}>{content}</Link>:<div className={cls}>{content}</div>
}

export default async function Page({searchParams}:{searchParams?:Promise<DashboardSearch>}){
 const office=usesOfficeDashboard(searchParams?await searchParams:{})
 const href=(path:string)=>adminDashboardHref(office,path)
 const dashboardStartedAt=dashboardTimestamp()
 const current=await getCurrentUser();if(!current?.isAdmin) redirect(office?'/portals/administration':'/')
 const authDurationMs=dashboardTimestamp()-dashboardStartedAt
 const [s,locale]=await Promise.all([createClient(),requestUiLocale()]);const now=new Date();const nowMs=now.getTime();const soon=new Date(nowMs+60*60*1000)
 const queriesStartedAt=dashboardTimestamp()
 // Throttle the 13 independent reads to protect the Main Worker.
 // A shared deadline prevents a stalled backend from hanging Admin SSR.
 const adminOverviewSignal=browserTimeoutSignal(15_000)
 const observed=await boundedQueryObservations([
  s.from('events').select('id,name,start_at,end_at,status').neq('status','archived').gte('end_at',now.toISOString()).order('start_at').abortSignal(adminOverviewSignal),s.from('work_sessions').select('id,user_id,event_id,shift_id,started_at').is('ended_at',null).order('started_at').abortSignal(adminOverviewSignal),s.from('check_ins').select('id,user_id,event_id,workplace_id,requested_at').eq('status','pending').order('requested_at').abortSignal(adminOverviewSignal),s.from('check_outs').select('id,user_id,event_id,workplace_id,requested_at').eq('status','pending').order('requested_at').abortSignal(adminOverviewSignal),s.from('incidents').select('id,event_id,workplace_id,message,status,urgency,escalated_at,created_at').neq('status','resolved').order('created_at',{ascending:false}).abortSignal(adminOverviewSignal),s.from('task_assignments').select('id,tasks!inner(event_id)',{count:'exact',head:true}).not('tasks.event_id','is',null).neq('status','COMPLETED').abortSignal(adminOverviewSignal),s.from('shifts').select('id,user_id,event_id,workplace_id,role_name,scheduled_start,scheduled_end,status').neq('status','cancelled').lte('scheduled_start',soon.toISOString()).gte('scheduled_end',now.toISOString()).abortSignal(adminOverviewSignal),s.rpc('upt_admin_operational_profiles').abortSignal(adminOverviewSignal),s.from('workplaces').select('id,event_id,name').abortSignal(adminOverviewSignal),s.from('offline_operation_records').select('id',{count:'exact',head:true}).neq('status','synced').abortSignal(adminOverviewSignal),s.from('responsible_assignments').select('workplace_id,user_id').abortSignal(adminOverviewSignal),s.rpc('upt_admin_pending_profiles').abortSignal(adminOverviewSignal),s.rpc('upt_operational_alerts').abortSignal(adminOverviewSignal),
 ],4,adminOverviewSignal)
 const events=confirmDashboardRows(observed[0], row=>dashboardFields(row,'id','name')&&dashboardDates(row.start_at,row.end_at))
 const sessions=confirmDashboardRows(observed[1], row=>dashboardFields(row,'id','user_id','event_id')&&dashboardDates(row.started_at))
 const pendingIns=confirmDashboardRows(observed[2], row=>dashboardFields(row,'id','user_id','event_id')&&dashboardDates(row.requested_at))
 const pendingOuts=confirmDashboardRows(observed[3], row=>dashboardFields(row,'id','user_id','event_id')&&dashboardDates(row.requested_at))
 const incidents=confirmDashboardRows(observed[4], row=>dashboardFields(row,'id','status')&&dashboardDates(row.created_at))
 const assignments=confirmDashboardCount(observed[5])
 const shifts=confirmDashboardRows(observed[6], row=>dashboardFields(row,'id','user_id','event_id','workplace_id')&&dashboardDates(row.scheduled_start,row.scheduled_end))
 const profiles=confirmDashboardRows(observed[7], row=>dashboardFields(row,'id','role'))
 const workplaces=confirmDashboardRows(observed[8], row=>dashboardFields(row,'id','event_id','name'))
 const syncIssues=confirmDashboardCount(observed[9])
 const responsibleAssignments=confirmDashboardRows(observed[10], row=>dashboardFields(row,'workplace_id','user_id'))
 const pendingProfiles=confirmDashboardRows(observed[11], row=>dashboardFields(row,'id')&&dashboardDates(row.updated_at))
 const operationalAlerts=confirmDashboardRows(observed[12], row=>dashboardFields(row,'id','event_id','kind')&&dashboardDates(row.detected_at))
 const initialQueriesDurationMs=dashboardTimestamp()-queriesStartedAt
 // The dashboard only renders active or upcoming events; avoid loading historical event rows.
 // Only shifts already due can have a missing check-in. Upcoming shifts remain visible in planning.
 // Previously this loaded every historical approved check-in on every Admin visit.
 const dueShifts=shifts.data.filter(shift=>Date.parse(shift.scheduled_start)<=nowMs&&Date.parse(shift.scheduled_end)>=nowMs)
 const relevantEventIds=[...new Set(dueShifts.map(shift=>shift.event_id).filter(Boolean))]
 // All three follow-up lookups depend only on the initial query results; fan them out together.
 const eventRows=events.data,sessionRows=sessions.data
 const activeSessionIds=sessionRows.map(row=>row.id)
 const [approvedRead,historyRead,breakRead]=await Promise.all([
  relevantEventIds.length?readOverviewDetail(async signal=>({
   data:await readCompleteRowPages((from,to)=>s.from('check_ins')
    .select('id,user_id,event_id,workplace_id',{count:'exact'}).eq('status','approved').in('event_id',relevantEventIds)
    .order('id').range(from,to).retry(false).abortSignal(signal),row=>row?.id,'approved_checkins_unavailable',signal),
   error:null,
  })):Promise.resolve({data:[],error:null}),
  events.error||eventRows.length?Promise.resolve(null):readOverviewDetail(signal=>s.from('events').select('id').limit(1).abortSignal(signal)),
  activeSessionIds.length?readOverviewDetail(async signal=>({
   data:await readCompleteRowPages((from,to)=>s.from('break_sessions')
    .select('id,work_session_id,started_at,ended_at',{count:'exact'}).in('work_session_id',activeSessionIds)
    .order('started_at').order('id').range(from,to).retry(false).abortSignal(signal),row=>row?.id,'session_breaks_unavailable',signal),
   error:null,
  })):Promise.resolve({data:[],error:null}),
 ])
 const approvedChecks=confirmDashboardRows(approvedRead,row=>dashboardFields(row,'user_id','event_id')&&
  (row.workplace_id===null||dashboardFields(row,'workplace_id'))&&relevantEventIds.includes(row.event_id))
 const historicalEventCheck=historyRead&&confirmDashboardRows(historyRead,row=>dashboardFields(row,'id'))
 const sessionBreaks=confirmDashboardRows(breakRead,row=>dashboardFields(row,'id','work_session_id')&&
  activeSessionIds.includes(row.work_session_id)&&dashboardDates(row.started_at)&&
  (row.ended_at===null||dashboardDates(row.ended_at)))
 const dependentQueriesDurationMs=dashboardTimestamp()-queriesStartedAt-initialQueriesDurationMs
 const primaryOverviewSources=[events,sessions,pendingIns,pendingOuts,incidents,assignments,shifts,profiles,workplaces,syncIssues,approvedChecks,responsibleAssignments,pendingProfiles,operationalAlerts]
 const inRows=pendingIns.data,outRows=pendingOuts.data,incidentRows=incidents.data,openAssignmentCount=assignments.count,shiftRows=shifts.data,profileRows=profiles.data,workplaceRows=workplaces.data,pendingSyncCount=syncIssues.count,checkRows=approvedChecks.data,responsibleRows=responsibleAssignments.data,pendingProfileRows=pendingProfiles.data,alertRows=operationalAlerts.data
 // A past event must not trigger first-use just because it is no longer upcoming.
 const showFirstUse=!events.error&&!profiles.error&&!pendingProfiles.error&&!eventRows.length&&!historicalEventCheck?.error&&historicalEventCheck?.data.length===0
 const sourceNames=['events','sessions','pendingIns','pendingOuts','incidents','assignments','shifts','profiles','workplaces','syncIssues','approvedChecks','responsibleAssignments','pendingProfiles','operationalAlerts'] as const
 const failedSourceNames:string[]=sourceNames.filter((_,index)=>Boolean(primaryOverviewSources[index].error))
 if(sessionBreaks.error)failedSourceNames.push('sessionBreaks')
 if(historicalEventCheck?.error)failedSourceNames.push('historicalEventCheck')
 const failedOverviewSources=failedSourceNames.length
 console.info('[admin-dashboard] data timings', { authDurationMs, initialQueriesDurationMs, dependentQueriesDurationMs, totalDataDurationMs:dashboardTimestamp()-dashboardStartedAt, failedSources:failedOverviewSources, failedSourceNames })
 const sessionBreakRows=sessionBreaks.data;const breaksBySession=new Map<string,typeof sessionBreakRows>();for(const item of sessionBreakRows){const group=breaksBySession.get(item.work_session_id)||[];group.push(item);breaksBySession.set(item.work_session_id,group)};const activeBreakRows=sessionBreakRows.filter(row=>!row.ended_at);const activeEvents=eventRows.filter(e=>Date.parse(e.start_at)<=nowMs&&Date.parse(e.end_at)>=nowMs);const approvedCheckKeys=new Set(checkRows.map(check=>`${check.user_id}:${check.event_id}:${check.workplace_id}`));const missing=approvedChecks.error||profiles.error?[]:dueShifts.filter(shift=>!approvedCheckKeys.has(`${shift.user_id}:${shift.event_id}:${shift.workplace_id}`));const people=new Map(profileRows.map(p=>[p.id,p]));const eventMap=new Map(eventRows.map(e=>[e.id,e]));const workplaceMap=new Map(workplaceRows.map(w=>[w.id,w]));const shiftMap=new Map(shiftRows.map(x=>[x.id,x]));const activeSessionByShift=new Map(sessionRows.filter(ws=>ws.shift_id).map(ws=>[ws.shift_id!,ws]));const responsibleKeys=new Set(responsibleRows.map(row=>`${row.workplace_id}:${row.user_id}`))
 const activeEventIds=new Set(activeEvents.map(event=>event.id));const operationalAlertRows=alertRows.filter(alert=>activeEventIds.has(alert.event_id))
 const activePersonnel=sessionRows.flatMap(ws=>{const person=people.get(ws.user_id);const shift=ws.shift_id?shiftMap.get(ws.shift_id):undefined;if(!person||!shift)return [];const workplace=workplaceMap.get(shift.workplace_id);const isResponsible=responsibleKeys.has(`${shift.workplace_id}:${ws.user_id}`);const isOperationalPerson=isResponsible||person.role==='staff'||person.role==='responsible_lead';if(!isOperationalPerson)return [];return [{sessionId:ws.id,name:person.full_name||'Personeelslid',role:isResponsible?'Verantwoordelijke':'Personeel',title:shift.role_name||'Personeel',workplaceId:shift.workplace_id,workplaceName:workplace?.name||'Werkplek',startedAt:ws.started_at,breaks:(breaksBySession.get(ws.id)||[]).map(row=>({id:row.id,startedAt:row.started_at,endedAt:row.ended_at})),isResponsible}]})
 const activeShiftRows=shiftRows.filter(shift=>{const person=people.get(shift.user_id);const isResponsible=responsibleKeys.has(`${shift.workplace_id}:${shift.user_id}`);return Date.parse(shift.scheduled_start)<=nowMs&&Date.parse(shift.scheduled_end)>=nowMs&&Boolean(person)&&(isResponsible||person?.role==='staff'||person?.role==='responsible_lead')}).map(shift=>{const person=people.get(shift.user_id);const session=activeSessionByShift.get(shift.id);const sessionBreakList=session?(breaksBySession.get(session.id)||[]):[];return {shiftId:shift.id,name:person?.full_name||'Personeelslid',scheduledStart:shift.scheduled_start,actualStart:session?.started_at||null,status:(session?(sessionBreakList.some(row=>!row.ended_at)?'PAUZE':'WERKT'):'NIET GESTART') as 'WERKT'|'PAUZE'|'NIET GESTART',breaks:sessionBreakList.map(row=>({id:row.id,startedAt:row.started_at,endedAt:row.ended_at}))}}).sort((a,b)=>a.name.localeCompare(b.name,'nl'))
 const alertTitle=(kind:string)=>({
  'missing-checkout':'STOPUREN ONTBREKEN',
  'no-show':'NO-SHOW',
  'long-break':'LANGE PAUZE',
  'understaffed':'ONDERBEZETTING',
  'shift-overrun':'SHIFT UITLOOP',
  'responsible-missing':'VERANTWOORDELIJKE ONTBREEKT',
  'briefing-unread':'BRIEFING OPEN',
  'inventory-low':'LAGE VOORRAAD',
  'checklist-overdue':'CHECKLIST OPEN',
 } as Record<string,string>)[kind]||kind.replaceAll('-',' ').toUpperCase()
 const actionQueue:ActionQueueItem[]=[
  ...pendingProfileRows.map(row=>({
   key:'approval:'+row.id,
   title:'ACCOUNT GOEDKEUREN · '+(row.full_name||'Nieuwe gebruiker'),
   detail:'Nieuwe registratie wacht op toegang.',
   href:'/personnel',
   context:{userId:row.id,focus:'approval'},
   priority:'normal' as const,
   createdAt:row.updated_at,
  })),
  ...inRows.map(row=>({
   key:'checkin:'+row.id,
   title:'INKLOKKEN · '+(people.get(row.user_id)?.full_name||'Personeelslid'),
   detail:(eventMap.get(row.event_id)?.name||'Evenement')+' · '+(workplaceMap.get(row.workplace_id||'')?.name||'Werkplek'),
   href:'/operations',
   context:{eventId:row.event_id,workplaceId:row.workplace_id||null,userId:row.user_id,focus:'checkin'},
   priority:'high' as const,
   createdAt:row.requested_at,
  })),
  ...outRows.map(row=>({
   key:'checkout:'+row.id,
   title:'UITKLOKKEN · '+(people.get(row.user_id)?.full_name||'Personeelslid'),
   detail:(eventMap.get(row.event_id)?.name||'Evenement')+' · '+(workplaceMap.get(row.workplace_id||'')?.name||'Werkplek'),
   href:'/operations',
   context:{eventId:row.event_id,workplaceId:row.workplace_id||null,userId:row.user_id,focus:'checkout'},
   priority:'high' as const,
   createdAt:row.requested_at,
  })),
  ...missing.map(row=>({
   key:'missing-checkin:'+row.id,
   title:'INKLOKKEN ONTBREEKT · '+(people.get(row.user_id)?.full_name||'Personeelslid'),
   detail:(eventMap.get(row.event_id)?.name||'Evenement')+' · '+(workplaceMap.get(row.workplace_id)?.name||'Werkplek'),
   href:'/operations',
   context:{eventId:row.event_id,workplaceId:row.workplace_id,userId:row.user_id,focus:'missing-checkin'},
   priority:'high' as const,
   createdAt:row.scheduled_start,
  })),
  ...operationalAlertRows.map(alert=>({
   key:'alert:'+alert.id,
   title:alertTitle(alert.kind),
   detail:(eventMap.get(alert.event_id)?.name||'Evenement')+' · '+(workplaceMap.get(alert.workplace_id||'')?.name||'Werkplek'),
   href:alert.kind==='inventory-low'?'/inventory':alert.kind==='briefing-unread'||alert.kind==='checklist-overdue'?'/briefings':alert.kind==='responsible-missing'?'/workplaces':'/operations',
   context:{eventId:alert.event_id,workplaceId:alert.workplace_id||null,userId:alert.user_id||null,focus:alert.kind},
   priority:(alert.kind==='no-show'||alert.kind==='missing-checkout'?'critical':alert.kind==='shift-overrun'?'normal':'high') as 'critical'|'high'|'normal',
   createdAt:alert.detected_at,
  })),
  ...incidentRows.map(row=>({
   key:'incident:'+row.id,
   title:'HELP · '+(row.message||'Open melding'),
   detail:(eventMap.get(row.event_id||'')?.name||'Evenement')+' · '+(workplaceMap.get(row.workplace_id||'')?.name||'Werkplek'),
   href:'/incidents',
   context:{eventId:row.event_id||null,workplaceId:row.workplace_id||null,focus:'incident'},
   priority:(row.escalated_at||['urgent','critical'].includes(String(row.urgency||'').toLowerCase())?'critical':'high') as 'critical'|'high',
   createdAt:row.created_at,
  })),
  ...(openAssignmentCount?[{
   key:'tasks:open',
   title:'OPEN TAAKTOEWIJZINGEN',
   detail:openAssignmentCount+' open taaktoewijzing(en) wachten op opvolging.',
   href:'/tasks',
   context:{focus:'open-tasks'},
   priority:'normal' as const,
  }]:[]),
  ...(pendingSyncCount?[{
   key:'sync:problems',
   title:'SYNCHRONISATIE CONTROLEREN',
   detail:pendingSyncCount+' serveroperatie(s) zijn nog niet gesynchroniseerd.',
   href:'/sync',
   context:{focus:'sync'},
   priority:'high' as const,
  }]:[]),
 ]
 const activeStaffUnavailable=sessions.error||profiles.error||shifts.error||responsibleAssignments.error||sessionBreaks.error
 const runningShiftsUnavailable=shifts.error||profiles.error||sessions.error||sessionBreaks.error||responsibleAssignments.error
 const scopedActionQueue=office?actionQueue.flatMap(item=>{
  const destination=href(item.href)
  return destination?[{...item,href:destination}]:[]
 }):actionQueue
 return <main className="mx-auto max-w-7xl space-y-7 p-4 pb-28 md:p-8"><RealtimeRefresh/><div className="flex flex-wrap items-end justify-between gap-3"><div><p className="text-xs font-bold tracking-[.2em] text-violet-400">UP TILL DAWN BEHEER</p><h1 className="text-3xl font-black">Operationeel command center</h1><p className="text-muted-foreground">Realtime serverstatus voor personeel, goedkeuringen, help oproepen, taken en synchronisatie.</p></div></div>
 {showFirstUse&&<FirstUseReadiness office={office} pendingApprovals={pendingProfileRows.length} approvedCrew={profileRows.length}/>}
 {failedOverviewSources>0&&<p role="status" data-admin-overview-partial className="rounded-xl border border-amber-500/50 p-3 text-sm text-muted-foreground">Een deel van de realtime beheergegevens is tijdelijk niet beschikbaar. De beschikbare onderdelen blijven bruikbaar.{' '}
  <a href="" className="font-semibold underline" data-no-translate>{{nl:'Opnieuw proberen',fr:'Réessayer',en:'Try again',de:'Erneut versuchen'}[locale]}</a>
 </p>}
 <AdminActionCenter items={scopedActionQueue} complete={failedOverviewSources===0}/>
 <section className="space-y-3 rounded-2xl border p-4">
  <div className="flex items-center justify-between gap-3"><div><h2 className="text-xl font-bold">Event command centers</h2><p className="text-sm text-muted-foreground">Lopende en eerstvolgende evenementen met directe toegang tot readiness, briefing, inventory, guestlist en sales.</p></div></div>
  <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
   {events.error?<p role="status" className="text-sm text-amber-500">Evenementgegevens zijn tijdelijk niet beschikbaar.</p>:!eventRows.length?<p className="text-sm text-muted-foreground">Geen lopende of toekomstige evenementen.</p>:null}
   {eventRows.filter(event=>Date.parse(event.end_at)>=nowMs).slice(0,6).map(event=>{
    const live=Date.parse(event.start_at)<=nowMs&&Date.parse(event.end_at)>=nowMs
    return <ContextLink key={event.id} href={eventCommandPath(office?'administration':'crew',event.id)} context={{eventId:event.id}} className="rounded-xl border p-4 hover:border-violet-500/60">
     <div className="flex items-start justify-between gap-3"><div><p className="font-black">{event.name}</p><p className="text-xs text-muted-foreground">{operationalClock(event.start_at,locale)}</p></div><span className={`rounded-full border px-2 py-1 text-xs font-black ${live?'border-emerald-500/50 text-emerald-500':'text-muted-foreground'}`}>{live?'LOPEND':'VOLGEND'}</span></div>
     <p className="mt-3 text-sm font-semibold text-violet-400">Open command center →</p>
    </ContextLink>
   })}
  </div>
 </section>
 <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"><Stat href={href('/admin#actiecentrum')} label="Acties met prioriteit" value={failedOverviewSources>0?null:actionQueue.filter(item=>item.priority==='critical'||item.priority==='high').length} detail="Kritieke en hoge acties in het actiecentrum"/><Stat href={href('/events')} label="Actieve evenementen" value={events.error?null:activeEvents.length} detail={String(eventRows.length)+' niet gearchiveerd'}/><Stat href={href('/operations')} label="Aan het werk" value={sessions.error?null:sessionRows.length} detail={sessionBreaks.error?'Pauzestatus niet beschikbaar':String(activeBreakRows.length)+' op pauze'}/><Stat href={href('/operations')} label="Wachtende werkurengoedkeuringen" value={pendingIns.error||pendingOuts.error?null:inRows.length+outRows.length} detail={String(inRows.length)+' inklokverzoek · '+String(outRows.length)+' uitklokverzoek'}/><Stat href={href('/personnel')} label="Nieuwe accountgoedkeuringen" value={pendingProfiles.error?null:pendingProfileRows.length}/><Stat href={href('/incidents')} label="Open help oproepen" value={incidents.error?null:incidentRows.length}/><Stat href={href('/operations')} label="Ontbrekende inklokacties" value={shifts.error||approvedChecks.error||profiles.error?null:missing.length} detail="Dienst actief of binnen 60 min"/><Stat href={href('/tasks')} label="Open taaktoewijzingen" value={openAssignmentCount}/><Stat href={href('/crew')} label="Goedgekeurd personeel" value={profiles.error?null:profileRows.length}/></section>
 <section className="grid gap-5 lg:grid-cols-2"><div className="space-y-3 rounded-2xl border p-4"><div className="flex items-center justify-between"><h2 className="text-xl font-bold">Actief personeel</h2><span className="text-sm text-muted-foreground">{!activeStaffUnavailable&&<>{activePersonnel.length} actief</>}</span></div>{activeStaffUnavailable?<p role="status" className="text-sm text-amber-500">Status van actief personeel niet volledig beschikbaar.</p>:<AdminActivePersonnel people={activePersonnel}/>}</div></section>
 <section className="grid gap-5 lg:grid-cols-2"><div className="space-y-3 rounded-2xl border p-4"><div className="flex items-center justify-between"><h2 className="text-xl font-bold">Open help oproepen</h2></div>{incidents.error?<p role="status" className="text-sm text-amber-500">Open meldingen konden niet worden geladen.</p>:!incidentRows.length?<p className="text-muted-foreground">Geen open help oproepen.</p>:null}{incidentRows.slice(0,6).map(x=><article key={x.id} className="rounded-xl border p-3"><p className="font-semibold">{x.message}</p><p className="text-xs text-muted-foreground">{eventMap.get(x.event_id||'')?.name||'Evenement'} · {new Date(x.created_at).toLocaleString('nl-BE')} · {nlStatus(x.status)}</p></article>)}</div><div className="space-y-3 rounded-2xl border p-4"><div className="flex items-center justify-between gap-3"><h2 className="text-xl font-bold">Lopende diensten & pauzes</h2><span className="text-sm text-muted-foreground">{!runningShiftsUnavailable&&<>{activeShiftRows.length} lopend</>}</span></div>{runningShiftsUnavailable?<p role="status" className="text-sm text-amber-500">Diensten en pauzes konden niet volledig worden geladen.</p>:<AdminRunningShifts shifts={activeShiftRows}/>}</div></section></main>
}
