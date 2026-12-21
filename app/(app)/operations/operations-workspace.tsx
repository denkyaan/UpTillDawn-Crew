import Link from 'next/link'
import { createClient } from '@/lib/supabase/crew-server'
import { getCurrentUser } from '@/lib/actions/auth'
import { visibleOperationsAlerts } from '@/lib/operations-alert-followup'
import { redirect } from 'next/navigation'
import OperationsClient from './operations-client'
import {operationsDestination,type OperationsWorkspaceKind} from '@/lib/operations/workspace-navigation'
import {pendingShiftReviewPair} from '@/lib/operations/pending-shift-review'
import {observeHandoverCandidates,observeHandoverInventory,observeShiftHandovers} from '@/lib/operations/handover-observation'
import {observeActiveDriverRide,observeDriverAssignments,observeDriverTasks,observeEndedDriverRides} from '@/lib/operations/driver-observation'
import {isDriverWorkplaceName} from '@/lib/operations/driver-trip-shift-observation'
import {confirmedEarlyStartReviews} from '@/lib/operations/early-start-review-list'
import {findScheduledActiveShift,isExactActiveShift,isOpenWorkPauseReceipt,isOpenWorkSessionReceipt} from '@/lib/operations/active-shift-receipt'
import {isPendingCheckoutList} from '@/lib/operations/attendance-decision-receipt'
import {withRequestDeadline} from '@/lib/request-deadline'
import {comparePostgresJsonTimestamps,postgresJsonTimestamp} from '@/lib/postgres-json-timestamp'
import {readCompleteRowPages} from '@/lib/complete-row-pages'
import {requestUiLocale} from '@/lib/server-locale'
import {translateRuntimeUi} from '@/lib/ui-translation-runtime'
import type { Tables, Database } from '@/types/crew-database'
import { ShiftHandoverPanel, type HandoverCandidate, type HandoverScope, type HandoverView } from '@/components/responsible/shift-handover-panel'

export type OperationsSearch=Promise<{event?:string;workplace?:string;user?:string;focus?:string;handover?:string}>

function observeTimeSummary<T>(receipt:{data:T[]|null;error:unknown}|null,valid:(row:T)=>boolean){
  if(receipt?.error!==null||!Array.isArray(receipt.data)||receipt.data.length>1)return {verified:false,row:null}
  const [row]=receipt.data
  if(receipt.data.length===1&&(!row||!valid(row)))return {verified:false,row:null}
  return {verified:true,row:row??null}
}

const isElapsedSeconds=(value:number)=>Number.isSafeInteger(value)&&value>=0
type DriverDashboardRow=Database['public']['Functions']['upt_driver_dashboard']['Returns'][number]
const nullableDriverLabel=(value:unknown)=>value===null||typeof value==='string'
function observedDriverDashboard(receipt:{data:DriverDashboardRow[]|null;error:unknown}|null){
 if(receipt?.error!==null||!Array.isArray(receipt.data))return null
 if(!receipt.data.every(row=>row&&typeof row.user_id==='string'&&row.user_id.trim()&&
   typeof row.driving==='boolean'&&nullableDriverLabel(row.driver_name)&&nullableDriverLabel(row.passenger_name)&&
   nullableDriverLabel(row.address)&&(row.eta_at===null||postgresJsonTimestamp(row.eta_at)!==null)))return null
 return receipt.data
}

type DirectoryRow={id:string;name:string}
function confirmedOperationsDirectory<Row extends DirectoryRow>(rows:readonly Row[],withinScope?:(row:Row)=>boolean){
 const distinct=new Set<string>()
 return rows.every(row=>{
  if(!row||typeof row.id!=='string'||!row.id.trim()||typeof row.name!=='string'||distinct.has(row.id)||
     (withinScope&&!withinScope(row)))return false
  distinct.add(row.id)
  return true
 })
}

export async function OperationsWorkspace({searchParams,workspace='crew'}:{searchParams?:OperationsSearch;workspace?:OperationsWorkspaceKind}){
  const params=searchParams?await searchParams:{}
  const current=await getCurrentUser()
  if(!current)redirect(operationsDestination(workspace,'login'))
  if(workspace==='administration'&&current.role!=='admin')redirect(operationsDestination(workspace,'back'))
  const s=await createClient()
  const locale=await requestUiLocale()
  const workReadFailure='Werkgegevens konden niet worden geladen. Probeer opnieuw.'
  const readRetry=(kind:string,message:string,inline=false)=>{
    const panel=<section data-operations-read-retry={kind} data-no-translate className="space-y-3 rounded-xl border p-4">
      <p role="status">{translateRuntimeUi(message,locale)}</p>
      <a href="" className="inline-flex rounded-xl border px-4 py-3 font-semibold">{translateRuntimeUi('Opnieuw proberen',locale)}</a>
    </section>
    return inline?<div className="mx-auto max-w-4xl px-4 pt-4 md:px-8">{panel}</div>:<main className="mx-auto max-w-4xl p-4 md:p-8">{panel}</main>
  }
  const role=current.role
  const isAdmin=role==='admin'
  const isResponsible=role==='responsible_lead'
  const manager=isAdmin||isResponsible
  const nowDate=new Date()
  const now=nowDate.toISOString()
  const startWindowEnd=new Date(nowDate.getTime()+60*60*1000).toISOString()
  const windowStart=new Date(nowDate.getTime()-3*24*60*60*1000).toISOString()
  const windowEnd=new Date(nowDate.getTime()+3*24*60*60*1000).toISOString()

  const readWork=<T,>(load:(signal:AbortSignal)=>PromiseLike<T>)=>
    withRequestDeadline(3400,load).catch(()=>null)
  // Start the independent reads together. An unconfirmed event or session
  // must not present an empty work screen or cause a portal redirect.
  const [eventRead,session]=await Promise.all([
    readWork(signal=>s.from('events').select('*')
      .lte('start_at',windowEnd).gte('end_at',windowStart)
      .neq('status','archived').order('start_at').retry(false).abortSignal(signal)),
    isAdmin?{data:null,error:null}:readWork(signal=>s.from('work_sessions').select('*')
      .eq('user_id',current.id).is('ended_at',null).retry(false).abortSignal(signal).maybeSingle()),
  ])
  if(eventRead?.error!==null||!Array.isArray(eventRead.data)||!confirmedOperationsDirectory(eventRead.data)||!session||session.error!==null||!isOpenWorkSessionReceipt(session.data,current.id))
    return readRetry('operations',workReadFailure)

  const candidateEvents=eventRead.data
  const candidateEventIds=candidateEvents.map(event=>event.id)
  const [shifts,responsibility]=await Promise.all([
    !isAdmin&&candidateEventIds.length
      ?readWork(signal=>s.from('shifts').select('*').eq('user_id',current.id)
        .in('event_id',candidateEventIds).neq('status','cancelled')
        .lte('scheduled_start',startWindowEnd).gte('scheduled_end',now)
        .order('scheduled_start').retry(false).abortSignal(signal))
      :{data:[],error:null},
    isResponsible&&candidateEventIds.length
      ?readWork(signal=>s.from('responsible_assignments').select('event_id')
        .eq('user_id',current.id).in('event_id',candidateEventIds).retry(false).abortSignal(signal))
      :{data:[],error:null},
  ])
  if(shifts?.error!==null||!Array.isArray(shifts.data))return readRetry('operations',workReadFailure)
  if(responsibility?.error!==null||!Array.isArray(responsibility.data)||
    !responsibility.data.every(row=>row&&candidateEventIds.includes(row.event_id)))return readRetry('scope',workReadFailure)
  const responsibleEventRows=responsibility.data||[]
  let operationalEventIds=isAdmin
    ? candidateEventIds
    : [...new Set([
        ...(shifts.data||[]).map(shift=>shift.event_id),
        ...(session.data?[session.data.event_id]:[]),
        ...responsibleEventRows.map(row=>row.event_id),
      ])]
  if(isAdmin&&params.event&&candidateEventIds.includes(params.event))operationalEventIds=[params.event]

  if(!operationalEventIds.length){
    if(!isAdmin)redirect(operationsDestination(workspace,'events'))
    const empty={
      nl:'Er is momenteel geen actieve evenement-, opbouw- of afbouwshift.',
      fr:'Aucun service d’événement, de montage ou de démontage n’est en cours.',
      en:'There is no active event, setup or teardown shift.',
      de:'Aktuell läuft keine Veranstaltungs-, Aufbau- oder Abbauschicht.',
    }[locale]
    return <main className="p-8"><p role="status" data-no-translate>{empty}</p></main>
  }

  const operationalEvents=(candidateEvents||[]).filter(event=>operationalEventIds.includes(event.id))
  const personalWork=!isAdmin&&Boolean(shifts.data?.length||session.data)
  const [workplaces,pause,ownCheckins,ownCheckouts]=await Promise.all([
    readWork(signal=>s.from('workplaces').select('*').in('event_id',operationalEventIds).retry(false).abortSignal(signal)),
    session.data?readWork(signal=>s.from('break_sessions').select('*').eq('user_id',current.id)
      .eq('work_session_id',session.data!.id).is('ended_at',null)
      .retry(false).abortSignal(signal).maybeSingle()):{data:null,error:null},
    personalWork?readWork(signal=>s.from('check_ins').select('*').in('event_id',operationalEventIds).eq('user_id',current.id)
      .order('requested_at',{ascending:false}).order('id',{ascending:false}).limit(100).retry(false).abortSignal(signal)):{data:[],error:null},
    session.data&&!isAdmin?readWork(signal=>s.from('check_outs').select('*').eq('event_id',session.data!.event_id).eq('user_id',current.id)
      .eq('status','pending').order('requested_at',{ascending:false}).order('id',{ascending:false}).limit(100)
      .retry(false).abortSignal(signal)):{data:[],error:null},
  ])

  if(workplaces?.error!==null||!Array.isArray(workplaces.data)||
    !confirmedOperationsDirectory(workplaces.data,row=>typeof row.event_id==='string'&&Boolean(row.event_id.trim()))||pause?.error!==null||
    (session.data&&!isOpenWorkPauseReceipt(pause.data,session.data))||
    ownCheckins?.error!==null||!Array.isArray(ownCheckins.data)||
    ownCheckouts?.error!==null||!Array.isArray(ownCheckouts.data)||
    (session.data&&!isPendingCheckoutList(ownCheckouts.data,session.data)))
    return readRetry('operations',workReadFailure)

  // An assigned responsible lead may monitor their workplace without being
  // booked on a personal shift. Keep staff without a shift on /events.
  const hasResponsibleAssignment=isResponsible&&responsibleEventRows.length>0
  if(!isAdmin&&!personalWork&&!hasResponsibleAssignment&&!current.isEditMode)redirect(operationsDestination(workspace,'events'))

  // The scheduled chooser omits elapsed shifts. An open work session may outlive that schedule.
  const openSession=session.data
  const expectedShift=openSession?.shift_id?{id:openSession.shift_id,eventId:openSession.event_id,userId:current.id}:null
  const sessionShift=expectedShift?findScheduledActiveShift(shifts.data,expectedShift):null
  const showTransitions=!isAdmin&&Boolean(openSession&&shifts.data.some(shift=>shift.event_id===openSession.event_id))
  const [verifiedSessionShift,scopedAssignments,workContext]=await Promise.all([
    !sessionShift&&expectedShift
      ?readWork(signal=>s.from('shifts').select('id,user_id,event_id,workplace_id')
        .eq('id',expectedShift.id).eq('user_id',expectedShift.userId).eq('event_id',expectedShift.eventId)
        .neq('status','cancelled').retry(false).abortSignal(signal).maybeSingle())
      :{data:null,error:null},
    !isAdmin&&manager
      ?readWork(signal=>s.from('responsible_assignments').select('event_id,workplace_id')
        .eq('user_id',current.id).in('event_id',operationalEventIds).retry(false).abortSignal(signal))
      :{data:[],error:null},
    showTransitions?readWork(signal=>s.rpc('upt_current_work_context').retry(false).abortSignal(signal)):{data:[],error:null},
  ])
  const contextRow=workContext?.error===null&&Array.isArray(workContext.data)&&workContext.data.length===1?workContext.data[0]:null
  const activeWorkplaceId=showTransitions&&openSession&&contextRow&&contextRow.session_id===openSession.id&&contextRow.event_id===openSession.event_id&&
    workplaces.data.some(post=>post.id===contextRow.workplace_id&&post.event_id===openSession.event_id)?contextRow.workplace_id:null
  const knownWorkplacePairs=new Set(workplaces.data.map(row=>`${row.event_id}:${row.id}`))
  if(scopedAssignments?.error!==null||!Array.isArray(scopedAssignments.data)||
    !scopedAssignments.data.every(row=>row&&operationalEventIds.includes(row.event_id)&&
      knownWorkplacePairs.has(`${row.event_id}:${row.workplace_id}`)))
    return readRetry('scope',workReadFailure)
  const verifiedShift=verifiedSessionShift?.data
  if(!sessionShift&&expectedShift&&(!verifiedSessionShift||verifiedSessionShift.error!==null||
    !isExactActiveShift(verifiedShift,expectedShift)))
    return readRetry('driver-shift',workReadFailure)
  const activeShift=sessionShift??verifiedShift

  const responsibleScope=scopedAssignments.data||[]
  const scopedWorkplaceIds=new Set([
    ...(shifts.data||[]).map(shift=>shift.workplace_id),
    ...responsibleScope.map(row=>row.workplace_id),
    ...(activeShift?[activeShift.workplace_id]:[]),
  ])
  const scopedWorkplaces=isAdmin
    ? [...(workplaces.data||[])].sort((a,b)=>Number(b.id===params.workplace)-Number(a.id===params.workplace))
    : (workplaces.data||[]).filter(workplace=>scopedWorkplaceIds.has(workplace.id))
  const pendingWorkplaceIds=[...scopedWorkplaceIds]
  const showReviews=manager&&(isAdmin||pendingWorkplaceIds.length>0)
  const noReviews={data:[],unavailable:false,hasMore:false}
  const [pendingIns,pendingOuts]=showReviews?await pendingShiftReviewPair(
    (from,to,signal)=>{
      const query=s.from('check_ins').select('*').in('event_id',operationalEventIds).eq('status','pending').neq('user_id',current.id)
      if(!isAdmin)query.in('workplace_id',pendingWorkplaceIds).or('reviewer_kind.neq.admin,reviewer_kind.is.null')
      return query.order('requested_at').order('id').retry(false).abortSignal(signal).range(from,to)
    },
    (from,to,signal)=>{
      const query=s.from('check_outs').select('*').in('event_id',operationalEventIds).eq('status','pending').neq('user_id',current.id)
      if(!isAdmin)query.in('workplace_id',pendingWorkplaceIds).or('reviewer_kind.neq.admin,reviewer_kind.is.null')
      return query.order('requested_at').order('id').retry(false).abortSignal(signal).range(from,to)
    },
  ):[noReviews,noReviews]
  const pendingApprovalsUnavailable=pendingIns.unavailable||pendingOuts.unavailable
  const pendingApprovalsNotice={
    nl:'Goedkeuringsaanvragen konden niet worden geladen. Probeer opnieuw.',
    en:'Approval requests could not be loaded. Try again.',
    fr:'Impossible de charger les demandes d’approbation. Réessayez.',
    de:'Anfragen zur Genehmigung konnten nicht geladen werden. Versuche es erneut.',
  }[locale]
  const visibleReview=(row:{event_id:string;user_id:string;workplace_id:string|null;status:string;reviewer_kind:string|null})=>
    row.status==='pending'&&row.user_id!==current.id&&operationalEventIds.includes(row.event_id)&&
    (isAdmin||(row.workplace_id!==null&&scopedWorkplaceIds.has(row.workplace_id)&&row.reviewer_kind!=='admin'))
  const scopedCheckins=[...(ownCheckins.data||[]),...(pendingApprovalsUnavailable?[]:pendingIns.data.filter(visibleReview))]
  const scopedCheckouts=[...(ownCheckouts.data||[]),...(pendingApprovalsUnavailable?[]:pendingOuts.data.filter(visibleReview))]
  const boundedReviews={nl:'Niet alle aanvragen staan op dit scherm. Handel de zichtbare aanvragen af en laad opnieuw.',
    fr:'Toutes les demandes ne sont pas affichées. Traitez les demandes visibles, puis actualisez.',
    en:'Not all requests are shown. Review the visible requests, then reload.',
    de:'Nicht alle Anfragen werden angezeigt. Bearbeite die sichtbaren Anfragen und lade erneut.'}[locale]

  // Summary reads are independent of the verified work session and ride controls.
  const workSessionId=session.data?.id
  const summaryRead=personalWork&&workSessionId
    ? withRequestDeadline(3400,signal=>s.rpc('upt_work_session_time_summary',{p_work_session:workSessionId}).abortSignal(signal)).catch(()=>null)
    : null
  const activeWorkplace=activeShift?workplaces.data.find(row=>row.id===activeShift.workplace_id&&row.event_id===activeShift.event_id):null
  const isDriverSession=Boolean(session.data&&isDriverWorkplaceName(activeWorkplace?.name))
  const driverEvent=isDriverSession&&session.data?(candidateEvents||[]).find(event=>event.id===session.data?.event_id):null
  const rideColumns='id,task_id,user_id,work_session_id,event_id,ended_at,started_at' as const
  // Backstage transport status must not hold up the work and handover page.
  const driverDashboardRead=manager?Promise.all(operationalEventIds.map(eventId=>
    withRequestDeadline(3400,signal=>s.rpc('upt_driver_dashboard',{p_event:eventId}).abortSignal(signal)).catch(()=>null)
  )):null
  const driverWork=isDriverSession?session.data:null
  const readDriver=<T,>(query:(signal:AbortSignal)=>PromiseLike<T>)=>
    withRequestDeadline(3400,query).catch(()=>null)
  const [driverSession,driverSummary,driverAssignments]=driverWork
    ?await Promise.all([
      readDriver(signal=>s.from('driver_sessions').select(rideColumns).eq('work_session_id',driverWork.id)
       .eq('user_id',current.id).eq('event_id',driverWork.event_id).is('ended_at',null).abortSignal(signal).maybeSingle()),
      readDriver(signal=>s.rpc('upt_driver_time_summary',{p_work_session:driverWork.id}).abortSignal(signal)),
      readDriver(signal=>s.from('task_assignments').select('task_id,tasks!inner(event_id)')
       .eq('user_id',current.id).eq('tasks.event_id',driverWork.event_id).abortSignal(signal)),
    ]):[{data:null,error:null},null,{data:[],error:null}] as const
  const ride=driverWork?observeActiveDriverRide(driverSession,driverWork):{available:true,ride:null}
  const rideVerified=ride.available
  const activeRide=ride.ride
  const confirmedAssignments=observeDriverAssignments(driverAssignments)
  const assignmentsUnavailable=Boolean(driverWork&&confirmedAssignments===null)
  // An incomplete event-wide list doesn't disprove the one linked active trip.
  // Check its exact assignment through the same signed actor and event scope.
  const activeRideTaskId=activeRide?.task_id
  const exactAssignment=assignmentsUnavailable&&driverWork&&activeRideTaskId
    ?await withRequestDeadline(2000,signal=>s.from('task_assignments').select('task_id,tasks!inner(event_id)')
      .eq('task_id',activeRideTaskId).eq('user_id',current.id).eq('tasks.event_id',driverWork.event_id)
      .abortSignal(signal).maybeSingle()).catch(()=>null)
    :null
  const exactActiveTask=exactAssignment?.error===null&&exactAssignment.data?.task_id===activeRideTaskId
    ?exactAssignment.data?.task_id:null
  const assignedDriverTaskIds=[...new Set(assignmentsUnavailable
    ?exactActiveTask?[exactActiveTask]:[]
    :(confirmedAssignments??[]).map(row=>row.task_id))]
  const driverTasks=assignedDriverTaskIds.length
    ?await readDriver(signal=>s.from('driver_task_details').select('task_id,direction,passenger_name,passenger_phone,address,scheduled_at,estimated_drive_minutes,expected_km,status,eta_at,guestlist_entry_id')
      .in('task_id',assignedDriverTaskIds).order('scheduled_at').abortSignal(signal))
    :{data:[],error:null}
  const confirmedDriverTasks=observeDriverTasks(driverTasks,new Set(assignedDriverTaskIds))
  const scopedTasks=confirmedDriverTasks??[]
  const possibleRecoveryIds=scopedTasks.filter(row=>row.status==='returning'||row.status==='arrived_event').map(row=>row.task_id)
  const endedDriverRides=driverWork&&rideVerified&&!activeRide&&possibleRecoveryIds.length
    ?await readDriver(signal=>s.from('driver_sessions').select(rideColumns).eq('work_session_id',driverWork.id)
      .eq('user_id',current.id).eq('event_id',driverWork.event_id).in('task_id',possibleRecoveryIds)
      .not('ended_at','is',null).order('ended_at',{ascending:false}).abortSignal(signal))
    :{data:[],error:null}
  const confirmedEndedRides=driverWork?observeEndedDriverRides(endedDriverRides,driverWork,new Set(possibleRecoveryIds)):[]
  const driverLoadFailed=Boolean(driverWork&&(!rideVerified||(assignmentsUnavailable&&!exactActiveTask)||
    confirmedDriverTasks===null||confirmedEndedRides===null||
    (activeRide&&!scopedTasks.some(task=>task.task_id===activeRide.task_id))))
  const driverTripRetryNotice={
    nl:'Niet alle ritgegevens konden worden gecontroleerd. Probeer opnieuw voor de ontbrekende informatie.',
    en:'Some trip details could not be verified. Retry to load the missing information.',
    fr:'Certaines données du trajet n’ont pas pu être vérifiées. Réessayez pour charger les informations manquantes.',
    de:'Einige Fahrtdaten konnten nicht geprüft werden. Versuche es erneut, um die fehlenden Informationen zu laden.',
  }[locale]

  const driverDashboards=(await driverDashboardRead??[]).map(observedDriverDashboard)
  const driverDashboard=driverDashboards.flatMap(rows=>rows??[])
  const driverDashboardUnavailable=driverDashboards.some(rows=>rows===null)
  const driverDashboardRetryNotice={
    nl:'Niet alle ritgegevens konden worden geladen. De getoonde ritgegevens zijn wel beschikbaar.',
    en:'Some trip details could not be loaded. The displayed trip details are still available.',
    fr:'Certaines données des trajets sont indisponibles. Les trajets affichés restent consultables.',
    de:'Einige Fahrtdaten konnten nicht geladen werden. Die angezeigten Fahrtdaten sind weiterhin verfügbar.',
  }[locale]

  const [timeReviews,operationalAlerts]=await Promise.all([
    isAdmin
      ? withRequestDeadline(7500,signal=>s.from('time_review_requests').select('*').eq('status','pending')
        .order('created_at').retry(false).abortSignal(signal)).catch(()=>null)
      : Promise.resolve({data:[],error:null}),
    manager
      ? withRequestDeadline(3400,signal=>s.rpc('upt_operational_alerts',undefined,{count:'exact'}).retry(false).abortSignal(signal)).catch(()=>null)
      : Promise.resolve({data:[],error:null,count:0}),
  ])

  const alertRows=operationalAlerts?.error===null&&Array.isArray(operationalAlerts.data)&&
    operationalAlerts.count===operationalAlerts.data.length&&operationalAlerts.data.every(row=>
      row&&[row.id,row.event_id,row.kind].every(value=>typeof value==='string'&&value.trim())&&
      [row.shift_id,row.user_id,row.workplace_id].every(value=>value===null||typeof value==='string'&&value.trim())&&
      postgresJsonTimestamp(row.detected_at)!==null&&[row.planned_start,row.planned_end].every(value=>value===null||postgresJsonTimestamp(value)!==null)&&
      [row.active_staff,row.minimum_staff,row.observed_minutes,row.threshold_minutes].every(value=>value===null||Number.isSafeInteger(value)))&&
    new Set(operationalAlerts.data.map(row=>row.id)).size===operationalAlerts.data.length?operationalAlerts.data:null
  const alertsUnavailable=manager&&alertRows===null
  const alertRetryNotice={
    nl:'Operationele controles konden niet worden geladen. Probeer opnieuw.',
    fr:'Impossible de charger les alertes opérationnelles. Réessayez.',
    en:'Operational alerts could not be loaded. Try again.',
    de:'Operative Warnungen konnten nicht geladen werden. Erneut versuchen.',
  }[locale]
  const confirmedTimeReviews=timeReviews?.error===null?confirmedEarlyStartReviews(timeReviews.data):null
  const timeReviewsUnavailable=confirmedTimeReviews===null
  const timeReviewRetryNotice={
    nl:'Vroegstarts konden niet worden geladen. De andere werkgegevens zijn wel beschikbaar.',
    en:'Early starts could not be loaded. Other work data is still available.',
    fr:'Les débuts anticipés n’ont pas pu être chargés. Les autres données de travail restent disponibles.',
    de:'Frühstarts konnten nicht geladen werden. Die anderen Arbeitsdaten sind weiterhin verfügbar.',
  }[locale]

  type ManagerLiveSession=Database['public']['Functions']['upt_manager_live_sessions']['Returns'][number]
  const liveRead=manager?withRequestDeadline(3400,signal=>readCompleteRowPages(async(from,to)=>{
    const response=await s.rpc('upt_manager_live_sessions',undefined,{count:'exact'})
      .order('workplace_name').order('started_at').order('session_id').range(from,to).retry(false).abortSignal(signal)
    if(response.error!==null)throw Error('live_sessions_unavailable')
    return response
  },row=>row&&[row.session_id,row.user_id,row.event_id,row.shift_id,row.workplace_id]
    .every(value=>typeof value==='string'&&value.trim())&&typeof row.workplace_name==='string'&&
    postgresJsonTimestamp(row.started_at)!==null?row.session_id:null,'live_sessions_unavailable',signal)).catch(()=>null):null
  // Crew labels are independent of verified shift and handover controls.
  type CrewDirectoryMember={id:string;full_name:string|null;phone_number:string|null;profile_photo_url:string|null}
  const readCrewDirectory=(load:(from:number,to:number,signal:AbortSignal)=>PromiseLike<{
    data:CrewDirectoryMember[]|null;error:unknown;count:number|null
  }>)=>withRequestDeadline(3400,signal=>readCompleteRowPages(async(from,to)=>{
    const response=await load(from,to,signal)
    if(response.error!==null)throw Error('crew_directory_unavailable')
    return response
  },member=>member&&typeof member.id==='string'&&member.id.trim()&&
    [member.full_name,member.phone_number,member.profile_photo_url].every(value=>value===null||typeof value==='string')?
    member.id:null,'crew_directory_unavailable',signal)).catch(()=>null)
  const directoryReads=isAdmin
    ?[readCrewDirectory((from,to,signal)=>s.rpc('upt_visible_operational_profiles',undefined,{get:true,count:'exact'})
      .select('id,full_name,phone_number,profile_photo_url').eq('approved',true).order('id').range(from,to).retry(false).abortSignal(signal))]
    :isResponsible?responsibleScope.map(assignment=>readCrewDirectory((from,to,signal)=>
      s.rpc('upt_responsible_crew_directory',{event_uuid:assignment.event_id,workplace_uuid:assignment.workplace_id},{count:'exact'})
        .order('id').range(from,to).retry(false).abortSignal(signal)
    )):[]
  let handoverScopes:HandoverScope[]=[]
  let handoverCandidates:HandoverCandidate[]=[]
  let handovers:HandoverView[]=[]
  let handoversUnavailable=false
  let handoverMaterialsUnavailable=false
  function readHandover<T>(load:(signal:AbortSignal)=>PromiseLike<T>){
    return withRequestDeadline(3400,load).catch(()=>null)
  }

  if(isResponsible){
    handoverScopes=responsibleScope.map(scope=>({
      eventId:scope.event_id,
      eventName:operationalEvents.find(event=>event.id===scope.event_id)?.name||'Evenement',
      workplaceId:scope.workplace_id,
      workplaceName:scopedWorkplaces.find(workplace=>workplace.id===scope.workplace_id)?.name||'Werkplek',
    }))

    const [handoverResult,snapshotResult,candidateResults]=await Promise.all([
      readHandover(signal=>s.rpc('upt_shift_handovers').abortSignal(signal)),
      readHandover(signal=>s.rpc('upt_shift_handover_inventory_snapshots').abortSignal(signal)),
      Promise.all(responsibleScope.map(scope=>readHandover(signal=>
        s.rpc('upt_handover_candidates',{p_event:scope.event_id,p_workplace:scope.workplace_id}).abortSignal(signal)
      ))),
    ])

    const verifiedHandovers=observeShiftHandovers(handoverResult)
    const verifiedSnapshots=observeHandoverInventory(snapshotResult)
    handoversUnavailable=verifiedHandovers===null
    handoverMaterialsUnavailable=verifiedSnapshots===null
    if(verifiedHandovers){
      const inventorySnapshots=new Map((verifiedSnapshots??[]).map(row=>[row.handover_id,row.inventory_snapshot]))
      handovers=verifiedHandovers
        .filter(row=>operationalEventIds.includes(row.event_id))
        .map(row=>({
          id:row.id,
          eventId:row.event_id,
          workplaceId:row.workplace_id,
          outgoingResponsibleId:row.outgoing_responsible_id,
          outgoingName:row.outgoing_name||'Verantwoordelijke',
          incomingResponsibleId:row.incoming_responsible_id||null,
          incomingName:row.incoming_name||null,
          status:row.status==='accepted'?'accepted':row.status==='ready'?'ready':'draft',
          openTaskIds:row.open_task_ids||[],
          openIncidentIds:row.open_incident_ids||[],
          equipmentNotes:row.equipment_notes||null,
          notes:row.notes||null,
          createdAt:row.created_at,
          updatedAt:row.updated_at,
          readyAt:row.ready_at||null,
          acceptedAt:row.accepted_at||null,
          inventorySnapshot:inventorySnapshots.get(row.id)||null,
        }))

      handoverCandidates=candidateResults.flatMap((result,index)=>{
        const scope=responsibleScope[index]
        const candidates=observeHandoverCandidates(result,current.id)
        if(candidates===null){
          handoverScopes[index].candidatesUnavailable=true
          return []
        }
        return candidates.map(candidate=>({
          eventId:scope.event_id,
          workplaceId:scope.workplace_id,
          userId:candidate.user_id,
          fullName:candidate.full_name||'Verantwoordelijke',
        }))
      })
    }
  }

  let liveSessions:ManagerLiveSession[]|null=null
  let liveBreaks:Tables<'break_sessions'>[]|null=null

  if(manager){
    const liveResult=await liveRead
    if(liveResult){
      liveSessions=liveResult.filter(row=>operationalEventIds.includes(row.event_id))
      const sessionsById=new Map(liveSessions.map(row=>[row.session_id,row]))
      const liveSessionIds=[...sessionsById.keys()]
      liveBreaks=liveSessionIds.length?await withRequestDeadline(3400,async signal=>{
        const active:Tables<'break_sessions'>[]=[]
        const observedBreaks=new Set<string>()
        for(let offset=0;offset<liveSessionIds.length;offset+=100){
          signal.throwIfAborted()
          const ids=liveSessionIds.slice(offset,offset+100)
          const {data,error,count}=await s.from('break_sessions').select('*',{count:'exact'})
            .in('work_session_id',ids).is('ended_at',null).order('id').retry(false).abortSignal(signal)
          signal.throwIfAborted()
          if(error!==null||!Array.isArray(data)||count!==data.length||count>ids.length)throw Error('live_breaks_unavailable')
          const pending=new Set(ids)
          for(const row of data){
            const session=row&&sessionsById.get(row.work_session_id)
            const order=session?comparePostgresJsonTimestamps(session.started_at,row.started_at):null
            if(!session||!pending.delete(row.work_session_id)||row.user_id!==session.user_id||row.ended_at!==null||
              typeof row.id!=='string'||!row.id.trim()||observedBreaks.has(row.id)||order===null||order>0)
              throw Error('live_breaks_unavailable')
            observedBreaks.add(row.id)
            active.push(row)
          }
        }
        return active
      }).catch(()=>null):[]
    }

  }
  let crewDirectoryUnavailable=false
  const directoryRows=await Promise.all(directoryReads)
  const uniqueCrew=new Map<string,CrewDirectoryMember>()
  for(const row of directoryRows){
    if(row===null){
      crewDirectoryUnavailable=true
      continue
    }
    for(const member of row)uniqueCrew.set(member.id,member)
  }
  const crewDirectory=[...uniqueCrew.values()]
  const directoryRetryNotice={
    nl:'Niet alle personeelsgegevens konden worden geladen. Probeer opnieuw vóór je een onbekend personeelslid beoordeelt.',
    en:'Some staff details could not be loaded. Retry before reviewing an unidentified staff member.',
    fr:'Certaines données du personnel sont indisponibles. Réessayez avant de traiter la demande d’une personne non identifiée.',
    de:'Einige Personaldaten konnten nicht geladen werden. Versuche es erneut, bevor du eine unbekannte Person beurteilst.',
  }[locale]

  const workTime=observeTimeSummary(await summaryRead,row=>row.work_session_id===workSessionId&&
    typeof row.active_break==='boolean'&&[
      row.gross_seconds,row.break_seconds,row.break_allowance_seconds,row.regular_break_seconds,
      row.excess_break_seconds,row.break_balance_seconds,row.net_payable_seconds,
    ].every(isElapsedSeconds))
  const driverTime=observeTimeSummary(driverSummary,row=>isElapsedSeconds(row.event_seconds)&&
    isElapsedSeconds(row.driving_seconds)&&Number.isFinite(row.total_km)&&row.total_km>=0)
  const summariesUnavailable=Boolean(summaryRead&&!workTime.verified||isDriverSession&&!driverTime.verified)
  const summaryReadFailure={
    nl:'De samenvatting van je tijden kon niet worden geladen. Je werk- en ritbediening blijft beschikbaar.',
    en:'Your time summary could not be loaded. Work and driving controls are still available.',
    fr:'Le récapitulatif de vos temps est indisponible. Les commandes de travail et de conduite restent accessibles.',
    de:'Deine Zeitübersicht konnte nicht geladen werden. Die Bedienung für Arbeit und Fahrten bleibt verfügbar.',
  }[locale]
  return <>
    {isAdmin&&<div className="mx-auto flex max-w-4xl flex-wrap gap-2 px-4 pt-4 md:px-8 md:pt-8">
      <Link id="tijdcorrecties" href={operationsDestination(workspace,'timeRecords')} className="scroll-mt-24 rounded-xl border px-4 py-3 text-sm font-bold">Tijdcorrecties</Link>
      <Link id="excel-export" href={operationsDestination(workspace,'export')} className="scroll-mt-24 rounded-xl border px-4 py-3 text-sm font-bold">Excel exporteren</Link>
      <span className="self-center text-xs text-muted-foreground">Werkuren, correcties en export horen bij dezelfde tijdregistratieworkflow.</span>
    </div>}
    {handoversUnavailable&&readRetry('handover','Shift overdrachten konden niet worden geladen. Probeer opnieuw.',true)}
    {!handoversUnavailable&&handoverScopes.some(scope=>scope.candidatesUnavailable)&&readRetry('handover-candidates',workReadFailure,true)}
    {!handoversUnavailable&&handoverMaterialsUnavailable&&readRetry('handover-materials','Materiaalgegevens konden niet worden geladen.',true)}
    {isResponsible&&!handoversUnavailable&&handoverScopes.length>0&&<div className="mx-auto max-w-4xl px-4 pt-4 md:px-8 md:pt-8">
      <ShiftHandoverPanel
        userId={current.id}
        scopes={handoverScopes}
        candidates={handoverCandidates}
        handovers={handovers}
        focusHandoverId={params.handover}
        locale={locale}
      />
    </div>}
    {alertsUnavailable&&readRetry('alerts',alertRetryNotice,true)}
    {summariesUnavailable&&readRetry('time-summary',summaryReadFailure,true)}
    {(driverLoadFailed||assignmentsUnavailable)&&readRetry('driver-trip',driverTripRetryNotice,true)}
    {showTransitions&&!activeWorkplaceId&&readRetry('workplace-transition',workReadFailure,true)}
    {pendingApprovalsUnavailable
      ?readRetry('pending-approvals',pendingApprovalsNotice,true)
      :(pendingIns.hasMore||pendingOuts.hasMore)&&readRetry('review-limit',boundedReviews,true)}
    {isAdmin&&timeReviewsUnavailable&&readRetry('early-reviews',timeReviewRetryNotice,true)}
    {manager&&(liveSessions===null
      ?readRetry('manager','Live personeelstatus kon niet worden geladen. Probeer opnieuw.',true)
      :liveBreaks===null&&readRetry('breaks','Live pauzestatus kon niet worden geladen. Probeer opnieuw.',true))}
    {driverDashboardUnavailable&&readRetry('driver-dashboard',driverDashboardRetryNotice,true)}
    {crewDirectoryUnavailable&&readRetry('directory',directoryRetryNotice,true)}
    <OperationsClient
    workspace={workspace}
    userId={current.id}
    shifts={shifts.data||[]}
    events={operationalEvents}
    workplaces={scopedWorkplaces}
    activeSession={personalWork?session.data:null}
    activeWorkplaceId={activeWorkplaceId}
    activeBreak={personalWork?pause.data:null}
    checkins={scopedCheckins}
    checkouts={scopedCheckouts}
    manager={manager}
    pendingApprovalsUnavailable={pendingApprovalsUnavailable}
    pendingApprovalsHaveMore={{in:pendingIns.hasMore,out:pendingOuts.hasMore}}
    isAdmin={isAdmin}
    personalWork={personalWork}
    summary={workTime.row}
    summaryAsOf={nowDate.getTime()}
    liveSessions={liveSessions}
    liveBreaks={liveBreaks}
    crewDirectory={crewDirectory}
    crewDirectoryUnavailable={crewDirectoryUnavailable}
    timeReviews={confirmedTimeReviews}
    operationalAlerts={visibleOperationsAlerts(alertRows??[],isAdmin&&params.event&&candidateEventIds.includes(params.event)?params.event:null)}
    focusUserId={params.user||null}
    focusWorkplaceId={params.workplace||null}
    focusKind={params.focus||null}
    isDriverSession={isDriverSession}
    activeDriverSession={activeRide}
    endedDriverRides={confirmedEndedRides??[]}
    driverLoadFailed={driverLoadFailed}
    driverSummary={driverTime.row}
    driverTasks={scopedTasks}
    driverDashboard={driverDashboard}
    driverEventPoint={driverEvent?.latitude!=null&&driverEvent?.longitude!=null?{latitude:Number(driverEvent.latitude),longitude:Number(driverEvent.longitude)}:null}
  />
  </>
}
