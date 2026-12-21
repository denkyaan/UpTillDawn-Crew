import {confirmedPlanningShifts,confirmedPlanningResponsibilities,observeWorkplacePlanningResult,observeOwnWorkplaceAssignments,observeResponsibleWorkplaceMembers,observeShiftCandidates,observeShiftChangeLists} from '@/lib/crew/planning-staffing-read'
import {ownWorkplaceRetryCopy} from '@/lib/crew/own-workplace-read-state'
import {confirmedOperationalProfiles} from '@/lib/crew/operational-profile-read'
import {confirmedInactiveWorkplaces} from '@/lib/crew/inactive-workplace-read'
import {confirmedWorkplaceCatalog} from '@/lib/crew/workplace-catalog-read'
import {confirmedPlanningAvailability} from '@/lib/crew/planning-availability'
import {requestQueryOnce,withRequestDeadline} from '@/lib/request-deadline'
import {workplaceMaintenanceCopy} from '@/lib/crew/workplace-maintenance'
import {ConfirmedWriteForm} from '@/components/crew/task-create-form'
import {responsibleAssignmentFormCopy} from '@/lib/crew/responsible-assignment-result'

import {operationalClock} from '@/lib/events/operational-clock'
import {CatalogNumberField} from '@/components/crew/workplace-catalog-inventory'
import { createClient } from '@/lib/supabase/crew-server'
import { addWorkplace,assignResponsible,demoteResponsibleToStaff,updateWorkplace } from '@/lib/actions/uptilldawn'
import { AdminOnly } from '@/components/auth/admin-only'
import { redirect } from 'next/navigation'
import { getCurrentUser } from '@/lib/actions/auth'
import { responsibleCoverageGaps } from '@/lib/responsible-coverage-health'
import { coverageWindows } from '@/lib/staffing-coverage'
import { staffNeededForTarget, workplaceStaffingState } from '@/lib/workplace-capacity'
import { WorkplaceShiftPlanner, type WorkplacePlannerPerson, type WorkplacePlannerShift } from '@/components/crew/workplace-shift-planner'
import { DateInput } from '@/components/crew/date-input'
import { ShiftChangeCenter, shiftChangeCopy, type ClaimableShift, type ShiftChangeRequestView, type ShiftReplacementCandidate, type ShiftSwapCandidate } from '@/components/crew/shift-change-controls'
import { ContextLink } from '@/components/admin/context-link'
import { administrationRoute } from '@/lib/administration/navigation'
import { WeeztixScannerPanel } from '@/components/crew/weeztix-scanner-panel'
import { isEntranceWorkplace } from '@/lib/weeztix-scanner'
import { requestUiLocale } from '@/lib/server-locale'
import { GOD_ENVIRONMENTS } from '@/lib/god-mode-environments'
import { Suspense, lazy } from 'react'


const StaffRegisterRehearsal=process.env.NEXT_PUBLIC_STAFF_REGISTER_REHEARSAL==='1'&&
 process.env.NEXT_PUBLIC_SUPABASE_URL==='http://127.0.0.1:54321'
 ?lazy(()=>import('./staff-register-rehearsal')):null

const ordinaryRegister=process.env.NEXT_PUBLIC_ORDINARY_STAFF_REGISTER_UI==='1'
const fixtureRegister=process.env.NEXT_PUBLIC_STAFF_REGISTER_UI==='1'
const StaffRegisterLive=ordinaryRegister||fixtureRegister
 ?lazy(()=>import('./staff-register-live')):null

const catalogReadCopy={
  nl:['Standaardwerkposten konden niet worden geladen. Je andere werkplaatsen blijven beschikbaar.','Standaardwerkposten opnieuw laden','Geen standaardwerkposten gevonden.'],
  fr:['Les postes standard n’ont pas pu être chargés. Vos autres postes restent disponibles.','Recharger les postes standard','Aucun poste standard trouvé.'],
  en:['Standard stations could not be loaded. Your other workplaces are still available.','Reload standard stations','No standard stations found.'],
  de:['Standardarbeitsplätze konnten nicht geladen werden. Ihre anderen Arbeitsplätze bleiben verfügbar.','Standardarbeitsplätze neu laden','Keine Standardarbeitsplätze gefunden.'],
} as const

const staffingReadFailureCopy={
  nl:'Niet alle bezettingsgegevens zijn geladen.',
  fr:'Certaines données d’effectif n’ont pas pu être chargées.',
  en:'Some staffing information could not be loaded.',
  de:'Einige Besetzungsdaten konnten nicht geladen werden.',
} as const

type Person={id:string;full_name:string|null;role?:string|null}
function StaffingFields({prefix,minimum=0,target=0,maximum=null}:{prefix:string;minimum?:number;target?:number;maximum?:number|null}){
 return <div className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-3">
  <CatalogNumberField id={prefix+'-minimum'} name="minimum_staff" label="Minimumbezetting" help="Hoeveel mensen er minstens nodig zijn. 0 betekent geen minimum." defaultValue={minimum}/>
  <CatalogNumberField id={prefix+'-target'} name="target_staff" label="Doelbezetting" help="Het gewenste aantal mensen, minstens gelijk aan het minimum." defaultValue={target}/>
  <CatalogNumberField id={prefix+'-maximum'} name="maximum_staff" label="Maximumbezetting" help="Hoogstens dit aantal, niet lager dan het doel. Laat leeg voor geen limiet." defaultValue={maximum??''}/>
 </div>
}

type WorkplaceRecord={
    id:string
    event_id:string
    name:string
    description:string|null
    sort_order:number
    is_active:boolean
    minimum_staff:number
    target_staff:number
    maximum_staff:number|null
    default_shift_start:string|null
    default_shift_end:string|null
    events:{name:string;start_at:string;end_at:string}|null
  }
const managementFields='id,event_id,name,description,sort_order,is_active,minimum_staff,target_staff,maximum_staff,default_shift_start,default_shift_end'

function WorkplaceEditor({workplace,messages}:{workplace:WorkplaceRecord;messages:ReturnType<typeof workplaceMaintenanceCopy>}){
 return <details className="mt-3 rounded-xl border p-3">
   <summary className="cursor-pointer font-semibold">Werkplek bewerken</summary>
   <ConfirmedWriteForm createAction={updateWorkplace} className="mt-3 grid gap-2" keepValues timeoutMs={15000} messages={messages} submitLabel="WIJZIGINGEN OPSLAAN" submitClassName="rounded-lg border px-3 py-2 font-semibold">
     <input type="hidden" name="workplace_id" value={workplace.id}/>
     <label className="grid gap-1 text-sm font-semibold">Werkpleknaam<input name="name" required maxLength={200} defaultValue={workplace.name} className="rounded-lg border bg-background p-2 font-normal"/></label>
     <label className="grid gap-1 text-sm font-semibold">Omschrijving (optioneel)<textarea name="description" maxLength={1000} defaultValue={workplace.description||''} className="rounded-lg border bg-background p-2 font-normal"/></label>
     <input type="hidden" name="sort_order" value={workplace.sort_order}/>
     <div className="grid gap-2 md:grid-cols-2">
       <DateInput name="default_shift_start" label="Standaard startuur" initial={workplace.default_shift_start||undefined} required/>
       <DateInput name="default_shift_end" label="Standaard einduur" initial={workplace.default_shift_end||undefined} required/>
     </div>
     <p className="text-xs text-muted-foreground">Nieuwe personeelsdiensten op deze werkplek nemen deze uren standaard over.</p>
     <StaffingFields prefix={'edit-workplace-'+workplace.id} minimum={workplace.minimum_staff} target={workplace.target_staff} maximum={workplace.maximum_staff}/>
     <label className="flex items-center gap-2 text-sm"><input name="is_active" type="checkbox" defaultChecked={workplace.is_active}/>Actief</label>
   </ConfirmedWriteForm>
 </details>
}



function workplaceScopeUnavailable(locale:keyof typeof ownWorkplaceRetryCopy,own=true){
 return <main className="space-y-3 p-4 md:p-8" data-workplace-own-scope-recovery>
  <p role="status">{own?ownWorkplaceRetryCopy[locale][0]:staffingReadFailureCopy[locale]}</p>
  <a href="" className="inline-flex rounded-lg border px-3 py-2 text-sm font-semibold">{ownWorkplaceRetryCopy[locale][1]}</a>
 </main>
}

export async function WorkplaceWorkspace({searchParams,workspace="crew"}:{searchParams?:Promise<{event?:string;workplace?:string;register?:string}>;workspace?:"crew"|"administration"}){
  const params=searchParams?await searchParams:{}
  const contextHref=(slug:string)=>workspace==="administration"?administrationRoute(slug):"/"+slug
  const locale=await requestUiLocale()
  const maintenanceCopy=workplaceMaintenanceCopy(locale)
  const responsibilityCopy=responsibleAssignmentFormCopy(locale)
  const s=await createClient()
  const current=await getCurrentUser().catch(()=>null)
  if(!current)return workplaceScopeUnavailable(locale)
  const user={id:current.id}
  const requestNow=new Date().toISOString()

  const isAdmin=current.role==='admin'
  const isResponsible=current.role==='responsible_lead'
  const isStaff=current.role==='staff'||current.role==='employee'
  if(!isAdmin&&!isResponsible&&!isStaff)redirect('/')

  let events:Array<{id:string;name:string}>=[]
  let catalogWorkplaces:ReturnType<typeof confirmedWorkplaceCatalog>=null
  let workplaces:WorkplaceRecord[]=[]
  let inactiveWorkplaces:WorkplaceRecord[]=[]
  let inactiveWorkplacesFailed=false
  let assignedCrew:Array<{
    id:string
    full_name:string|null
    event_id:string
    workplace_id:string
    role_name:string
  }>=[]
  let responsibleAssignments:Array<{workplace_id:string;user_id:string}>=[]
  let coverageShifts:Array<{userId:string;workplaceId:string;startsAt:number;endsAt:number}>=[]
  let plannerShifts:WorkplacePlannerShift[]=[]
  const plannerPeopleByEvent=new Map<string,WorkplacePlannerPerson[]>()
  let peopleById=new Map<string,Person>()
  let shiftChangeRequests:ShiftChangeRequestView[]=[]
  let claimableShifts:ClaimableShift[]=[]
  const replacementCandidatesByShift=new Map<string,ShiftReplacementCandidate[]>()
  const swapCandidatesByShift=new Map<string,ShiftSwapCandidate[]>()
  const driverArtistsByEvent=new Map<string,Array<{id:string;name:string}>>()
  let driverArtistsUnavailable=false
  let planningAvailabilityUnavailable=false
  let shiftChangeError=false
  let shiftsLoaded=true
  let responsibleLoaded=true
  const memberReadFailures=new Set<string>()
  let allMembersLoaded=true

  if(isAdmin){
    const [
      {data:eventRows,error:eventRowsError},
      catalogResult,
      {data:workplaceRows,error:workplaceRowsError},
      {data:shiftRows,error:shiftRowsError},
      profileResult,
      {data:responsibleRows,error:responsibleRowsError},
      availabilityResult,
      artistResult,
      inactiveRows,
    ]=await Promise.all([
      observeWorkplacePlanningResult(()=>s.from('events').select('id,name,start_at,end_at').neq('status','archived').order('start_at')),
      withRequestDeadline(3500,signal=>s.from('workplace_catalog').select('id,name').eq('is_active',true)
        .order('sort_order').order('name').retry(false).abortSignal(signal)).catch(()=>null),
      observeWorkplacePlanningResult(()=>s.from('workplaces').select(managementFields).eq('is_active',true).order('sort_order')),
      observeWorkplacePlanningResult(()=>s.from('shifts').select('id,event_id,workplace_id,user_id,role_name,shift_kind,status,response_status,response_reason,confirmed_at,scheduled_start,scheduled_end,overlap_allowed').neq('status','cancelled').neq('response_status','declined').order('scheduled_start')),
      withRequestDeadline(3500,signal=>s.rpc('upt_visible_operational_profiles',undefined,{get:true}).select('id,full_name,role')
        .eq('approved',true).order('full_name').retry(false).abortSignal(signal)).catch(()=>null),
      observeWorkplacePlanningResult(()=>s.from('responsible_assignments').select('workplace_id,user_id')),
      withRequestDeadline(3500,signal=>s.from('event_availability').select('event_id,user_id,response,setup_available,breakdown_available')
        .or('response.eq.can,setup_available.eq.true,breakdown_available.eq.true').retry(false).abortSignal(signal)).catch(()=>null),
      withRequestDeadline(3500,signal=>s.from('event_guestlist_entries').select('id,event_id,name')
        .eq('entry_type','artist').eq('is_active',true).order('name').retry(false).abortSignal(signal)).catch(()=>null),
      withRequestDeadline(3500,signal=>s.from('workplaces').select(`${managementFields},events!inner(status)`)
        .eq('is_active',false).neq('events.status','archived').order('sort_order').order('id')
        .retry(false).abortSignal(signal)).catch(()=>null),
    ])
    if(eventRowsError||workplaceRowsError||!Array.isArray(eventRows)||!Array.isArray(workplaceRows))
      return workplaceScopeUnavailable(locale,false)
    events=(eventRows||[]).map(event=>({id:event.id,name:event.name}))
    catalogWorkplaces=confirmedWorkplaceCatalog(catalogResult)
    const adminEventById=new Map((eventRows||[]).map(event=>[event.id,{name:event.name,start_at:event.start_at,end_at:event.end_at}]))
    workplaces=(workplaceRows||[]).map(workplace=>({...workplace,events:adminEventById.get(workplace.event_id)||null}))
    const confirmedInactive=confirmedInactiveWorkplaces(inactiveRows,adminEventById)
    inactiveWorkplacesFailed=confirmedInactive===null
    inactiveWorkplaces=confirmedInactive||[]
    const verifiedShifts=confirmedPlanningShifts(shiftRows,shiftRowsError)
    shiftsLoaded=verifiedShifts!==null
    const verifiedResponsible=confirmedPlanningResponsibilities(responsibleRows,responsibleRowsError)
    const verifiedMembers=confirmedOperationalProfiles(profileResult)
    responsibleLoaded=verifiedResponsible!==null
    allMembersLoaded=verifiedMembers!==null
    peopleById=new Map((verifiedMembers||[]).map(person=>[person.id,person]))
    responsibleAssignments=verifiedResponsible||[]
    coverageShifts=(verifiedShifts||[]).filter(shift=>shift.status!=='cancelled'&&shift.response_status!=='declined').map(shift=>({userId:shift.user_id,workplaceId:shift.workplace_id,startsAt:Date.parse(shift.scheduled_start),endsAt:Date.parse(shift.scheduled_end)}))
    plannerShifts=(verifiedShifts||[]).map(shift=>({
      id:shift.id,
      workplaceId:shift.workplace_id,
      userId:shift.user_id,
      roleName:shift.role_name,
      shiftKind:shift.shift_kind==='setup'?'setup':shift.shift_kind==='breakdown'?'breakdown':'event',
      scheduledStart:shift.scheduled_start,
      scheduledEnd:shift.scheduled_end,
      status:shift.status||'scheduled',
      responseStatus:shift.response_status||'pending',
      responseReason:shift.response_reason||null,
      confirmedAt:shift.confirmed_at||null,
      overlapAllowed:Boolean(shift.overlap_allowed),
    }))
    const artistRows=artistResult?.data
    driverArtistsUnavailable=!artistResult||Boolean(artistResult.error)||!Array.isArray(artistRows)||
      artistRows.some(artist=>!artist||typeof artist.id!=='string'||!artist.id||typeof artist.event_id!=='string'||
        !artist.event_id||typeof artist.name!=='string'||!artist.name.trim())
    if(!driverArtistsUnavailable&&artistRows)for(const artist of artistRows){
      const current=driverArtistsByEvent.get(artist.event_id)||[]
      if(!current.some(entry=>entry.id===artist.id))current.push({id:artist.id,name:artist.name})
      driverArtistsByEvent.set(artist.event_id,current)
    }
    const availabilityRows=confirmedPlanningAvailability(availabilityResult)
    planningAvailabilityUnavailable=availabilityRows===null
    for(const availability of availabilityRows||[]){
      const person=peopleById.get(availability.user_id)
      if(!person)continue
      const current=plannerPeopleByEvent.get(availability.event_id)||[]
      current.push({
        id:availability.user_id,
        fullName:person.full_name||'Naam ontbreekt',
        eventAvailable:availability.response==='can',
        setupAvailable:Boolean(availability.setup_available),
        breakdownAvailable:Boolean(availability.breakdown_available),
      })
      plannerPeopleByEvent.set(availability.event_id,current)
    }
    const seen=new Set<string>()
    assignedCrew=(verifiedShifts||[]).flatMap(shift=>{
      const person=peopleById.get(shift.user_id)
      const key=`${shift.workplace_id}:${shift.user_id}`
      if(!person||seen.has(key))return []
      seen.add(key)
      return [{
        id:shift.user_id,
        full_name:person.full_name,
        event_id:shift.event_id,
        workplace_id:shift.workplace_id,
        role_name:shift.role_name,
      }]
    })
  }else{
    const loadOwnAssignments=()=>observeOwnWorkplaceAssignments(
      signal=>s.from('shifts').select('event_id,workplace_id,scheduled_start,scheduled_end')
        .eq('user_id',user.id).neq('status','cancelled').neq('response_status','declined').retry(false).abortSignal(signal),
      signal=>s.from('responsible_assignments').select('event_id,workplace_id')
        .eq('user_id',user.id).retry(false).abortSignal(signal),
    )
    let ownScope=await loadOwnAssignments()
    // Recheck only a confirmed empty observation for a responsible lead.
    if(isResponsible&&ownScope&&!ownScope.ownShifts.length&&!ownScope.ownResponsible.length)
      ownScope=await loadOwnAssignments()
    if(!ownScope)return workplaceScopeUnavailable(locale)
    const {ownShifts,ownResponsible}=ownScope
    const workplaceIds=[...new Set([
      ...(ownShifts||[]).map(row=>row.workplace_id),
      ...(ownResponsible||[]).map(row=>row.workplace_id),
    ])]
    const eventIds=[...new Set([
      ...(ownShifts||[]).map(row=>row.event_id),
      ...(ownResponsible||[]).map(row=>row.event_id),
    ])]
    if(!eventIds.length||!workplaceIds.length){
      if(isResponsible)return <main className="space-y-3 p-4 md:p-8">
        <h1 className="text-3xl font-black">Werkplaatsen & shifts</h1>
        <p className="text-muted-foreground">Geen toegewezen werkplekken beschikbaar.</p>
      </main>
      redirect('/events')
    }

    const [{data:eventRows,error:eventRowsError},{data:workplaceRows,error:workplaceRowsError}]=await Promise.all([
      observeWorkplacePlanningResult(()=>s.from('events').select('id,name,start_at,end_at').in('id',eventIds).neq('status','archived').order('start_at')),
      observeWorkplacePlanningResult(()=>s.from('workplaces').select('id,event_id,name,description,sort_order,is_active,minimum_staff,target_staff,maximum_staff,default_shift_start,default_shift_end').in('id',workplaceIds).order('sort_order')),
    ])
    if(eventRowsError||workplaceRowsError||!Array.isArray(eventRows)||!Array.isArray(workplaceRows))
      return workplaceScopeUnavailable(locale,false)
    const nowMs=Date.parse(requestNow)
    const futureShiftEventIds=new Set((ownShifts||[]).filter(shift=>Date.parse(shift.scheduled_end)>=nowMs).map(shift=>shift.event_id))
    const responsibleEventIds=new Set((ownResponsible||[]).map(row=>row.event_id))
    const visibleEventRows=(eventRows||[]).filter(event=>
      Date.parse(event.end_at)>=nowMs
      || futureShiftEventIds.has(event.id)
      || (responsibleEventIds.has(event.id)&&Date.parse(event.end_at)+3*24*60*60*1000>=nowMs)
    )
    events=visibleEventRows.map(event=>({id:event.id,name:event.name}))
    const assignedEventById=new Map(visibleEventRows.map(event=>[event.id,{name:event.name,start_at:event.start_at,end_at:event.end_at}]))
    workplaces=(workplaceRows||[]).filter(workplace=>assignedEventById.has(workplace.event_id)).map(workplace=>({...workplace,events:assignedEventById.get(workplace.event_id)||null}))
    if(!events.length||!workplaces.length){
      if(isResponsible)return <main className="space-y-3 p-4 md:p-8">
        <h1 className="text-3xl font-black">Werkplaatsen & shifts</h1>
        <p className="text-muted-foreground">Geen toegewezen werkplekken beschikbaar.</p>
      </main>
      redirect('/events')
    }

    if(isResponsible){
      const [{data:shiftRows,error:shiftRowsError},{data:responsibleRows,error:responsibleRowsError}]=await Promise.all([
        observeWorkplacePlanningResult(()=>s.from('shifts').select('id,event_id,workplace_id,user_id,role_name,shift_kind,status,response_status,response_reason,confirmed_at,scheduled_start,scheduled_end,overlap_allowed').in('workplace_id',workplaceIds).neq('status','cancelled').neq('response_status','declined').order('scheduled_start')),
        observeWorkplacePlanningResult(()=>s.from('responsible_assignments').select('event_id,workplace_id,user_id').in('workplace_id',workplaceIds)),
      ])
      const verifiedShifts=confirmedPlanningShifts(shiftRows,shiftRowsError)
      shiftsLoaded=verifiedShifts!==null
      const verifiedResponsible=confirmedPlanningResponsibilities(responsibleRows,responsibleRowsError)
      responsibleLoaded=verifiedResponsible!==null
      const memberResults=await Promise.all(workplaces.map(async workplace=>({
        workplaceId:workplace.id,
        data:await observeResponsibleWorkplaceMembers(signal=>requestQueryOnce(
          s.rpc('upt_responsible_event_members',{p_event:workplace.event_id,p_workplace:workplace.id}),signal,
        )),
      })))
      const people=new Map<string,Person>()
      for(const result of memberResults){
        if(!result.data){
          memberReadFailures.add(result.workplaceId)
          continue
        }
        for(const person of result.data){
          const id=person.id.toLowerCase()
          people.set(id,{id,full_name:person.full_name,role:null})
        }
      }
      peopleById=people
      responsibleAssignments=(verifiedResponsible||[]).map(row=>({workplace_id:row.workplace_id,user_id:row.user_id}))
      coverageShifts=(verifiedShifts||[]).filter(shift=>shift.response_status!=='declined').map(shift=>({userId:shift.user_id,workplaceId:shift.workplace_id,startsAt:Date.parse(shift.scheduled_start),endsAt:Date.parse(shift.scheduled_end)}))
      plannerShifts=(verifiedShifts||[]).map(shift=>({
        id:shift.id,
        workplaceId:shift.workplace_id,
        userId:shift.user_id,
        roleName:shift.role_name,
        shiftKind:shift.shift_kind==='setup'?'setup':shift.shift_kind==='breakdown'?'breakdown':'event',
        scheduledStart:shift.scheduled_start,
        scheduledEnd:shift.scheduled_end,
        status:shift.status,
        responseStatus:shift.response_status||'pending',
        responseReason:shift.response_reason||null,
        confirmedAt:shift.confirmed_at||null,
        overlapAllowed:Boolean(shift.overlap_allowed),
      }))
      const seen=new Set<string>()
      assignedCrew=(verifiedShifts||[]).flatMap(shift=>{
        const person=peopleById.get(shift.user_id)
        const key=`${shift.workplace_id}:${shift.user_id}`
        if(!person||seen.has(key))return []
        seen.add(key)
        return [{
          id:shift.user_id,
          full_name:person.full_name,
          event_id:shift.event_id,
          workplace_id:shift.workplace_id,
          role_name:shift.role_name,
        }]
      })
    }
    if(isStaff){
      const [{data:shiftRows,error:shiftRowsError},{data:profileRow}]=await Promise.all([
        observeWorkplacePlanningResult(()=>s.from('shifts').select('id,event_id,workplace_id,user_id,role_name,shift_kind,status,response_status,response_reason,confirmed_at,scheduled_start,scheduled_end,overlap_allowed').eq('user_id',user.id).in('workplace_id',workplaceIds).neq('status','cancelled').order('scheduled_start')),
        observeWorkplacePlanningResult(()=>s.rpc('upt_visible_operational_profiles',undefined,{get:true}).select('id,full_name,role').eq('id',user.id).single()),
      ])
      const verifiedShifts=confirmedPlanningShifts(shiftRows,shiftRowsError,user.id)
      shiftsLoaded=verifiedShifts!==null
      if(profileRow)peopleById=new Map([[profileRow.id,profileRow]])
      plannerShifts=(verifiedShifts||[]).map(shift=>({
        id:shift.id,
        workplaceId:shift.workplace_id,
        userId:shift.user_id,
        roleName:shift.role_name,
        shiftKind:shift.shift_kind==='setup'?'setup':shift.shift_kind==='breakdown'?'breakdown':'event',
        scheduledStart:shift.scheduled_start,
        scheduledEnd:shift.scheduled_end,
        status:shift.status||'scheduled',
        responseStatus:shift.response_status||'pending',
        responseReason:shift.response_reason||null,
        confirmedAt:shift.confirmed_at||null,
        overlapAllowed:Boolean(shift.overlap_allowed),
      }))
      coverageShifts=(verifiedShifts||[]).filter(shift=>shift.response_status!=='declined').map(shift=>({
        userId:shift.user_id,
        workplaceId:shift.workplace_id,
        startsAt:Date.parse(shift.scheduled_start),
        endsAt:Date.parse(shift.scheduled_end),
      }))
      assignedCrew=(verifiedShifts||[]).map(shift=>({
        id:shift.user_id,
        full_name:profileRow?.full_name||'Personeelslid',
        event_id:shift.event_id,
        workplace_id:shift.workplace_id,
        role_name:shift.role_name,
      }))
    }
  }

  const {requestRows:shiftChangeRows,claimRows:claimableRows}=await observeShiftChangeLists(
    signal=>requestQueryOnce(s.rpc('upt_shift_change_requests'),signal),
    signal=>isAdmin?Promise.resolve({data:[],error:null}):requestQueryOnce(s.rpc('upt_claimable_shifts'),signal),
  )
  shiftChangeError=shiftChangeRows===null||claimableRows===null
  shiftChangeRequests=(shiftChangeRows||[]).map(row=>({
    id:row.id,
    type:row.type==='swap'?'swap':row.type==='claim-open-shift'?'claim-open-shift':'replacement',
    shiftId:row.shift_id,
    targetShiftId:row.target_shift_id||null,
    requesterId:row.requester_id,
    requesterName:row.requester_name||'Personeelslid',
    replacementUserId:row.replacement_user_id||null,
    replacementName:row.replacement_name||null,
    status:row.status==='approved'?'approved':row.status==='rejected'?'rejected':row.status==='cancelled'?'cancelled':'pending',
    replacementResponse:row.replacement_response==='accepted'?'accepted':row.replacement_response==='declined'?'declined':row.replacement_response==='not-required'?'not-required':'pending',
    reason:row.reason,
    decisionReason:row.decision_reason||null,
    sourceScheduledStart:row.source_scheduled_start,
    sourceScheduledEnd:row.source_scheduled_end,
    sourceRoleName:row.source_role_name,
    sourceWorkplaceName:row.source_workplace_name,
    targetScheduledStart:row.target_scheduled_start||null,
    targetScheduledEnd:row.target_scheduled_end||null,
    targetRoleName:row.target_role_name||null,
    targetWorkplaceName:row.target_workplace_name||null,
    isStale:row.is_stale,
  }))
  claimableShifts=(claimableRows||[]).map(row=>({
    shiftId:row.shift_id,
    eventName:row.event_name,
    workplaceName:row.workplace_name,
    roleName:row.role_name,
    shiftKind:row.shift_kind,
    scheduledStart:row.scheduled_start,
    scheduledEnd:row.scheduled_end,
  }))

  if(!isAdmin&&shiftChangeRows!==null){
    // A verified request list is required before offering a new request. Both
    // server reads accept future own shifts only. Keep the roster
    // history, but don't fetch offers that the server would never return.
    const visibleWorkplaces=new Set(workplaces.map(workplace=>workplace.id))
    const now=Date.parse(requestNow)
    const ownCandidateShifts=plannerShifts.filter(shift=>
      shift.userId===user.id&&shift.status!=='cancelled'&&shift.responseStatus!=='declined'&&
      visibleWorkplaces.has(shift.workplaceId)&&Date.parse(shift.scheduledStart)>now
    )
    const candidateResults=await Promise.all(ownCandidateShifts.map(async shift=>({
      shiftId:shift.id,
      ...await observeShiftCandidates(shift.id,user.id,
        signal=>s.rpc('upt_shift_change_candidates',{p_shift:shift.id}).retry(false).abortSignal(signal),
        signal=>s.rpc('upt_swap_candidates',{p_shift:shift.id}).retry(false).abortSignal(signal)),
    })))
    for(const result of candidateResults){
      if(result.replacementRows===null||result.swapRows===null)shiftChangeError=true
      if(result.replacementRows)replacementCandidatesByShift.set(result.shiftId,result.replacementRows.map(row=>({
        userId:row.user_id,
        fullName:row.full_name||'Personeelslid',
      })))
      if(result.swapRows)swapCandidatesByShift.set(result.shiftId,result.swapRows.map(row=>({
        targetShiftId:row.target_shift_id,
        userId:row.user_id,
        fullName:row.full_name||'Personeelslid',
        workplaceName:row.workplace_name,
        roleName:row.role_name,
        scheduledStart:row.scheduled_start,
        scheduledEnd:row.scheduled_end,
      })))
    }
  }

  const staffingReadIncomplete=!shiftsLoaded||!responsibleLoaded||!allMembersLoaded||memberReadFailures.size>0
  const responsibleKeys=new Set(responsibleAssignments.map(row=>`${row.workplace_id}:${row.user_id}`))
  const displayWorkplaces=[...workplaces].sort((a,b)=>{
    const aSelected=(params.workplace&&a.id===params.workplace)||(params.event&&a.event_id===params.event)
    const bSelected=(params.workplace&&b.id===params.workplace)||(params.event&&b.event_id===params.event)
    return Number(bSelected)-Number(aSelected)||a.sort_order-b.sort_order||a.name.localeCompare(b.name,'nl')
  })

  // The actual crew route can host the controlled rehearsal only on a
  // disposable build. Selected context is the signed RLS-filtered card,
  // never an arbitrary URL or a management portal in an alternate role.
  const rehearsal=StaffRegisterRehearsal&&workspace==='crew'&&params.register==='rehearsal'&&isStaff&&!current.realIsAdmin&&!current.isOwner&&
    displayWorkplaces.find(post=>post.is_active&&post.id===params.workplace&&post.event_id===params.event)

  // The disabled test route stays separate from ordinary configured events.
  const registerCards=StaffRegisterLive&&workspace==='crew'&&params.register!=='rehearsal'&&
    current.realRole==='staff'&&current.role==='staff'&&current.approved===true&&current.account_blocked===false&&current.isOwner===false
    ?displayWorkplaces.filter(post=>post.is_active&&post.events&&(ordinaryRegister
      ?!post.events.name.startsWith('UPT-QA-REGISTER-')&&Date.parse(post.events.start_at)<=Date.parse(requestNow)
      :post.events.name==='UPT-QA-REGISTER-'+post.event_id)&&
      (params.event===undefined||params.event===post.event_id)&&(params.workplace===undefined||params.workplace===post.id))
      .map(post=>({eventId:post.event_id,workplaceId:post.id})):[]
  return <main id="werkplaatsbeheer" className="scroll-mt-24 space-y-5 p-4 md:p-8">
    <div>
      <h1 className="text-3xl font-black">Werkplaatsen & shifts</h1>
      {isAdmin
        ? <p className="text-sm text-muted-foreground">Plan werkplaatsen, verantwoordelijken, personeel en shifturen in één workflow. Vanuit elke werkplek open je direct Inventaris, Inkom & Guestlist, Taken en Briefing met dezelfde context.</p>
        : isResponsible
          ? <p className="text-sm text-muted-foreground">Bekijk je werkplekken, team en gekoppelde diensten/uren in één overzicht. Werkplekken aanmaken of verwijderen blijft voor admin.</p>
          : <p className="text-sm text-muted-foreground">Bekijk je toegewezen werkplek, shifturen en bevestig of weiger je dienst vanuit hetzelfde scherm.</p>}
    </div>

    {StaffRegisterLive&&registerCards.length>0&&<Suspense fallback={null}><StaffRegisterLive
      actorId={user.id} cards={registerCards} locale={locale} ordinary={ordinaryRegister}
      environment={ordinaryRegister&&process.env.NEXT_PUBLIC_SUPABASE_URL===GOD_ENVIRONMENTS.production.supabaseUrl?'production':'main'}/></Suspense>}
    {StaffRegisterRehearsal&&rehearsal&&<Suspense fallback={null}><StaffRegisterRehearsal
      key={[user.id,rehearsal.event_id,rehearsal.id].join(':')} actorId={user.id} eventId={rehearsal.event_id}
      workplaceId={rehearsal.id} locale={locale}/></Suspense>}
    {staffingReadIncomplete&&<div data-workplace-staffing-load-failure data-no-translate className="space-y-2 rounded-xl border border-amber-500/40 bg-amber-500/5 p-4">
      <p role="status" className="text-sm font-bold text-amber-700">{staffingReadFailureCopy[locale]}</p>
      <a href="" className="inline-flex rounded-lg border px-3 py-2 text-sm font-semibold">{shiftChangeCopy[locale].retryLoad}</a>
    </div>}
    {shiftChangeError&&<div data-shift-change-load-failure data-no-translate className="space-y-2 rounded-xl border border-amber-500/40 bg-amber-500/5 p-4">
      <p className="text-sm font-bold text-amber-700">{shiftChangeCopy[locale].warning}</p>
      <p role="status" className="text-sm text-muted-foreground">{shiftChangeCopy[locale].warningText}</p>
      <a href="" className="inline-flex rounded-lg border px-3 py-2 text-sm font-semibold">{shiftChangeCopy[locale].retryLoad}</a>
    </div>}
    <ShiftChangeCenter
      locale={locale}
      userId={user.id}
      isAdmin={isAdmin}
      requests={shiftChangeRequests}
      claimableShifts={claimableShifts}
    />

    {isAdmin&&<AdminOnly>
      <section className="space-y-3 rounded-2xl border border-violet-500/30 p-4">
        <div>
          <h2 className="text-xl font-black">Standaardwerkposten</h2>
          <p className="text-sm text-muted-foreground">Deze werkposten worden automatisch vooraf aangemaakt voor elk evenement. Daarnaast kun je onbeperkt eigen werkplaatsen toevoegen buiten deze standaardlijst.</p>
        </div>
        {catalogWorkplaces===null?<div data-workplace-catalog-unavailable data-no-translate className="space-y-2 rounded-lg border border-amber-500/40 p-3 text-sm">
          <p role="status">{catalogReadCopy[locale][0]}</p>
          <a href="" className="inline-flex rounded-lg border px-3 py-2 font-semibold">{catalogReadCopy[locale][1]}</a>
        </div>:catalogWorkplaces.length===0?<p data-no-translate className="text-sm text-muted-foreground">{catalogReadCopy[locale][2]}</p>:
        <div className="flex flex-wrap gap-2">
          {catalogWorkplaces.map(workplace=><span key={workplace.id} className="rounded-full border px-3 py-2 text-sm font-semibold">{workplace.name}</span>)}
        </div>}
      </section>

      <details className="rounded-2xl border p-4">
        <summary className="cursor-pointer font-semibold">Eigen / extra werkplek toevoegen</summary>
      <ConfirmedWriteForm createAction={addWorkplace} timeoutMs={15000} messages={maintenanceCopy} submitClassName="rounded-lg bg-violet-600 px-4 py-3 font-bold md:col-span-2" submitLabel="EXTRA WERKPLEK TOEVOEGEN" className="mt-3 grid gap-2 md:grid-cols-2">
        <label className="grid gap-1 text-sm font-semibold">Evenement<select name="event_id" required className="rounded-lg border bg-background p-3 font-normal">
          <option value="">Evenement…</option>
          {events.map(event=><option key={event.id} value={event.id}>{event.name}</option>)}
        </select></label>
        <label className="grid gap-1 text-sm font-semibold">Werkpleknaam<input name="name" required maxLength={200} className="rounded-lg border bg-background p-3 font-normal"/></label>
        <label className="grid gap-1 text-sm font-semibold">Omschrijving (optioneel)<input name="description" maxLength={1000} placeholder="Korte uitleg over deze werkplek" className="rounded-lg border bg-background p-3 font-normal"/><span className="text-xs font-normal text-muted-foreground">Beschrijf wat deze werkplek doet of waarvoor ze wordt gebruikt.</span></label>
        <details className="rounded-xl border p-3 md:col-span-2">
          <summary className="cursor-pointer font-semibold">Bezettingsregels (optioneel)</summary>
          <StaffingFields prefix="new-workplace"/>
          <p className="mt-2 text-xs text-muted-foreground">Minimum en doel gelden voor de evenementuren. Maximum wordt ook server-side afgedwongen bij nieuwe of gewijzigde diensten.</p>
        </details>
        <div className="md:col-span-2">
          <p className="mb-2 text-sm font-semibold">Standaard werkuren voor deze werkplek</p>
          <div className="grid gap-2 md:grid-cols-2">
            <DateInput name="default_shift_start" label="Standaard startuur" required/>
            <DateInput name="default_shift_end" label="Standaard einduur" required/>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">Deze uren worden automatisch voorgesteld wanneer je personeel aan deze werkplek koppelt.</p>
        </div>
      </ConfirmedWriteForm>
      </details>
    </AdminOnly>}

    <div className="grid gap-3 md:grid-cols-2">
      {displayWorkplaces.map(workplace=>{
        const membersLoaded=allMembersLoaded&&!memberReadFailures.has(workplace.id)
        const crew=assignedCrew.filter(person=>person.workplace_id===workplace.id)
        const responsiblePeople=responsibleAssignments
          .filter(row=>row.workplace_id===workplace.id)
          .map(row=>peopleById.get(row.user_id))
          .filter((person):person is Person=>Boolean(person))
        const workplaceCoverageShifts=coverageShifts.filter(shift=>shift.workplaceId===workplace.id)
        const responsibilityCoverageLoaded=shiftsLoaded&&responsibleLoaded
        const coverageGaps=responsibilityCoverageLoaded?responsibleCoverageGaps(
          workplace.id,
          workplaceCoverageShifts,
          responsibleAssignments.map(row=>({userId:row.user_id,workplaceId:row.workplace_id})),
        ):[]
        const capacity={
          workplaceId:workplace.id,
          minimumStaff:workplace.minimum_staff,
          targetStaff:workplace.target_staff,
          maximumStaff:workplace.maximum_staff,
        }
        const staffingCoverage=workplace.events
          ? coverageWindows({
              workplaceId:workplace.id,
              startsAt:Date.parse(workplace.events.start_at),
              endsAt:Date.parse(workplace.events.end_at),
              requiredStaff:workplace.minimum_staff,
            },workplaceCoverageShifts)
          : []
        const staffingConfigured=workplace.minimum_staff>0||workplace.target_staff>0||workplace.maximum_staff!==null
        const staffingStates=staffingCoverage.map(window=>workplaceStaffingState(capacity,window.assignedStaff))
        const staffingState=staffingStates.includes('understaffed')
          ? 'understaffed'
          : staffingStates.includes('overstaffed')
            ? 'overstaffed'
            : 'target'
        const staffingGaps=staffingCoverage.filter(window=>window.shortfall>0)
        const overCapacity=workplace.maximum_staff===null
          ? []
          : staffingCoverage.filter(window=>window.assignedStaff>workplace.maximum_staff!)
        const targetNeed=staffingCoverage.reduce(
          (maximum,window)=>Math.max(maximum,staffNeededForTarget(capacity,window.assignedStaff)),
          0,
        )
        const selected=params.workplace===workplace.id||(Boolean(params.event)&&params.event===workplace.event_id)
        return <article id={'workplace-'+workplace.id} key={workplace.id} className={'rounded-2xl border p-4 '+(selected?'border-violet-500/70 ring-1 ring-violet-500/20':'')}>
          <div className="flex items-start justify-between gap-3">
            <div>
              <b data-workplace-name data-no-translate>{workplace.name}</b>
              <p className="text-sm text-muted-foreground">{workplace.events?.name}</p>
              <p className="mt-1 text-sm text-muted-foreground">{workplace.description||'Geen omschrijving toegevoegd.'}</p>
            </div>
            <span className="rounded-full border px-2 py-1 text-xs">{workplace.is_active?'ACTIEF':'INACTIEF'}</span>
          </div>

          {isAdmin&&<AdminOnly>
            <WorkplaceEditor workplace={workplace} messages={maintenanceCopy}/>
          </AdminOnly>}

          {isAdmin&&<div className="mt-3 space-y-2"><p className="text-xs font-semibold text-muted-foreground">Werkplekmodules — context blijft automatisch behouden.</p><div className="flex flex-wrap gap-2">
            <ContextLink href={contextHref("inventory")} context={{eventId:workplace.event_id,workplaceId:workplace.id,focus:'inventory'}} className="rounded-lg border px-3 py-2 text-xs font-bold" title="Beheer materiaal, voorraad, ontbrekende en beschadigde items voor deze werkplek.">Inventaris</ContextLink>
            {/^(inkom|entrance)(\s*&\s*(guestlist|guest list))?$|^(guestlist|guest list)$/i.test(workplace.name.trim())&&<ContextLink href={contextHref("guestlist")} context={{eventId:workplace.event_id,workplaceId:workplace.id,focus:'guestlist'}} className="rounded-lg border px-3 py-2 text-xs font-bold" title="Open de guestlist, voeg gasten of artiesten toe en importeer een bestand.">Guestlist maken & beheren</ContextLink>}
            {/bar|toog|counter|comptoir|theke|merch|token|jeton/i.test(workplace.name)&&<ContextLink href={contextHref("sales")} context={{eventId:workplace.event_id,workplaceId:workplace.id,focus:'sales'}} className="rounded-lg border px-3 py-2 text-xs font-bold" title="Voer de prijslijst in of upload ze en open de verkoop voor deze werkplek.">Prijslijst & Sales</ContextLink>}
            <ContextLink href={contextHref("tasks")} context={{eventId:workplace.event_id,workplaceId:workplace.id,focus:'tasks'}} className="rounded-lg border px-3 py-2 text-xs font-bold" title="Open taken in de context van deze werkplek.">Taken</ContextLink>
            <ContextLink href={contextHref("briefings")} context={{eventId:workplace.event_id,workplaceId:workplace.id,focus:'briefing'}} className="rounded-lg border px-3 py-2 text-xs font-bold" title="Open briefing en checklists voor deze werkplek.">Briefing</ContextLink>
          </div></div>}

          {isEntranceWorkplace(workplace.name)&&<WeeztixScannerPanel eventName={workplace.events?.name||''} eventId={workplace.event_id} workplaceId={workplace.id} canManage={isAdmin||isResponsible} initialLocale={locale}/>}

          <div className="mt-3 space-y-3">
            {shiftsLoaded&&<WorkplaceShiftPlanner
              locale={locale}
              workplaceId={workplace.id}
              eventId={workplace.event_id}
              isAdmin={isAdmin}
              currentUserId={user.id}
              requestNow={requestNow}
              defaultStart={workplace.default_shift_start||workplace.events?.start_at||undefined}
              defaultEnd={workplace.default_shift_end||workplace.events?.end_at||undefined}
              workplaceName={workplace.name}
              people={isAdmin?plannerPeopleByEvent.get(workplace.event_id)||[]:[...peopleById.values()].map(person=>({id:person.id,fullName:person.full_name||'Naam ontbreekt',eventAvailable:true,setupAvailable:true,breakdownAvailable:true}))}
              shifts={plannerShifts.filter(shift=>shift.workplaceId===workplace.id)}
              replacementCandidatesByShift={replacementCandidatesByShift}
              swapCandidatesByShift={swapCandidatesByShift}
              openRequestShiftIds={shiftChangeRequests.filter(row=>row.status==='pending'&&row.requesterId===user.id).map(row=>row.shiftId)}
              driverArtists={driverArtistsByEvent.get(workplace.event_id)||[]}
              driverArtistsUnavailable={driverArtistsUnavailable}
              availabilityUnavailable={planningAvailabilityUnavailable}
              staffIdentityUnavailable={isAdmin&&!membersLoaded}
              assignedNames={isAdmin?new Map(crew.map(person=>[person.id,person.full_name||'Naam ontbreekt'])):undefined}
            />}
            {shiftsLoaded&&staffingConfigured&&<section data-workplace-capacity className="rounded-xl border p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-semibold">Bezettingsplanning</p>
                  <p className="text-xs text-muted-foreground">Min. {workplace.minimum_staff} · doel {workplace.target_staff} · max. {workplace.maximum_staff??'geen limiet'}</p>
                </div>
                <span className={`rounded-full border px-2 py-1 text-xs font-bold ${staffingState==='understaffed'?'border-amber-500/50 text-amber-600':staffingState==='overstaffed'?'border-red-500/50 text-red-600':'border-emerald-500/50 text-emerald-600'}`}>
                  {staffingState==='understaffed'?'ONDERBEZET':staffingState==='overstaffed'?'OVERBEZET':'CAPACITEIT OK'}
                </span>
              </div>
              {targetNeed>0&&<p className="mt-2 text-xs text-muted-foreground">Tot {targetNeed} extra medewerker(s) nodig om het doel tijdens alle evenementuren te halen.</p>}
              {staffingGaps.length>0&&<div className="mt-2 space-y-1 rounded-lg border border-amber-500/30 bg-amber-500/5 p-2 text-xs text-muted-foreground">
                <p className="font-semibold text-amber-700">Onderbezetting tijdens deze uren</p>
                {staffingGaps.slice(0,3).map(gap=><p key={`staff:${gap.startsAt}:${gap.endsAt}`}>{operationalClock(gap.startsAt,locale)} → {operationalClock(gap.endsAt,locale)} · {gap.assignedStaff}/{workplace.minimum_staff}</p>)}
                {staffingGaps.length>3&&<p>+ {staffingGaps.length-3} extra onderbezette periode(s)</p>}
              </div>}
              {overCapacity.length>0&&<p className="mt-2 text-xs font-semibold text-red-600">{overCapacity.length} periode(s) overschrijden de ingestelde maximumbezetting.</p>}
            </section>}
            <section className="rounded-xl border p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold">Verantwoordelijke</p>
                {responsibilityCoverageLoaded&&workplaceCoverageShifts.length>0&&<span data-workplace-responsible-coverage className={`rounded-full border px-2 py-1 text-xs font-bold ${coverageGaps.length?'border-amber-500/50 text-amber-600':'border-emerald-500/50 text-emerald-600'}`}>
                  {coverageGaps.length?`${coverageGaps.length} DEKKINGSGAT${coverageGaps.length===1?'':'EN'}`:'DEKKING OK'}
                </span>}
              </div>
              {coverageGaps.length>0&&<div className="mt-2 space-y-1 rounded-lg border border-amber-500/30 bg-amber-500/5 p-2 text-xs text-muted-foreground">
                <p className="font-semibold text-amber-700">Geen verantwoordelijke dekking tijdens deze uren</p>
                {coverageGaps.slice(0,3).map(gap=><p key={`${gap.startsAt}:${gap.endsAt}`}>{operationalClock(gap.startsAt,locale)} → {operationalClock(gap.endsAt,locale)}</p>)}
                {coverageGaps.length>3&&<p>+ {coverageGaps.length-3} extra dekkingsgat(en)</p>}
              </div>}
              {responsibleLoaded&&membersLoaded&&(responsiblePeople.length
                ? <div className="mt-2 space-y-2">{responsiblePeople.map(person=>
                    <div key={person.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-violet-500/30 p-2">
                      <span className="font-semibold">
                        {person.full_name||'Naam ontbreekt'}{person.id===user.id?' (jij)':''}
                      </span>
                      {isAdmin&&person.role==='responsible_lead'&&<AdminOnly>
                        <ConfirmedWriteForm createAction={demoteResponsibleToStaff} messages={responsibilityCopy} submitLabel="PERSONEEL MAKEN" submitClassName="rounded-lg border px-3 py-2 text-xs font-bold">
                          <input type="hidden" name="workplace_id" value={workplace.id}/>
                          <input type="hidden" name="user_id" value={person.id}/>
                          </ConfirmedWriteForm>
                      </AdminOnly>}
                    </div>
                  )}</div>
                : <p data-workplace-no-responsible className="mt-2 text-sm text-muted-foreground">Nog geen verantwoordelijke toegewezen.</p>)}
            </section>

            <section className="rounded-xl border p-3">
              <p className="font-semibold">Personeel op deze werkplek</p>
              {shiftsLoaded&&membersLoaded&&(crew.length
                ? <div className="mt-2 space-y-2">{crew.map(person=>{
                    const responsible=responsibleKeys.has(`${workplace.id}:${person.id}`)
                    return <div key={person.id} className="flex items-center justify-between gap-3 rounded-lg border p-2">
                      <div className="min-w-0">
                        <p className="truncate font-medium">{person.full_name||'Naam ontbreekt'}{person.id===user.id?' (jij)':''}</p>
                        <p className="text-xs text-muted-foreground">{person.role_name}</p>
                      </div>
                      {responsible&&<span className="rounded-full border border-violet-500/50 px-2 py-1 text-xs font-bold">VERANTWOORDELIJKE</span>}
                    </div>
                  })}</div>
                : <p data-workplace-no-crew className="mt-2 text-sm text-muted-foreground">Nog niemand ingepland op deze werkplek.</p>)}
            </section>

            {isAdmin&&shiftsLoaded&&membersLoaded&&responsibleLoaded&&crew.length>0&&<AdminOnly><ConfirmedWriteForm createAction={assignResponsible} messages={responsibilityCopy} className="flex flex-col gap-2 sm:flex-row" submitLabel="VERANTWOORDELIJKHEID TOEWIJZEN" submitClassName="rounded-lg border px-3 py-2 font-semibold">
              <input type="hidden" name="workplace_id" value={workplace.id}/>
              <select name="user_id" required className="min-w-0 flex-1 rounded-lg border bg-background p-2">
                <option value="">Kies toegewezen persoon…</option>
                {crew.map(person=>{
                  const responsible=responsibleKeys.has(`${workplace.id}:${person.id}`)
                  return <option key={person.id} value={person.id} disabled={responsible}>
                    {person.full_name||'Naam ontbreekt'}{person.id===user.id?' (jij)':''}{responsible?' — al verantwoordelijk':''}
                  </option>
                })}
              </select>
              </ConfirmedWriteForm></AdminOnly>}
          </div>
        </article>
      })}
    </div>

    {isAdmin&&<AdminOnly>
      {inactiveWorkplacesFailed&&<div data-workplace-maintenance-failure data-no-translate className="space-y-2 rounded-xl border p-4">
        <p role="status">{maintenanceCopy.failed}</p>
        <a href="" className="underline">{maintenanceCopy.refresh}</a>
      </div>}
      {inactiveWorkplaces.length>0&&<section data-workplace-maintenance className="space-y-3 rounded-xl border p-4">
        <h2 data-no-translate className="text-xl font-black">{maintenanceCopy.title}</h2>
        <p data-no-translate className="text-sm text-muted-foreground">{maintenanceCopy.help}</p>
        {inactiveWorkplaces.map(workplace=><article key={workplace.id} id={'workplace-'+workplace.id} data-inactive-workplace className="rounded-xl border p-3">
          <b data-workplace-name data-no-translate>{workplace.name}</b>
          <p data-no-translate className="text-sm text-muted-foreground">{workplace.events?.name}</p>
          <WorkplaceEditor workplace={workplace} messages={maintenanceCopy}/>
        </article>)}
      </section>}
    </AdminOnly>}

    {!workplaces.length&&<p className="rounded-xl border p-4 text-muted-foreground">{isAdmin?'Geen actieve werkplaatsen gevonden voor de beschikbare evenementen.':'Geen toegewezen werkplaatsen beschikbaar.'}</p>}
  </main>
}
