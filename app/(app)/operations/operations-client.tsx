'use client'
import Link from 'next/link'
import { useEffect,useMemo,useRef,useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/crew-client'
import { enqueue } from '@/lib/crew-queue'
import { saveOperationsSnapshot } from '@/lib/crew-offline-snapshot'
import { nlStatus } from '@/lib/ui-nl'
import type { Tables,Database } from '@/types/crew-database'
import {driverMayStart,driverRecoveryStatus,driverRidePhase,type DriverRide,type DriverRecovery} from '@/lib/operations/driver-trip-recovery'
import {addDriverFix,driverDistanceKm,measuredDriverKm,startDriverMileage,type DriverMileage} from '@/lib/operations/driver-mileage'
import { lateMinutes, noShowGraceMinutes } from '@/lib/no-show-policy'
import {findOperationalAlertApproval,operationalAlertFollowup,operationalAlertPhase} from '@/lib/operations-alert-followup'
import {operationsAlertHref,type OperationsWorkspaceKind} from '@/lib/operations/workspace-navigation'
import {activeUiLocale,LANGUAGE_APPLIED_EVENT,type SupportedUiLocale} from '@/lib/locale-preferences'
import {operationalWriteOutcome} from '@/lib/crew-operational-write-receipt'
import {withRequestDeadline} from '@/lib/request-deadline'
import {operationalClock} from '@/lib/events/operational-clock'
import {parseBrusselsRosterTime,RosterTimeError,type BrusselsClockOccurrence} from '@/lib/administration/roster-local-time'
import {earlyReviewStatus,earlyReviewWrite} from '@/lib/operations/early-review-receipt'
import {operationalAttendanceStatus} from '@/lib/operations/attendance-decision-receipt'
class DriverLocationUnavailable extends Error{}
const driverLocationMessage={
 nl:'Gps-locatie niet beschikbaar. Controleer je locatiemachtiging en probeer opnieuw.',
 en:'GPS location unavailable. Check your location permission and try again.',
 fr:'Position GPS indisponible. Vérifiez l’autorisation de localisation et réessayez.',
 de:'GPS-Standort nicht verfügbar. Prüfe die Standortberechtigung und versuche es erneut.',
}

const approvalReasonCopy={
 nl:['Reden voor afwijzing','Alleen verplicht als je de aanvraag afwijst.'],
 en:['Reason for rejection','Only required if you reject the request.'],
 fr:['Motif du refus','Obligatoire uniquement si vous refusez la demande.'],
 de:['Ablehnungsgrund','Nur erforderlich, wenn du den Antrag ablehnst.'],
} satisfies Record<SupportedUiLocale,readonly [string,string]>

const attendanceCopy={
 nl:{unknown:'Beslissing niet bevestigd. Controleer eerst de status.',check:'Status controleren',failed:'De server heeft deze beslissing geweigerd.',pending:'De aanvraag staat nog open. Je kunt opnieuw beslissen.',approved:'Goedgekeurd.',rejected:'Afgewezen.'},
 en:{unknown:'Decision not confirmed. Check its status first.',check:'Check status',failed:'The server rejected this decision.',pending:'The request is still pending. You can decide again.',approved:'Approved.',rejected:'Rejected.'},
 fr:{unknown:'Décision non confirmée. Vérifiez d’abord son statut.',check:'Vérifier le statut',failed:'Le serveur a refusé cette décision.',pending:'La demande est toujours en attente. Vous pouvez statuer à nouveau.',approved:'Approuvée.',rejected:'Refusée.'},
 de:{unknown:'Entscheidung nicht bestätigt. Prüfe zuerst den Status.',check:'Status prüfen',failed:'Der Server hat diese Entscheidung abgelehnt.',pending:'Der Antrag ist noch offen. Du kannst erneut entscheiden.',approved:'Genehmigt.',rejected:'Abgelehnt.'},
} as const
type AttendanceFeedback=Exclude<keyof typeof attendanceCopy.nl,'check'>
type AttendanceRequest=Pick<Tables<'check_ins'>,'id'|'user_id'|'event_id'|'shift_id'|'requested_at'>&{kind:'in'|'out';workplace_id:string|null}

function workplaceTransitionActive(shift:Pick<Tables<'shifts'>,'status'|'scheduled_start'|'scheduled_end'>,now:number){
 return shift.status!=='cancelled'&&Date.parse(shift.scheduled_start)<=now&&now<Date.parse(shift.scheduled_end)
}
type Summary=Database['public']['Functions']['upt_work_session_time_summary']['Returns'][number]
type CrewMember={id:string;full_name:string|null;phone_number:string|null;profile_photo_url:string|null}
type OperationalAlert=Database['public']['Functions']['upt_operational_alerts']['Returns'][number]
type ManagerLiveSession=Database['public']['Functions']['upt_manager_live_sessions']['Returns'][number]
type DriverTask={task_id:string;direction:string;passenger_name:string;passenger_phone:string;address:string;scheduled_at:string;estimated_drive_minutes:number|null;expected_km:number|null;status:string;eta_at:string|null;guestlist_entry_id:string|null}
type DriverSummary={event_seconds:number;driving_seconds:number;total_km:number}
type DriverDashboard=Database['public']['Functions']['upt_driver_dashboard']['Returns'][number]
type Props={workspace?:OperationsWorkspaceKind;userId:string;shifts:Tables<'shifts'>[];events:Tables<'events'>[];workplaces:Tables<'workplaces'>[];activeSession:Tables<'work_sessions'>|null;activeWorkplaceId?:string|null;activeBreak:Tables<'break_sessions'>|null;checkins:Tables<'check_ins'>[];checkouts:Tables<'check_outs'>[];manager:boolean;pendingApprovalsUnavailable?:boolean;pendingApprovalsHaveMore?:{in:boolean;out:boolean};isAdmin:boolean;personalWork:boolean;summary:Summary|null;summaryAsOf:number;liveSessions:ManagerLiveSession[]|null;liveBreaks:Tables<'break_sessions'>[]|null;crewDirectory:CrewMember[];crewDirectoryUnavailable?:boolean;timeReviews:Tables<'time_review_requests'>[]|null;operationalAlerts:OperationalAlert[];focusUserId?:string|null;focusWorkplaceId?:string|null;focusKind?:string|null;isDriverSession?:boolean;activeDriverSession?:DriverRide|null;endedDriverRides?:DriverRide[];driverLoadFailed?:boolean;driverSummary?:DriverSummary|null;driverTasks?:DriverTask[];driverDashboard?:DriverDashboard[];driverEventPoint?:{latitude:number;longitude:number}|null}
export default function OperationsClient(p:Props){
 const router=useRouter();const [busy,setBusy]=useState(false),[msg,setMsg]=useState(''),[rejectionReasons,setRejectionReasons]=useState<Record<string,string>>({}),[alertNow,setAlertNow]=useState(0)
 const s=useMemo(()=>createClient(),[])
 const workQueueBusy=useRef(false)
 const driverWriteBusy=useRef(false)
 const attendanceBusy=useRef(false)
 const attendanceHold=useRef(new Set<string>())
 const [attendance,setAttendance]=useState<Record<string,AttendanceFeedback>>({})
 const markAttendance=(key:string,feedback:AttendanceFeedback)=>setAttendance(old=>({...old,[key]:feedback}))
 const [followupLocale,setFollowupLocale]=useState<SupportedUiLocale>('nl')
 useEffect(()=>{const apply=()=>setFollowupLocale(activeUiLocale());apply();window.addEventListener(LANGUAGE_APPLIED_EVENT,apply);return()=>window.removeEventListener(LANGUAGE_APPLIED_EVENT,apply)},[])
 useEffect(()=>{const first=window.setTimeout(()=>setAlertNow(Date.now()),0);return()=>window.clearTimeout(first)},[])
 useEffect(()=>{
  const refresh=()=>{if(navigator.onLine)router.refresh()}
  const onVisibility=()=>{if(document.visibilityState==='visible')refresh()}
  window.addEventListener('online',refresh)
  window.addEventListener('focus',refresh)
  document.addEventListener('visibilitychange',onVisibility)
  return()=>{window.removeEventListener('online',refresh);window.removeEventListener('focus',refresh);document.removeEventListener('visibilitychange',onVisibility)}
 },[router])
 useEffect(()=>{
  if(!p.manager)return
  const timer=window.setInterval(()=>{
   setAlertNow(Date.now())
   if(navigator.onLine)router.refresh()
  },60_000)
  return()=>window.clearInterval(timer)
 },[p.manager,router])
 useEffect(()=>{void saveOperationsSnapshot({
  version:1,
  userId:p.userId,
  savedAt:Date.now(),
  events:p.events.map(e=>({id:e.id,name:e.name})),
  workplaces:p.workplaces.map(w=>({id:w.id,event_id:w.event_id,name:w.name})),
  shifts:p.shifts.map(x=>({id:x.id,event_id:x.event_id,workplace_id:x.workplace_id,role_name:x.role_name,scheduled_start:x.scheduled_start,scheduled_end:x.scheduled_end})),
  activeSession:p.activeSession?{id:p.activeSession.id,event_id:p.activeSession.event_id,shift_id:p.activeSession.shift_id,started_at:p.activeSession.started_at}:null,
  activeBreak:p.activeBreak?{id:p.activeBreak.id,work_session_id:p.activeBreak.work_session_id,started_at:p.activeBreak.started_at}:null,
  checkins:p.checkins.filter(x=>x.user_id===p.userId).map(x=>({event_id:x.event_id,workplace_id:x.workplace_id,status:x.status})),
 }).catch(()=>{})},[p.userId,p.events,p.workplaces,p.shifts,p.activeSession,p.activeBreak,p.checkins])
 async function run(action:()=>Promise<void>){
  if(workQueueBusy.current||busy)return
  workQueueBusy.current=true;setBusy(true);setMsg('')
  try{await action();router.refresh()}
  catch{setMsg('Actie niet bevestigd. Controleer je verbinding en huidige status.')}
  finally{workQueueBusy.current=false;setBusy(false)}
 }
 async function runDriver(action:()=>Promise<void>){
  if(driverWriteBusy.current||busy)return
  driverWriteBusy.current=true;setBusy(true);setMsg('')
  let refresh=true
  try{await action()}
  catch(error){
   if(error instanceof DriverLocationUnavailable){
    // No ride write was attempted. Keep the current trip selection on screen.
    refresh=false
    setMsg(driverLocationMessage[activeUiLocale()])
   }else setMsg('Actie niet bevestigd. Controleer je verbinding en huidige status.')
  }finally{driverWriteBusy.current=false;setBusy(false);if(refresh)router.refresh()}
 }
 async function work(type:string,payload:Record<string,string>){await enqueue(p.userId,type,payload);setMsg('Actie bewaard. Alleen de bevestigde serverstatus geldt.')}
 async function decide({kind,id}:AttendanceRequest,approve:boolean){
  const key=kind+':'+id,notes=(rejectionReasons[id]||'').trim()
  if(busy||attendanceBusy.current||attendanceHold.current.has(key)||(!approve&&!notes))return
  attendanceBusy.current=true;setBusy(true);setMsg('')
  try{
   const response=await withRequestDeadline(10_000,signal=>(kind==='in'
    ?s.rpc('upt_decide_check_in',{p_check_in:id,p_approve:approve,p_notes:notes||undefined})
    :s.rpc('upt_decide_check_out',{p_check_out:id,p_approve:approve,p_notes:notes||undefined})).retry(false).abortSignal(signal)).catch(()=>null)
   const outcome=operationalWriteOutcome(response,id)
   if(outcome==='rejected'){markAttendance(key,'failed');return}
   attendanceHold.current.add(key)
   if(outcome==='unconfirmed'){markAttendance(key,'unknown');return}
   const status=approve?'approved':'rejected'
   markAttendance(key,status);setMsg(attendanceCopy[followupLocale][status])
   if(!approve)setRejectionReasons(current=>({...current,[id]:''}))
   router.refresh()
  }finally{attendanceBusy.current=false;setBusy(false)}
 }
 async function recheckAttendance(request:AttendanceRequest){
  const {kind,id,user_id,event_id,workplace_id}=request
  const key=kind+':'+id
  if(busy||attendanceBusy.current||!attendanceHold.current.has(key)||attendance[key]!=='unknown')return
  attendanceBusy.current=true;setBusy(true)
  try{
   const query=s.from(kind==='in'?'check_ins':'check_outs').select('id,user_id,event_id,workplace_id,shift_id,requested_at,status')
    .eq('id',id).eq('user_id',user_id).eq('event_id',event_id)
   const result=await withRequestDeadline(8_000,signal=>(workplace_id?query.eq('workplace_id',workplace_id):query.is('workplace_id',null))
    .retry(false).abortSignal(signal).maybeSingle())
   const status=operationalAttendanceStatus(result,request)
   if(status==='pending'){attendanceHold.current.delete(key);markAttendance(key,'pending')}
   if(status==='approved'||status==='rejected'){
    markAttendance(key,status);setMsg(attendanceCopy[followupLocale][status]);router.refresh()
   }
  }catch{/* Keep the draft and the status check available after a failed read. */}
  finally{attendanceBusy.current=false;setBusy(false)}
 }
 function checkinForShift(shift:Props['shifts'][number]){
  const samePlace=(row:Props['checkins'][number])=>row.user_id===p.userId&&
   row.event_id===shift.event_id&&row.workplace_id===shift.workplace_id
  // A legacy request has no shift identity; it cannot override an exact match.
  return p.checkins.find(row=>samePlace(row)&&row.shift_id===shift.id)??
   p.checkins.find(row=>samePlace(row)&&row.shift_id===null)
 }
 const activeWork=p.activeSession
 const pendingStop=activeWork?(()=>{
  const sameWork=(row:Props['checkouts'][number])=>row.user_id===p.userId&&row.status==='pending'&&row.event_id===activeWork.event_id
  // Prefer confirmed session identity; only genuinely unlinked legacy rows can use the shift/event fallback.
  return p.checkouts.find(row=>sameWork(row)&&row.work_session_id===activeWork.id)??
   p.checkouts.find(row=>sameWork(row)&&row.work_session_id===null&&
    (row.shift_id===null||row.shift_id===activeWork.shift_id))
 })():null
 const [transitionNow,setTransitionNow]=useState(p.summaryAsOf)
 useEffect(()=>{
  if(!activeWork||!p.activeWorkplaceId)return
  let timer:number|undefined
  const update=()=>{
   const now=Date.now()
   setTransitionNow(now)
   const next=p.shifts.reduce((edge,shift)=>{
    if(shift.event_id!==activeWork.event_id||shift.workplace_id===p.activeWorkplaceId||shift.status==='cancelled')return edge
    for(const boundary of [Date.parse(shift.scheduled_start),Date.parse(shift.scheduled_end)])
     if(boundary>now&&boundary<edge)edge=boundary
    return edge
   },Infinity)
   if(Number.isFinite(next))timer=window.setTimeout(update,Math.min(next-now,2_147_483_647))
  }
  update()
  return()=>{if(timer!==undefined)window.clearTimeout(timer)}
 },[activeWork,p.activeWorkplaceId,p.shifts])
 const transitionTargets=new Map<string,string>()
 if(activeWork&&p.activeWorkplaceId){
  for(const shift of p.shifts){
   if(shift.event_id===activeWork.event_id&&shift.workplace_id!==p.activeWorkplaceId&&workplaceTransitionActive(shift,transitionNow)&&!transitionTargets.has(shift.workplace_id))
    transitionTargets.set(shift.workplace_id,shift.id)
  }
 }
 const matchesIdentityFocus=(row:{user_id:string|null;workplace_id:string|null})=>Boolean(
  (p.focusUserId&&row.user_id===p.focusUserId)||(p.focusWorkplaceId&&row.workplace_id===p.focusWorkplaceId))
 const matchesAlertFocus=(alert:OperationalAlert)=>matchesIdentityFocus(alert)||Boolean(p.focusKind&&alert.kind===p.focusKind)
 const approvals=(p.manager?[
  ...p.checkins.filter(row=>row.status==='pending'&&row.user_id!==p.userId&&(p.isAdmin||row.reviewer_kind!=='admin')).map(row=>({...row,kind:'in' as const})),
  ...p.checkouts.filter(row=>row.status==='pending'&&row.user_id!==p.userId&&(p.isAdmin||row.reviewer_kind!=='admin')).map(row=>({...row,kind:'out' as const}))
 ]:[]).sort((a,b)=>Number(matchesIdentityFocus(b))-Number(matchesIdentityFocus(a)))
 const sortedAlerts=[...p.operationalAlerts].sort((a,b)=>Number(matchesAlertFocus(b))-Number(matchesAlertFocus(a)))
 useEffect(()=>{
  if(!p.focusUserId&&!p.focusWorkplaceId&&!p.focusKind)return
  const timer=window.setTimeout(()=>{
   const match=document.querySelector('[data-focus-match="true"]')
   const fallback=document.getElementById('operations-approvals')||document.getElementById('operations-alerts')
   ;(match||fallback)?.scrollIntoView({behavior:'smooth',block:'center'})
  },150)
  return()=>window.clearTimeout(timer)
 },[p.focusKind,p.focusUserId,p.focusWorkplaceId,approvals.length,sortedAlerts.length])
 return <main className="mx-auto max-w-4xl space-y-6 p-4 pb-28 md:p-8"><div><h1 className="text-3xl font-black">{p.personalWork?'Mijn werkuren':'Werkuren'}</h1>{p.isAdmin&&<p className="text-sm text-muted-foreground">Beheer live werkuren, pauzes, check-in/out, afwijkingen en goedkeuringen. Tijdcorrecties en Excel-export horen bij dezelfde tijdregistratieworkflow.</p>}{!p.isAdmin&&p.manager&&<p className="text-sm text-muted-foreground">Volg je werkplekteam, keur start- en stopuren goed en handel operationele waarschuwingen af.</p>}</div>{msg&&<p role="status" className="rounded-xl border p-4">{msg}</p>}
 {p.personalWork&&p.activeSession&&<section className="space-y-4 rounded-2xl border border-violet-500 bg-card p-5"><h2 className="text-xl font-bold">WERK ACTIEF</h2><p>Gestart: <time dateTime={p.activeSession.started_at}>{operationalClock(p.activeSession.started_at,followupLocale)}</time></p>
 {p.summary&&<LiveWorkSummary summary={p.summary} activeBreak={p.activeBreak} summaryAsOf={p.summaryAsOf} locale={followupLocale}/>}
 {p.isDriverSession&&<DriverControls key={p.activeSession.id} s={s} busy={busy} run={runDriver} activeSessionId={p.activeSession.id} eventId={p.activeSession.event_id} userId={p.userId} activeDriving={p.activeDriverSession||null} endedRides={p.endedDriverRides||[]} unavailable={p.driverLoadFailed===true} summary={p.driverSummary||null} tasks={p.driverTasks||[]} eventPoint={p.driverEventPoint||null}/>}
 <button data-action={p.activeBreak?'break-stop':'break-start'} disabled={busy||Boolean(p.activeDriverSession)||p.driverLoadFailed===true} className="w-full rounded-xl border p-4 font-bold" onClick={()=>run(()=>p.activeBreak?work('stop_break',{break_id:p.activeBreak.id}):work('start_break',{session_id:p.activeSession!.id}))}>{p.activeBreak?'PAUZE STOPPEN':'PAUZE STARTEN'}</button>
 {p.driverLoadFailed?null:p.activeDriverSession?<DriverDrivingLockNotice/>:pendingStop
  ?<div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4"><p className="font-semibold">Stopuren aangevraagd</p><p className="mt-1 text-sm">Je teller blijft doorlopen. Bij goedkeuring wordt de stoptijd teruggezet naar <time dateTime={pendingStop.requested_at}>{operationalClock(pendingStop.requested_at,followupLocale)}</time>.</p></div>
  :<Link className="block w-full rounded-xl bg-red-700 p-4 text-center font-bold text-white" href="/qr">STOPUREN AANVRAGEN</Link>}
 </section>}
 {p.personalWork&&<section className="space-y-3"><h2 className="text-xl font-bold">Mijn diensten</h2>{!p.shifts.length&&<p>Er zijn geen diensten toegewezen binnen het huidige startvenster.</p>}{p.shifts.map(shift=>{const checkin=checkinForShift(shift);return <article key={shift.id} className="space-y-3 rounded-2xl border p-4"><h3 className="font-bold">{p.events.find(e=>e.id===shift.event_id)?.name} · {p.workplaces.find(w=>w.id===shift.workplace_id)?.name}</h3><p>{operationalClock(shift.scheduled_start,followupLocale)} → {operationalClock(shift.scheduled_end,followupLocale)}</p><p>Shift: {shift.confirmed_at?'bevestigd':'wacht op bevestiging'}</p><p>Starturen: {checkin?nlStatus(checkin.status):'nog niet aangevraagd'}</p>
 {checkin?.status==='rejected'&&<p className="rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-sm">Afgewezen{checkin.notes?`: ${checkin.notes}`:''}. Dien bij je effectieve start opnieuw een aanvraag in.</p>}
 {checkin?.status==='pending'&&<p className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm">Wacht op goedkeuring door {checkin.reviewer_kind==='admin'?'admin':'de verantwoordelijke'}.</p>}
 {!p.activeSession&&(!checkin||checkin.status==='rejected')&&<Link className="block w-full rounded-xl bg-violet-600 p-4 text-center font-bold text-white" href="/qr">STARTUREN AANVRAGEN</Link>}
 {checkin?.status==='approved'&&!p.activeSession&&<p className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-sm">Goedgekeurd. De werkregistratie wordt automatisch gestart.</p>}
 {transitionTargets.get(shift.workplace_id)===shift.id&&<button disabled={busy} className="w-full rounded-xl border p-4" onClick={()=>{const now=Date.now();if(!workplaceTransitionActive(shift,now)){setTransitionNow(now);return}void run(()=>work('transition',{session_id:p.activeSession!.id,workplace_id:shift.workplace_id}))}}>NIEUWE WERKPLEK — OVERGANG BEVESTIGEN</button>}
 </article>})}</section>}
 {p.manager&&sortedAlerts.length>0&&<section id="operations-alerts" data-operations-alerts className="space-y-3 rounded-2xl border border-amber-500/40 bg-amber-500/5 p-4" role="alert">
  <div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="text-xl font-bold">Operationele waarschuwingen</h2><p className="text-sm text-muted-foreground">Live bezetting · start/stop-controle · pauzecontrole · no-show vanaf {noShowGraceMinutes()} min</p></div><span className="rounded-full border px-3 py-1 text-xs font-bold">{sortedAlerts.length} OPEN</span></div>
  {sortedAlerts.map(alert=><OperationalAlertCard key={alert.id} workspace={p.workspace??'crew'} alert={alert} workplaces={p.workplaces} crewDirectory={p.crewDirectory} alertNow={alertNow} locale={followupLocale} approvalsUnavailable={p.pendingApprovalsUnavailable===true} approvalsHaveMore={p.pendingApprovalsHaveMore} approvalId={p.pendingApprovalsUnavailable?null:findOperationalAlertApproval(alert,approvals)?.id??null} focused={matchesAlertFocus(alert)}/>)}
 </section>}
 {p.manager&&Boolean(p.driverDashboard?.length)&&<DriverBackstageDashboard rows={p.driverDashboard||[]}/>} 
 {p.manager&&p.liveSessions!==null&&<section data-operations-live-crew className="space-y-3 rounded-2xl border p-4"><div className="flex items-center justify-between gap-3"><h2 className="text-xl font-bold">Actuele personeelstatus</h2><span data-live-count className="text-sm text-muted-foreground">{p.liveSessions.length} actief</span></div>{!p.liveSessions.length&&<p data-live-empty className="text-muted-foreground">Momenteel is er geen zichtbaar personeel aan het werk.</p>}{p.liveSessions.map(ws=>{const crew=p.crewDirectory.find(m=>m.id===ws.user_id);const onBreak=p.liveBreaks?.some(b=>b.work_session_id===ws.session_id&&!b.ended_at);return <article key={ws.session_id} className="rounded-xl border p-4"><div className="flex items-start justify-between gap-3"><div><p className="font-bold">{crew?.full_name||'Personeelslid'}</p><p className="text-sm text-muted-foreground">{ws.workplace_name||'Werkplek'} · gestart <time dateTime={ws.started_at}>{operationalClock(ws.started_at,followupLocale)}</time></p>{crew?.phone_number&&<a className="text-sm underline" href={`tel:${crew.phone_number}`}>{crew.phone_number}</a>}</div>{onBreak!==undefined&&<span data-live-activity={onBreak?'break':'work'} className={`rounded-full px-3 py-1 text-xs font-bold ${onBreak?'bg-amber-500/20 text-amber-300':'bg-emerald-500/20 text-emerald-300'}`}>{onBreak?'PAUZE':'AAN HET WERK'}</span>}</div></article>})}</section>}
 {p.manager&&!p.pendingApprovalsUnavailable&&<section id="operations-approvals" className="space-y-3"><h2 className="text-xl font-bold">Goedkeuringen</h2>{!approvals.length&&<p className="rounded-xl border p-4 text-muted-foreground">Geen openstaande aanvragen.</p>}{approvals.map(request=>{const crew=p.crewDirectory.find(member=>member.id===request.user_id);const held=p.crewDirectoryUnavailable&&!crew?.full_name;const key=request.kind+':'+request.id;const feedback=attendance[key];const blocked=feedback==='unknown'||feedback==='approved'||feedback==='rejected';const copy=attendanceCopy[followupLocale];const focused=matchesIdentityFocus(request);return <article id={'operations-approval-'+request.id} data-focus-match={focused?'true':'false'} key={request.id} className={'space-y-3 rounded-xl border p-4 '+(focused?'border-violet-500/70 ring-1 ring-violet-500/20':'')}><div><p className="font-bold">{request.kind==='in'?'Starturen':'Stopuren'} · {crew?.full_name||'Personeelslid'}</p><p className="text-sm text-muted-foreground">{p.workplaces.find(w=>w.id===request.workplace_id)?.name||'Werkplek'} · aangevraagd <time dateTime={request.requested_at}>{operationalClock(request.requested_at,followupLocale)}</time></p>{request.remote&&<span className="mt-2 inline-block rounded-full border px-2 py-1 text-xs font-bold">REMOTE</span>}{request.kind==='in'&&request.early_reason&&<p className="mt-2 rounded-lg border border-amber-500/40 p-3 text-sm">Reden vroegstart: {request.early_reason}</p>}</div><div data-no-translate className="grid gap-1 text-sm"><label className="grid gap-1"><span>{approvalReasonCopy[followupLocale][0]}</span><input aria-describedby={'operations-rejection-help-'+request.id} value={rejectionReasons[request.id]||''} onChange={event=>setRejectionReasons(current=>({...current,[request.id]:event.target.value}))} maxLength={500} className="w-full rounded-lg border bg-background p-3"/></label><span id={'operations-rejection-help-'+request.id} className="text-xs text-muted-foreground">{approvalReasonCopy[followupLocale][1]}</span></div><div className="flex flex-wrap gap-3"><button data-action={`${request.kind}-approve`} disabled={busy||held||blocked} className="rounded-lg bg-violet-600 p-3 font-bold text-white" onClick={()=>void decide(request,true)}>GOEDKEUREN</button><button data-action={`${request.kind}-reject`} disabled={busy||held||blocked||!(rejectionReasons[request.id]||'').trim()} className="rounded-lg border p-3 font-bold disabled:opacity-50" onClick={()=>void decide(request,false)}>AFWIJZEN</button></div>{feedback&&<div data-no-translate className="space-y-2"><p role="status" data-attendance-feedback={feedback}>{copy[feedback]}</p>{feedback==='unknown'&&<button type="button" disabled={busy} data-action="attendance-recheck" className="rounded-lg border p-3" onClick={()=>void recheckAttendance(request)}>{copy.check}</button>}</div>}</article>})}</section>}
 {p.isAdmin&&p.timeReviews!==null&&<section data-early-start-reviews className="space-y-3"><h2 className="text-xl font-bold">Tijdcorrectie — vroegstartcontrole</h2>{!p.timeReviews.length&&<p className="rounded-xl border p-4 text-muted-foreground">Geen vroegstarts te controleren.</p>}{p.timeReviews.map(review=>{const name=p.crewDirectory.find(member=>member.id===review.user_id)?.full_name;return <EarlyReviewControls key={review.id} review={review} locale={followupLocale} name={name||'Personeelslid'} held={p.crewDirectoryUnavailable&&!name}/>})}</section>}
 </main>
}

const overtimeClockCopy={
 nl:{end:'Geplande eindtijd',past:'min voorbij',noRequest:'zonder stopaanvraag'},
 en:{end:'Scheduled end',past:'min past',noRequest:'without a stop request'},
 fr:{end:'Fin prévue',past:'min de dépassement',noRequest:'sans demande de fin'},
 de:{end:'Geplantes Ende',past:'Min. überschritten',noRequest:'ohne Endzeitanfrage'},
} as const

const operationalUnknownCopy={
 nl:{staffing:'Bezettingscijfers niet bevestigd.',break:'Pauzeduur of grens niet bevestigd.',overtime:'Tijd na het geplande einde niet bevestigd.'},
 en:{staffing:'Staffing figures not confirmed.',break:'Break duration or limit not confirmed.',overtime:'Time past scheduled end not confirmed.'},
 fr:{staffing:'Effectifs non confirmés.',break:'Durée ou limite de pause non confirmée.',overtime:'Durée après la fin prévue non confirmée.'},
 de:{staffing:'Personalzahlen nicht bestätigt.',break:'Pausendauer oder Grenzwert nicht bestätigt.',overtime:'Zeit nach dem geplanten Ende nicht bestätigt.'},
} as const

function reportedAlertCount(value:number|null):value is number{
 return typeof value==='number'&&Number.isSafeInteger(value)&&value>=0
}

function OperationalAlertCard({workspace,alert,workplaces,crewDirectory,alertNow,locale,approvalId,approvalsUnavailable,approvalsHaveMore,focused=false}:{workspace:OperationsWorkspaceKind;alert:OperationalAlert;workplaces:Tables<'workplaces'>[];crewDirectory:CrewMember[];alertNow:number;locale:SupportedUiLocale;approvalId:string|null;approvalsUnavailable:boolean;approvalsHaveMore?:{in:boolean;out:boolean};focused?:boolean}){
 const workplace=workplaces.find(item=>item.id===alert.workplace_id)
 const unknown=operationalUnknownCopy[locale]
 if(alert.kind==='understaffed')return <article data-focus-match={focused?'true':'false'} className={'rounded-xl border border-amber-500/50 bg-amber-500/5 p-4 '+(focused?'ring-1 ring-violet-500/40':'')}><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="font-bold">{workplace?.name||'Werkplek'}</p><p className="text-sm text-muted-foreground">{reportedAlertCount(alert.active_staff)&&reportedAlertCount(alert.minimum_staff)&&alert.active_staff<alert.minimum_staff
    ?<>Actieve bezetting: {alert.active_staff}/{alert.minimum_staff} · minimum niet gehaald</>
    :<span data-no-translate>{unknown.staffing}</span>}</p></div><span className="rounded-full bg-amber-500/20 px-3 py-1 text-xs font-black text-amber-600">ONDERBEZET</span></div></article>

 const intelligence={
  'responsible-missing':{label:'VERANTWOORDELIJKE ONTBREEKT',detail:'Deze actieve werkplek heeft nog geen verantwoordelijke.'},
  'briefing-unread':{label:'BRIEFING OPEN',detail:'Een verplichte briefing is nog niet bevestigd vóór de aankomende shift.'},
  'inventory-low':{label:'LAGE VOORRAAD',detail:'Materiaal op deze werkplek heeft het ingestelde minimum bereikt.'},
  'checklist-overdue':{label:'CHECKLIST OPEN',detail:'Een operationele checklist is na het geplande moment nog niet afgerond.'},
 }[alert.kind]
 if(intelligence){
  const href=operationsAlertHref(workspace,alert)
  return <article data-focus-match={focused?'true':'false'} className={'rounded-xl border border-amber-500/50 bg-amber-500/5 p-4 '+(focused?'ring-1 ring-violet-500/40':'')}>
   <div className="flex flex-wrap items-start justify-between gap-3">
    <div><p className="font-bold">{workplace?.name||'Werkplek'}</p><p className="text-sm text-muted-foreground">{intelligence.detail}</p>{href&&<Link href={href} className="mt-2 inline-block text-sm font-semibold text-violet-400 underline">Open juiste onderdeel</Link>}</div>
    <span className="rounded-full bg-amber-500/20 px-3 py-1 text-xs font-black text-amber-600">{intelligence.label}</span>
   </div>
  </article>
 }

 const crew=crewDirectory.find(member=>member.id===alert.user_id)
 const phase=operationalAlertPhase(alert.kind)
 const observation=approvalsUnavailable?'unavailable':phase&&approvalsHaveMore?.[phase]?'limited':'complete'
 const followup=phase?operationalAlertFollowup(locale,phase,Boolean(approvalId),observation):null
 const next=followup&&<p className="mt-2 text-sm text-muted-foreground">{followup.detail}{approvalId&&<> <a href={'#operations-approval-'+approvalId} className="font-semibold text-violet-400 underline">{followup.open}</a></>}</p>

 if(alert.kind==='shift-overrun'||alert.kind==='missing-checkout'||alert.kind==='long-break'){
  const clockCopy=overtimeClockCopy[locale]
  const severe=alert.kind==='missing-checkout'
  const label=alert.kind==='shift-overrun'?'UITLOOP':alert.kind==='missing-checkout'?'STOPUREN ONTBREKEN':'LANGE PAUZE'
  const detail=alert.kind==='long-break'
   ? reportedAlertCount(alert.observed_minutes)&&reportedAlertCount(alert.threshold_minutes)
    ? `Pauze gebruikt: ${alert.observed_minutes} min · waarschuwingsgrens ${alert.threshold_minutes} min`
    : <span data-no-translate>{unknown.break}</span>
   : <span data-no-translate>{clockCopy.end} <time dateTime={alert.planned_end}>{operationalClock(alert.planned_end,locale)}</time> · {reportedAlertCount(alert.observed_minutes)?<>{alert.observed_minutes} {clockCopy.past}</>:unknown.overtime}{approvalId||observation!=='complete'?'':' '+clockCopy.noRequest}</span>
  return <article data-focus-match={focused?'true':'false'} className={`rounded-xl border p-4 ${severe?'border-red-500/50 bg-red-500/5':'border-amber-500/50 bg-amber-500/5'} ${focused?'ring-1 ring-violet-500/40':''}`}><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="font-bold">{crew?.full_name||'Personeelslid'} · {workplace?.name||'Werkplek'}</p><p className="text-sm text-muted-foreground">{detail}</p>{next}{crew?.phone_number&&<a className="text-sm underline" href={`tel:${crew.phone_number}`}>{crew.phone_number}</a>}</div><span className={`rounded-full px-3 py-1 text-xs font-black ${severe?'bg-red-500/20 text-red-600':'bg-amber-500/20 text-amber-600'}`}>{label}</span></div></article>
 }

 const minutes=lateMinutes({shiftStartsAt:new Date(alert.planned_start).getTime(),checkedInAt:null,excused:false},alertNow)
 return <article data-focus-match={focused?'true':'false'} className={`rounded-xl border p-4 ${alert.kind==='no-show'?'border-red-500/50 bg-red-500/5':'border-amber-500/40'} ${focused?'ring-1 ring-violet-500/40':''}`}><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="font-bold">{crew?.full_name||'Personeelslid'} · {workplace?.name||'Werkplek'}</p><p className="text-sm text-muted-foreground">Gepland <time dateTime={alert.planned_start}>{operationalClock(alert.planned_start,locale)}</time> · {minutes} min zonder goedgekeurde start</p>{next}{crew?.phone_number&&<a className="text-sm underline" href={`tel:${crew.phone_number}`}>{crew.phone_number}</a>}</div><span className={`rounded-full px-3 py-1 text-xs font-black ${alert.kind==='no-show'?'bg-red-500/20 text-red-600':'bg-amber-500/20 text-amber-600'}`}>{alert.kind==='no-show'?'NO-SHOW':'TE LAAT'}</span></div></article>
}

const earlyReviewFeedback={
 nl:{check:'Status controleren',pending:'Nog open. Je kunt opnieuw beslissen.',processed:'Deze vroegstart staat als verwerkt geregistreerd.',unavailable:'Status niet beschikbaar. Probeer de status opnieuw te controleren.',saved:'Vroegstart verwerkt.',approve:'GOEDKEUREN',adjust:'TIJD AANPASSEN',invalidRange:'Kies een geldige tijd die niet na het einde van het werk ligt.',uncertain:'Niet bevestigd. Controleer eerst of de vroegstart nog openstaat.',start:'Aangepaste starttijd',requested:'Aangevraagd',planned:'Gepland',hint:'Vul de Belgische tijd in, ook als je toestel een andere tijdzone gebruikt.',invalid:'Kies een geldige starttijd.',missing:'Dit uur bestaat niet door de omschakeling naar zomertijd. Kies een ander uur.',ambiguous:'Dit uur komt twee keer voor. Kies welk van de twee je bedoelt.',occurrence:'Kies het juiste uur',earlier:'Eerste keer (zomertijd, UTC+2)',later:'Tweede keer (wintertijd, UTC+1)',pick:'Maak een keuze'},
 en:{check:'Check status',pending:'Still pending. You can decide again.',processed:'This early start is recorded as reviewed.',unavailable:'Status unavailable. Try checking again.',saved:'Early start reviewed.',approve:'APPROVE',adjust:'ADJUST TIME',invalidRange:'Choose a valid time no later than the end of work.',uncertain:'Not confirmed. First check whether the early start is still pending.',start:'Adjusted start time',requested:'Requested',planned:'Scheduled',hint:'Enter Belgian time, even if your device uses another time zone.',invalid:'Choose a valid start time.',missing:'This time does not exist when the clocks move forward. Choose another time.',ambiguous:'This time occurs twice. Choose which occurrence you mean.',occurrence:'Choose the correct occurrence',earlier:'First occurrence (summer time, UTC+2)',later:'Second occurrence (winter time, UTC+1)',pick:'Select an occurrence'},
 fr:{check:'Vérifier le statut',pending:'Toujours en attente. Vous pouvez décider à nouveau.',processed:'Ce début anticipé est enregistré comme traité.',unavailable:'Statut indisponible. Réessayez de le vérifier.',saved:'Début anticipé traité.',approve:'APPROUVER',adjust:'AJUSTER L’HEURE',invalidRange:'Choisissez une heure valide, au plus tard à la fin du travail.',uncertain:'Non confirmé. Vérifiez d’abord si le début anticipé est encore en attente.',start:'Heure de début ajustée',requested:'Demandé',planned:'Planifié',hint:'Saisissez l’heure belge, même si votre appareil utilise un autre fuseau horaire.',invalid:'Choisissez une heure de début valide.',missing:'Cette heure n’existe pas lors du passage à l’heure d’été. Choisissez une autre heure.',ambiguous:'Cette heure existe deux fois. Indiquez laquelle vous souhaitez.',occurrence:'Choisir la bonne occurrence',earlier:'Première occurrence (heure d’été, UTC+2)',later:'Deuxième occurrence (heure d’hiver, UTC+1)',pick:'Choisir une occurrence'},
 de:{check:'Status prüfen',pending:'Noch offen. Du kannst erneut entscheiden.',processed:'Dieser Frühstart ist als bearbeitet erfasst.',unavailable:'Status nicht verfügbar. Prüfe ihn erneut.',saved:'Frühstart bearbeitet.',approve:'GENEHMIGEN',adjust:'ZEIT ANPASSEN',invalidRange:'Wähle eine gültige Uhrzeit, die nicht nach dem Arbeitsende liegt.',uncertain:'Nicht bestätigt. Prüfe zuerst, ob der Frühstart noch offen ist.',start:'Angepasste Startzeit',requested:'Beantragt',planned:'Geplant',hint:'Gib die belgische Uhrzeit ein, auch wenn dein Gerät eine andere Zeitzone verwendet.',invalid:'Wähle eine gültige Startzeit.',missing:'Diese Uhrzeit gibt es bei der Umstellung auf Sommerzeit nicht. Wähle eine andere Uhrzeit.',ambiguous:'Diese Uhrzeit kommt zweimal vor. Wähle, welche du meinst.',occurrence:'Richtige Uhrzeit wählen',earlier:'Erstes Mal (Sommerzeit, UTC+2)',later:'Zweites Mal (Winterzeit, UTC+1)',pick:'Eine Uhrzeit wählen'},
} as const
function EarlyReviewControls({review,name,locale,held}:{review:Tables<'time_review_requests'>;name:string;locale:SupportedUiLocale;held?:boolean}){
 const router=useRouter()
 const s=useMemo(()=>createClient(),[])
 const [busy,setBusy]=useState(false),[message,setMessage]=useState(''),[adjusted,setAdjusted]=useState('')
 const [occurrence,setOccurrence]=useState<BrusselsClockOccurrence|''>('')
 const [needsOccurrence,setNeedsOccurrence]=useState(false)
 const [outcome,setOutcome]=useState<'ready'|'unknown'|'closed'>('ready')
 const submitting=useRef(false),t=earlyReviewFeedback[locale],hintId='early-review-time-'+review.id
 async function checkStatus(){
  if(submitting.current||outcome!=='unknown')return
  submitting.current=true
  setBusy(true)
  try{
   const result=await withRequestDeadline(8000,signal=>s.from('time_review_requests')
    .select('id,user_id,shift_id,work_session_id,requested_start,scheduled_start,status,adjusted_start')
    .eq('id',review.id).abortSignal(signal).maybeSingle())
   const status=earlyReviewStatus(result,review)
   if(status==='pending'){
    setOutcome('ready');setMessage(t.pending)
   }else if(status==='closed'){
    setOutcome('closed');setMessage(t.processed)
   }else setMessage(t.unavailable)
  }catch{setMessage(t.unavailable)}
  finally{submitting.current=false;setBusy(false)}
 }
 async function submit(value?:string){
  if(held||submitting.current||outcome!=='ready')return
  let parsed:Date|undefined
  if(value){
   try{parsed=parseBrusselsRosterTime(value,occurrence||undefined)}
   catch(error){
    const reason=error instanceof RosterTimeError?error.reason:'invalid'
    setNeedsOccurrence(reason==='ambiguous')
    setMessage(t[reason])
    return
   }
  }
  submitting.current=true
  setBusy(true);setMessage('')
  try{
   const result=await withRequestDeadline(20000,signal=>s.rpc('upt_admin_review_early_start',
    {p_review:review.id,p_start:parsed?.toISOString()}).abortSignal(signal))
   const receipt=earlyReviewWrite(result,review.id)
   if(receipt==='invalidRange'){
    setMessage(t.invalidRange)
   }else if(receipt==='confirmed'){
    setOutcome('closed');setMessage(t.saved)
    router.refresh()
   }else{
    setOutcome('unknown');setMessage(t.uncertain)
   }
  }catch{
   setOutcome('unknown');setMessage(t.uncertain)
  }finally{submitting.current=false;setBusy(false)}
 }
 return <article className="space-y-3 rounded-xl border border-amber-500/40 p-4">
  <div>
   <p className="font-bold">{name}</p>
   <p className="text-sm text-muted-foreground">{t.requested}: <time dateTime={review.requested_start}>{operationalClock(review.requested_start,locale)}</time> · {t.planned}: <time dateTime={review.scheduled_start}>{operationalClock(review.scheduled_start,locale)}</time></p>
   <p className="mt-2 text-sm">Reden: {review.reason}</p>
  </div>
  <div className="grid gap-2 md:grid-cols-[1fr_auto_auto]">
   <div className="space-y-1">
    <input type="datetime-local" aria-label={t.start} aria-describedby={hintId} disabled={held||busy||outcome!=='ready'} value={adjusted} onChange={event=>{
     setAdjusted(event.target.value);setOccurrence('');setNeedsOccurrence(false);setMessage('')
    }} className="rounded-lg border bg-background p-3"/>
    <p id={hintId} className="text-xs text-muted-foreground">{t.hint}</p>
    {needsOccurrence&&<label className="grid gap-1 text-sm">{t.occurrence}
     <select disabled={held||busy||outcome!=='ready'} value={occurrence} onChange={event=>{
      const choice=event.target.value
      setOccurrence(choice==='earlier'||choice==='later'?choice:'')
     }} className="rounded-lg border bg-background p-3">
      <option value="">{t.pick}</option>
      <option value="earlier">{t.earlier}</option>
      <option value="later">{t.later}</option>
     </select>
    </label>}
   </div>
   <button disabled={held||busy||outcome!=='ready'} className="rounded-lg border p-3 font-bold" onClick={()=>submit()}>{t.approve}</button>
   <button disabled={held||busy||outcome!=='ready'||!adjusted||(needsOccurrence&&!occurrence)} className="rounded-lg bg-violet-600 p-3 font-bold text-white disabled:opacity-50" onClick={()=>submit(adjusted)}>{t.adjust}</button>
  </div>
  {outcome==='unknown'&&<button disabled={busy} className="rounded-lg border p-3 font-bold" onClick={checkStatus}>{t.check}</button>}
  {message&&<p role="status" className="text-sm">{message}</p>}
 </article>
}

function formatDigital(totalSeconds:number){
 const seconds=Math.max(0,Math.floor(totalSeconds))
 const hours=Math.floor(seconds/3600)
 const minutes=Math.floor((seconds%3600)/60)
 const secs=seconds%60
 return [hours,minutes,secs].map(value=>String(value).padStart(2,'0')).join(':')
}

const breakAllowanceWarning={
 nl:'Pauzetegoed bijna of volledig opgebruikt.',
 en:'Your break allowance is nearly or entirely used.',
 fr:'Votre temps de pause est presque ou entièrement épuisé.',
 de:'Dein Pausenguthaben ist fast oder ganz aufgebraucht.',
} as const

function LiveWorkSummary({summary,activeBreak,summaryAsOf,locale}:{summary:Summary;activeBreak:Tables<'break_sessions'>|null;summaryAsOf:number;locale:SupportedUiLocale}){
 const [now,setNow]=useState(summaryAsOf)
 useEffect(()=>{
  const first=window.setTimeout(()=>setNow(Date.now()),0)
  const timer=window.setInterval(()=>setNow(Date.now()),1000)
  return()=>{window.clearTimeout(first);window.clearInterval(timer)}
 },[])
 const elapsed=Math.max(0,Math.floor((now-summaryAsOf)/1000))
 const gross=summary.gross_seconds+elapsed
 const pause=summary.break_seconds+(activeBreak?elapsed:0)
 const work=Math.max(0,gross-pause)
 const remaining=Math.max(0,summary.break_balance_seconds-(activeBreak?elapsed:0))
 return <div className="grid gap-3 sm:grid-cols-3">
  <div className="rounded-xl border p-3"><p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">Werk</p><p className="font-mono text-xl font-black tabular-nums">{formatDigital(work)}</p></div>
  <div className="rounded-xl border p-3"><p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">Pauze</p><p className="font-mono text-xl font-black tabular-nums">{formatDigital(pause)}</p></div>
  <div className="rounded-xl border p-3"><p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">Pauze over</p><p className="font-mono text-xl font-black tabular-nums">{formatDigital(remaining)}</p></div>
  {activeBreak&&remaining<=300&&<p role="alert" data-no-translate className="text-amber-300 sm:col-span-3">{breakAllowanceWarning[locale]}</p>}
 </div>
}


function DriverDrivingLockNotice(){
 const [l,setL]=useState<SupportedUiLocale>("nl")
 useEffect(()=>{const fn=()=>setL(activeUiLocale());fn();addEventListener(LANGUAGE_APPLIED_EVENT,fn);return()=>removeEventListener(LANGUAGE_APPLIED_EVENT,fn)},[])
 const copy={nl:"STOP DRIVING is verplicht vóór pauze of stopuren.",en:"STOP DRIVING is required before a break or clocking out.",fr:"STOP DRIVING est obligatoire avant une pause ou la fin du travail.",de:"STOP DRIVING ist vor einer Pause oder dem Arbeitsende erforderlich."}
 return <p className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 font-semibold">{copy[l]}</p>
}

function DriverBackstageDashboard({rows}:{rows:DriverDashboard[]}){
 const [l,setL]=useState<SupportedUiLocale>("nl")
 useEffect(()=>{const fn=()=>setL(activeUiLocale());fn();addEventListener(LANGUAGE_APPLIED_EVENT,fn);return()=>removeEventListener(LANGUAGE_APPLIED_EVENT,fn)},[])
 const tx=(nl:string,en:string,fr:string,de:string)=>({nl,en,fr,de}[l])
 return <section data-operations-driver-dashboard className="space-y-3 rounded-2xl border border-violet-500/40 p-4"><div><h2 className="text-xl font-bold">{tx("Driver-overzicht","Driver overview","Aperçu chauffeurs","Fahrerübersicht")}</h2><p className="text-sm text-muted-foreground">{tx("Backstage volgt hier de actieve transporten en ETA.","Backstage tracks active transport and ETA here.","Backstage suit ici les transports actifs et les ETA.","Backstage verfolgt hier aktive Fahrten und ETA.")}</p></div>{rows.map((row,i)=><article key={row.user_id+":"+i} className="rounded-xl border p-3"><div className="flex items-start justify-between gap-3"><div><p className="font-bold">{row.driver_name||tx("Driver","Driver","Chauffeur","Fahrer")}</p><p className="text-sm">{row.passenger_name||"—"}{row.address?" · "+row.address:""}</p>{row.eta_at&&<p className="text-sm font-semibold">ETA <time dateTime={row.eta_at}>{operationalClock(row.eta_at,l)}</time></p>}</div><span className="rounded-full border px-2 py-1 text-xs font-bold">{row.driving?tx("ONDERWEG","DRIVING","EN ROUTE","UNTERWEGS"):tx("OP EVENT","AT EVENT","SUR ÉVÉNEMENT","AM EVENT")}</span></div></article>)}</section>
}

function DriverControls({s,busy,run,activeSessionId,eventId,userId,activeDriving,endedRides,unavailable,summary,tasks,eventPoint}:{
 s:ReturnType<typeof createClient>;busy:boolean;run:(fn:()=>Promise<void>)=>Promise<void>;activeSessionId:string;eventId:string;userId:string;
 activeDriving:DriverRide|null;endedRides:DriverRide[];unavailable:boolean;summary:DriverSummary|null;tasks:DriverTask[];eventPoint:{latitude:number;longitude:number}|null
}){
 const [l,setL]=useState<SupportedUiLocale>("nl")
 const [taskId,setTaskId]=useState(tasks.find(t=>driverMayStart(t.status))?.task_id||"")
 const [measured,setMeasured]=useState<{rideId:string; km:number|undefined}|null>(null)
 const [nearEvent,setNearEvent]=useState<{rideId:string; value:boolean}|null>(null)
 const tracking=useRef<DriverMileage|null>(null)
 const rideId=activeDriving?.id
 const latitude=eventPoint?.latitude,longitude=eventPoint?.longitude
 const selected=tasks.find(task=>task.task_id===(activeDriving?.task_id??taskId))
 const startable=tasks.filter(task=>driverMayStart(task.status))
 const startFix=useRef<{id:string;point:{latitude:number;longitude:number;accuracy:number;timestamp:number}}|null>(null)
 const [startFeedback,setStartFeedback]=useState<{task:string;id:string|null;phase:'unknown'|'available'|'active'|'complete'}|null>(null)
 const attemptedTask=tasks.find(task=>task.task_id===startFeedback?.task)
 const startPending=Boolean(startFeedback&&startFeedback.phase!=='available'&&
  (startFeedback.phase!=='complete'||(!endedRides.some(ride=>ride.id===startFeedback.id)&&attemptedTask?.status!=='completed')))
 // When a refreshed task list omits the attempted trip, keep the exact
 // recovery control visible while the start is held.
 const showStartFeedback=!activeDriving&&startFeedback&&(startPending||selected?.task_id===startFeedback.task)
 const [stopFeedback,setStopFeedback]=useState<{id:string;task:string;phase:'unknown'|'active'|'closed'|'complete'}|null>(null)
 // Keep the exact attempted pair even when a refresh temporarily drops
 // the active ride or its assignment before the stop can be verified.
 const showStopFeedback=stopFeedback&&(!activeDriving||stopFeedback.id===rideId)?stopFeedback:null
 const stopPhase=showStopFeedback?.phase
 const unresolvedStop=stopPhase==='unknown'||stopPhase==='closed'
 const stopHeld=unresolvedStop||stopPhase==='complete'
 const drivingConfirmedClosed=stopPhase==='closed'||stopPhase==='complete'
 const scopeFor=(task:string)=>({userId,eventId,workSessionId:activeSessionId,taskId:task})
 const activeRecovery=selected&&driverRecoveryStatus(scopeFor(selected.task_id),activeDriving,selected.status)==='driving'
 const closedRecoveries=new Map<string,DriverRide>()
 if(!activeDriving)for(const ride of endedRides){
  const task=tasks.find(task=>task.task_id===ride.task_id)
  if(task&&ride.id!==showStopFeedback?.id&&!closedRecoveries.has(task.task_id)&&driverRecoveryStatus(scopeFor(task.task_id),ride,task.status)==='completed')
   closedRecoveries.set(task.task_id,ride)
 }

 const tx=(nl:string,en:string,fr:string,de:string)=>({nl,en,fr,de}[l])
 const tripLabel=tx("Rit selecteren","Select trip","Sélectionner le trajet","Fahrt auswählen")
 const tripTime=(value:string)=>new Date(value).toLocaleTimeString(l,{timeZone:"Europe/Brussels",hour:"2-digit",minute:"2-digit",hourCycle:"h23"})
 useEffect(()=>{const fn=()=>setL(activeUiLocale());fn();addEventListener(LANGUAGE_APPLIED_EVENT,fn);return()=>removeEventListener(LANGUAGE_APPLIED_EVENT,fn)},[])
 const fix=(pos:GeolocationPosition)=>({latitude:pos.coords.latitude,longitude:pos.coords.longitude,accuracy:pos.coords.accuracy,timestamp:pos.timestamp})
 useEffect(()=>{
  if(!rideId||!navigator.geolocation)return
  const stopTracking=()=>{
   const current=tracking.current
   if(current?.rideId!==rideId)return
   tracking.current={...current,complete:false}
   setMeasured({rideId,km:undefined})
  }
  let enabled=true
  const id=navigator.geolocation.watchPosition(pos=>{
   if(!enabled)return
   const next=fix(pos),current=tracking.current
   if(current?.rideId===rideId){
    tracking.current=addDriverFix(current,next)
    setMeasured({rideId,km:measuredDriverKm(tracking.current,rideId)})
   }
   if(latitude!==undefined&&longitude!==undefined){
    setNearEvent({rideId,value:driverDistanceKm(next,{latitude,longitude})<=0.1})
   }
  },()=>{if(enabled)stopTracking()}, {enableHighAccuracy:true,maximumAge:5000,timeout:15000})
  return()=>{enabled=false;navigator.geolocation.clearWatch(id)}
 },[rideId,latitude,longitude])
 const locate=()=>new Promise<GeolocationPosition>((resolve,reject)=>{
  const timeout=12000
  const unavailable=()=>{clearTimeout(timer);reject(new DriverLocationUnavailable())}
  const timer=setTimeout(unavailable,timeout)
  try{
   navigator.geolocation.getCurrentPosition(
    position=>{clearTimeout(timer);resolve(position)},unavailable,
    {enableHighAccuracy:true,timeout,maximumAge:0},
   )
  }catch{unavailable()}
 })
 const rideColumns='id,task_id,user_id,work_session_id,event_id,ended_at,started_at' as const
 async function writeStatus(task:string,status:string,eta?:string){
  const {error}=await withRequestDeadline(10_000,signal=>s.rpc("upt_driver_set_trip_status",{
   p_task:task,p_status:status,p_eta:eta,
  }).retry(false).abortSignal(signal))
  if(error)throw error
 }
 async function setStatus(status:string,eta?:string){
  if(unavailable||!selected||activeDriving?.task_id!==selected.task_id)return
  await writeStatus(selected.task_id,status,eta)
 }
 const readStatus=(task:string,signal:AbortSignal)=>s.from('driver_task_details').select('task_id,status').eq('task_id',task)
  .retry(false).abortSignal(signal).maybeSingle()
 async function readTripState(rideId:string|null,task:string){
  if(unavailable)throw Error('Driver context unavailable')
  // A stale selected task or displayed ride never authorizes recovery.
  const query=s.from('driver_sessions').select(rideColumns).eq('user_id',userId).eq('work_session_id',activeSessionId).eq('event_id',eventId)
  const [identity,assignment,work,ride,details]=await withRequestDeadline(8_000,signal=>Promise.all([
   s.auth.getUser(),
   s.from('task_assignments').select('task_id,tasks!inner(event_id)').eq('task_id',task).eq('user_id',userId).eq('tasks.event_id',eventId).retry(false).abortSignal(signal).maybeSingle(),
   s.from('work_sessions').select('id').eq('id',activeSessionId).eq('user_id',userId).eq('event_id',eventId).is('ended_at',null).retry(false).abortSignal(signal).maybeSingle(),
   (rideId?query.eq('id',rideId).eq('task_id',task):query.is('ended_at',null)).retry(false).abortSignal(signal).maybeSingle(),
   readStatus(task,signal),
  ]))
  if(identity.error!==null||identity.data?.user?.id!==userId||assignment.error!==null||assignment.data?.task_id!==task||
   work.error!==null||work.data?.id!==activeSessionId||ride.error!==null||details.error!==null||details.data?.task_id!==task||
   typeof details.data.status!=='string')throw Error('Driver recovery context denied')
  if(ride.data===null)return {kind:'absent' as const,status:details.data.status}
  if(!ride.data||typeof ride.data.id!=='string'||!ride.data.id||(rideId&&ride.data.id!==rideId))throw Error('Driver ride not confirmed')
  const phase=driverRidePhase(scopeFor(task),ride.data)
  if(!phase)throw Error('Driver ride phase unavailable')
  return {kind:'ride' as const,ride:ride.data,status:details.data.status,phase}
 }
 async function readTrip(rideId:string,task:string){
  const trip=await readTripState(rideId,task)
  if(trip.kind!=='ride')throw Error('Driver ride missing')
  return trip
 }
 async function finishRecovery(task:string,transition:DriverRecovery,trip:Awaited<ReturnType<typeof readTrip>>){
  if(trip.phase!==(transition==='driving'?'active':'closed'))throw Error('Driver ride not in expected phase')
  if(trip.status===transition)return
  if(driverRecoveryStatus(scopeFor(task),trip.ride,trip.status)!==transition)throw Error('Driver recovery moved on')
  await writeStatus(task,transition)
  if(transition==='completed'){
   const {data,error}=await withRequestDeadline(8_000,signal=>readStatus(task,signal))
   if(error!==null||data?.task_id!==task||data.status!==transition)throw Error('Driver completion not confirmed')
  }
 }
 async function recoverTrip(rideId:string,task:string,transition:DriverRecovery){
  await finishRecovery(task,transition,await readTrip(rideId,task))
 }
 async function verifyStart(id:string|null,task:string,allowStatusWrite:boolean){
  let trip
  try{
   trip=await readTripState(id,task)
   if(trip.kind==='absent'&&id&&!allowStatusWrite){
    // No readable receipt for that ID is not proof this work session has no ride.
    trip=await readTripState(null,task)
    if(trip.kind==='ride'&&trip.ride.id!==id)return
   }
  }catch{return}
  if(trip.kind==='absent'){
   if(!allowStatusWrite&&driverMayStart(trip.status))setStartFeedback({task,id:null,phase:'available'})
   return
  }
  if(trip.phase!=='active')return
  const exactId=trip.ride.id,initial=startFix.current
  if(initial&&initial.id===exactId){
   tracking.current=startDriverMileage(exactId,initial.point)
   startFix.current=null
  }
  if(trip.status==='driving'||trip.status==='at_passenger'||trip.status==='returning'){
   setStartFeedback({task,id:exactId,phase:'complete'})
   return
  }
  setStartFeedback({task,id:exactId,phase:'active'})
  if(!allowStatusWrite)return
  try{
   await finishRecovery(task,'driving',trip)
   const {data,error}=await withRequestDeadline(8_000,signal=>readStatus(task,signal))
   if(error===null&&data?.task_id===task&&data.status==='driving')setStartFeedback({task,id:exactId,phase:'complete'})
  }catch{/* The confirmed active ride is never started again. */}
 }
 async function startDriving(){
  if(unavailable||activeDriving||!selected||!driverMayStart(selected.status)||startPending||unresolvedStop)return
  const task=selected.task_id
  const pos=await locate()
  startFix.current=null
  setStartFeedback({task,id:null,phase:'unknown'})
  const result=await withRequestDeadline(10_000,signal=>s.rpc("upt_start_driving",{
   p_work_session:activeSessionId,p_task:task,p_latitude:pos.coords.latitude,p_longitude:pos.coords.longitude,p_expected_km:selected.expected_km??undefined,
  }).retry(false).abortSignal(signal)).catch(()=>null)
  if(result?.error||typeof result?.data!=='string'||!result.data)return
  const id=result.data
  setStartFeedback({task,id,phase:'unknown'})
  startFix.current={id,point:fix(pos)}
  await verifyStart(id,task,true)
 }
 async function verifyStop(id:string,task:string,manual:boolean){
  let trip
  try{trip=await readTrip(id,task)}catch{return}
  if(trip.phase==='active'){
   if(manual&&trip.status==='returning'&&stopPhase!=='closed'&&activeDriving?.id===id&&selected?.task_id===task)setStopFeedback({id,task,phase:'active'})
   return
  }
  tracking.current=null
  if(startFeedback?.id===id)setStartFeedback(null)
  if(trip.status==='completed'){setStopFeedback({id,task,phase:'complete'});return}
  setStopFeedback({id,task,phase:'closed'})
  if(manual&&stopPhase!=='closed')return
  try{
   await finishRecovery(task,'completed',trip)
   setStopFeedback({id,task,phase:'complete'})
  }catch{/* The ride is closed; only the task status may be retried. */}
 }
 async function stopDriving(){
  if(unavailable||stopHeld||!activeDriving||!selected||selected.status!=='returning'||activeDriving.task_id!==selected.task_id)return
  const {id}=activeDriving
  const pos=await locate()
  const current=tracking.current
  const actual=current?.rideId===id?measuredDriverKm(addDriverFix(current,fix(pos)),id):undefined
  setStopFeedback({id,task:selected.task_id,phase:'unknown'})
  const result=await withRequestDeadline(10_000,signal=>s.rpc("upt_stop_driving",{
   p_driver_session:id,p_latitude:pos.coords.latitude,p_longitude:pos.coords.longitude,p_actual_km:actual,
  }).retry(false).abortSignal(signal)).catch(()=>null)
  // The endpoint returns void. Only the exact ride read can prove closure.
  if(result&&!result.error)await verifyStop(id,selected.task_id,false)
 }
 async function returning(){if(selected)await setStatus("returning")}
 return <div className="space-y-3 rounded-xl border border-violet-500/50 bg-violet-500/5 p-4">
  <div><p className="font-black">DRIVER</p>{!unavailable&&<p className="text-sm text-muted-foreground">{activeDriving&&!drivingConfirmedClosed?tx("Rijtijd actief · eventtijd staat automatisch stil.","Driving time active · event time is automatically paused.","Temps de conduite actif · le temps événement est automatiquement suspendu.","Fahrzeit aktiv · Eventzeit wird automatisch pausiert."):tx("Eventtijd actief.","Event time active.","Temps événement actif.","Eventzeit aktiv.")}</p>}</div>
  {summary&&<div className="grid grid-cols-3 gap-2 text-center text-sm"><div className="rounded-lg border p-2"><b>{formatDigital(summary.event_seconds)}</b><br/>{tx("Event","Event","Événement","Event")}</div><div className="rounded-lg border p-2"><b>{formatDigital(summary.driving_seconds)}</b><br/>{tx("Rijtijd","Driving time","Temps de conduite","Fahrzeit")}</div><div className="rounded-lg border p-2"><b>{Number(summary.total_km||0).toFixed(1)} km</b><br/>{tx("Geregistreerde km","Recorded km","Km enregistrés","Erfasste km")}</div></div>}
  {unavailable&&<p role="alert">{tx("Ritstatus kon niet worden gecontroleerd. Vernieuw zodra je weer verbinding hebt.","Trip status could not be verified. Reload once connected.","Impossible de vérifier le trajet. Rechargez la page quand vous êtes connecté.","Fahrtstatus konnte nicht geprüft werden. Lade die Seite bei Verbindung neu.")}</p>}
  {!unavailable&&activeDriving&&!selected&&<p role="alert">{tx("Actieve rit zonder beschikbare toewijzing. Vraag je verantwoordelijke om je rit te controleren.","The active trip assignment is unavailable. Ask your lead to verify the trip.","L’affectation du trajet actif est indisponible. Demandez à votre responsable de vérifier le trajet.","Die Zuweisung der aktiven Fahrt ist nicht verfügbar. Bitte deine Leitung, die Fahrt zu prüfen.")}</p>}
  {!unavailable&&!stopHeld&&activeRecovery&&activeDriving&&selected&&<button type="button" disabled={busy} data-action="driver-recover-start"
   onClick={()=>run(()=>recoverTrip(activeDriving.id,selected.task_id,'driving'))} className="w-full rounded-xl border p-3 font-bold">{tx("Rit hervatten","Resume trip","Reprendre le trajet","Fahrt fortsetzen")}</button>}
  {!unavailable&&[...closedRecoveries].map(([task,ride])=><button type="button" key={ride.id} disabled={busy} data-action="driver-recover-stop"
   onClick={()=>run(()=>recoverTrip(ride.id,task,'completed'))} className="w-full rounded-xl border p-3 font-bold">{tx("Afgesloten rit bevestigen","Confirm closed trip","Confirmer le trajet clôturé","Beendete Fahrt bestätigen")} · {tasks.find(item=>item.task_id===task)?.passenger_name}</button>)}
  {!unavailable&&!activeDriving&&startable.length>0&&<><select aria-label={tripLabel} disabled={busy||startPending||unresolvedStop} value={taskId} onChange={e=>setTaskId(e.target.value)} className="w-full rounded-lg border bg-background p-3"><option value="">{tripLabel}</option>{startable.map(task=><option key={task.task_id} value={task.task_id}>{task.direction==="pickup"?tx("Ophalen","Pick up","Prendre en charge","Abholen"):tx("Afzetten","Drop off","Déposer","Absetzen")} · {task.passenger_name} · {tripTime(task.scheduled_at)}</option>)}</select>{selected&&<div className="rounded-lg border p-3 text-sm"><p className="font-bold">{selected.passenger_name}</p><a href={`tel:${selected.passenger_phone}`} className="underline">{selected.passenger_phone}</a><p>{selected.address}</p><p>{tx("Geschatte rijtijd","Estimated drive","Trajet estimé","Geschätzte Fahrzeit")}: {selected.estimated_drive_minutes??"—"} min · {selected.expected_km?.toFixed(1)??"—"} km</p><a target="_blank" rel="noreferrer" href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(selected.address)}`} className="mt-2 inline-block rounded-lg border px-3 py-2 font-bold">{tx("NAVIGEREN","NAVIGATE","NAVIGUER","NAVIGIEREN")}</a></div>}<button disabled={busy||startPending||unresolvedStop||!selected||!driverMayStart(selected.status)} onClick={()=>run(startDriving)} className="w-full rounded-xl bg-violet-600 p-4 font-black text-white disabled:opacity-50">{tx("RIT STARTEN","START DRIVING","DÉMARRER LE TRAJET","FAHRT STARTEN")}</button></>}
  {!unavailable&&activeDriving&&selected&&<div className="grid gap-2">{!stopHeld&&nearEvent?.rideId===rideId&&nearEvent?.value&&selected.status==="returning"&&<p role="alert" className="rounded-lg border border-amber-500/50 bg-amber-500/10 p-3 font-semibold">{tx("Je bent terug binnen de eventzone. Stop Driving wanneer je effectief bent aangekomen.","You are back inside the event zone. Stop Driving once you have actually arrived.","Vous êtes de retour dans la zone de l’événement. Arrêtez Driving lorsque vous êtes réellement arrivé.","Du bist wieder in der Eventzone. Stoppe Driving, sobald du tatsächlich angekommen bist.")}</p>}<p className="text-sm font-semibold">{tx("GPS-kilometers deze rit","GPS kilometres this trip","Kilomètres GPS de ce trajet","GPS-Kilometer dieser Fahrt")}: {measured?.rideId===rideId&&measured?.km!==undefined?measured.km.toFixed(2)+" km":tx("niet gemeten","not measured","non mesuré","nicht gemessen")}</p>{!stopHeld&&selected.status==="driving"&&<button disabled={busy} onClick={()=>run(()=>setStatus("at_passenger"))} className="w-full rounded-xl border p-3 font-bold">{tx("AANGEKOMEN BIJ PERSOON","ARRIVED AT PERSON","ARRIVÉ CHEZ LA PERSONNE","BEI PERSON ANGEKOMMEN")}</button>}{!stopHeld&&selected.status==="at_passenger"&&<button disabled={busy} onClick={()=>run(returning)} className="w-full rounded-xl border p-3 font-bold">{tx("TERUGRIT STARTEN","START RETURN TRIP","DÉMARRER LE RETOUR","RÜCKFAHRT STARTEN")}</button>}{!drivingConfirmedClosed&&selected.status==="returning"&&<button disabled={busy||stopHeld} onClick={()=>run(stopDriving)} className="w-full rounded-xl bg-violet-600 p-4 font-black text-white disabled:opacity-50">{tx("STOP DRIVING · TERUG OP EVENT","STOP DRIVING · BACK AT EVENT","STOP DRIVING · RETOUR À L’ÉVÉNEMENT","STOP DRIVING · ZURÜCK AM EVENT")}</button>}</div>}
  {!unavailable&&showStartFeedback&&<div className="space-y-2">
   <p role="status">{startFeedback.phase==='available'?tx("Geen actieve rit gevonden. Je kunt opnieuw starten.","No active trip was found. You can try starting again.","Aucun trajet actif trouvé. Vous pouvez réessayer.","Keine aktive Fahrt gefunden. Du kannst erneut starten."):
    startFeedback.phase==='complete'?tx("Rit gestart.","Trip started.","Trajet démarré.","Fahrt gestartet."):
    startFeedback.phase==='active'?tx("De rit loopt al, maar de taakstatus is nog niet bevestigd.","The trip is active, but the task status is not confirmed.","Le trajet est actif, mais le statut de la tâche n’est pas confirmé.","Die Fahrt läuft, aber der Aufgabenstatus wurde noch nicht bestätigt."):
    tx("Ritstart niet bevestigd. Controleer eerst de ritstatus.","Trip start not confirmed. Check the trip status first.","Le départ du trajet n’est pas confirmé. Vérifiez d’abord son statut.","Fahrtbeginn nicht bestätigt. Prüfe zuerst den Fahrtstatus.")}</p>
   {(startFeedback.phase==='unknown'||startFeedback.phase==='active')&&<button type="button" disabled={busy} data-action="driver-check-start" className="w-full rounded-xl border p-3 font-bold"
    onClick={()=>run(()=>verifyStart(startFeedback.id,startFeedback.task,startFeedback.phase==='active'))}>{startFeedback.phase==='active'?tx("Actieve rit hervatten","Resume active trip","Reprendre le trajet actif","Aktive Fahrt fortsetzen"):tx("Ritstatus controleren","Check trip status","Vérifier le statut du trajet","Fahrtstatus prüfen")}</button>}
  </div>}
  {!unavailable&&showStopFeedback&&stopPhase&&<div className="space-y-2">
   <p role="status">{stopPhase==='active'?tx("De rit loopt nog. Je kunt opnieuw stoppen.","The trip is still active. You can try stopping it again.","Le trajet est toujours en cours. Vous pouvez réessayer de l’arrêter.","Die Fahrt läuft noch. Du kannst erneut versuchen, sie zu beenden."):
    stopPhase==='complete'?tx("Rit afgesloten.","Trip closed.","Trajet clôturé.","Fahrt beendet."):
    stopPhase==='closed'?tx("De rit is afgesloten, maar de taakstatus is nog niet bevestigd.","The trip is closed, but the task status is not confirmed.","Le trajet est clôturé, mais le statut de la tâche n’est pas confirmé.","Die Fahrt ist beendet, aber der Aufgabenstatus wurde noch nicht bestätigt."):
    tx("Ritstop niet bevestigd. Controleer eerst de ritstatus.","Trip stop not confirmed. Check the trip status first.","L’arrêt du trajet n’est pas confirmé. Vérifiez d’abord son statut.","Fahrtende nicht bestätigt. Prüfe zuerst den Fahrtstatus.")}</p>
   {(stopPhase==='unknown'||stopPhase==='closed')&&<button type="button" disabled={busy} data-action="driver-check-stop" className="w-full rounded-xl border p-3 font-bold"
    onClick={()=>run(()=>verifyStop(showStopFeedback.id,showStopFeedback.task,true))}>{stopPhase==='closed'?tx("Afgesloten rit bevestigen","Confirm closed trip","Confirmer le trajet clôturé","Beendete Fahrt bestätigen"):tx("Ritstatus controleren","Check trip status","Vérifier le statut du trajet","Fahrtstatus prüfen")}</button>}
  </div>}
 </div>
}
