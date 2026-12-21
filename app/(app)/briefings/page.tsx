import {CrewConfirmationForm} from '@/components/crew/crew-confirmation-form'
import { Suspense } from 'react'
import { createClient } from '@/lib/supabase/crew-server'
import { getCurrentUser } from '@/lib/actions/auth'
import { ManagerOnly } from '@/components/auth/manager-only'
import { StaffAvailability, StaffUnavailableMessage } from '@/components/auth/staff-availability'
import { BriefingAnalysisFields } from '@/components/crew/briefing-analysis-fields'
import { BriefingAttachmentCard } from '@/components/crew/briefing-attachment-card'
import { BriefingMediaInput } from '@/components/crew/briefing-media-input'
import { acknowledgeBriefing, acknowledgeInstruction, createBriefing, createPersonalInstruction, updateBriefing, updatePersonalInstruction } from '@/lib/actions/uptilldawn'
import { AssignmentScopeFields, type AssignmentEvent, type AssignmentMembership, type AssignmentPerson, type AssignmentWorkplace } from '@/components/crew/assignment-scope-fields'
import { OperationalChecklistPanel } from '@/components/crew/operational-checklists'
import { PlatformAiAssistant } from '@/components/admin/platform-ai-assistant'
import type { Tables } from '@/types/crew-database'
import { RoleGuideBriefing } from '@/components/crew/role-guide-briefing'
import { requestQueryOnce, withRequestDeadline, type CancellableQuery } from '@/lib/request-deadline'
import { signedWorkMediaWithExpiry } from '@/lib/crew/signed-work-media'
import { requestUiLocale } from '@/lib/server-locale'
import { briefingAcknowledgementUnavailableCopy, briefingAttachmentListCopy, briefingDirectoryUnavailableCopy, briefingListUnavailableCopy, briefingScopeCopy } from '@/lib/events/briefing-scope-copy'

function PhotoGallery({rows,urls,locale,expiresAt}:{rows:Tables<'work_attachments'>[];urls:Map<string,string>;locale:Awaited<ReturnType<typeof requestUiLocale>>;expiresAt:number}){
 if(!rows.length)return null
 return <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
  {rows.map(row=>{
   const url=urls.get(row.storage_path)
   return <BriefingAttachmentCard key={row.id+':'+row.storage_path+':'+(url||'')} path={row.storage_path} mime={row.mime_type} locale={locale} initial={url?{url,expiresAt}:null}/>
  })}
 </div>
}

function readBriefingPage<T>(query:CancellableQuery<T>){
 return withRequestDeadline(3500,signal=>requestQueryOnce(query,signal))
  .catch(()=>({data:null,error:{code:'briefing_read_unconfirmed'}}))
}

const readNonemptyText=(value:unknown):value is string=>typeof value==='string'&&value.trim().length>0
function confirmedEventIds(result:{data:unknown;error:unknown},key:'event_id'|'id'):string[]|null{
 if(result.error!==null||!Array.isArray(result.data))return null
 const ids:string[]=[]
 for(const row of result.data){
  const id=row?.[key]
  if(!readNonemptyText(id))return null
  ids.push(id)
 }
 return ids
}

function completeInstruction(row:Tables<'briefings'>|Tables<'personal_instructions'>){
 return Boolean(row&&readNonemptyText(row.id)&&readNonemptyText(row.event_id)&&
  readNonemptyText(row.title)&&readNonemptyText(row.body)&&Number.isSafeInteger(row.version)&&row.version>0&&
  (row.workplace_id===null||readNonemptyText(row.workplace_id)))
}

function uniqueInstructions(rows:ReadonlyArray<Tables<'briefings'>|Tables<'personal_instructions'>>){
 return new Set(rows.map(row=>row.id)).size===rows.length
}

function completeAcknowledgements<Row extends {version:number}>(
 rows:Row[]|null,error:unknown,readKey:(row:Row)=>unknown,
){
 if(error!==null||!Array.isArray(rows))return false
 const observed=new Map<string,Set<number>>()
 for(const row of rows){
  const key=row&&readKey(row)
  if(!readNonemptyText(key)||!Number.isSafeInteger(row.version)||row.version<1)return false
  const versions=observed.get(key)??new Set<number>()
  if(versions.has(row.version))return false
  versions.add(row.version)
  observed.set(key,versions)
 }
 return true
}

export default async function Page({searchParams}:{searchParams?:Promise<{event?:string;workplace?:string;user?:string}>}){
 const params=searchParams?await searchParams:{}
 const s=await createClient();const user=await getCurrentUser();if(!user)return null
 const isAdmin=user.role==='admin',isResponsible=user.role==='responsible_lead',manager=isAdmin||isResponsible
 // Apply the requested scope before the database caps the ordered result.
 // Keep the existing UI checks below: a query filter does not grant access.
 const eventScope=typeof params.event==='string'?params.event:''
 const workplaceScope=typeof params.workplace==='string'?params.workplace:''
 const personScope=typeof params.user==='string'?params.user:''
 const generalQuery=s.from('briefings').select('*').order('created_at',{ascending:false})
 const personalQuery=s.from('personal_instructions').select('*').order('created_at',{ascending:false})
 const eventWindowQuery=s.from('events').select('id').neq('status','archived').gte('end_at','now')
 const ownMembershipQuery=s.from('event_members').select('event_id').eq('user_id',user.id)
 if(eventScope){
  generalQuery.eq('event_id',eventScope)
  personalQuery.eq('event_id',eventScope)
  eventWindowQuery.eq('id',eventScope)
  ownMembershipQuery.eq('event_id',eventScope)
 }
 if(workplaceScope){
  generalQuery.eq('workplace_id',workplaceScope)
  personalQuery.eq('workplace_id',workplaceScope)
 }
 if(personScope)personalQuery.eq('user_id',personScope)
 const eventChoices=s.from('events').select('id,name,start_at,end_at,timezone,address,venue,location')
  .neq('status','archived').order('start_at')
 const workplaceChoices=s.from('workplaces').select('id,name,event_id').eq('is_active',true).order('sort_order')
 if(eventScope){eventChoices.eq('id',eventScope);workplaceChoices.eq('event_id',eventScope)}
 if(workplaceScope)workplaceChoices.eq('id',workplaceScope)
 const [{data:briefs,error:briefError},{data:personal,error:personalError},{data:acks,error:ackError},{data:packs,error:personalAckError},{data:eventWindows,error:windowError},{data:ownMemberships,error:membershipError},activeEventsResult,ownActiveShiftsResult]=await Promise.all([
  readBriefingPage(generalQuery),readBriefingPage(personalQuery),
  readBriefingPage(s.from('briefing_acknowledgements').select('*').eq('user_id',user.id)),
  readBriefingPage(s.from('personal_instruction_acknowledgements').select('*').eq('user_id',user.id)),
  readBriefingPage(eventWindowQuery),readBriefingPage(ownMembershipQuery),
  readBriefingPage(s.from('events').select('id').neq('status','archived').lte('start_at','now').gte('end_at','now').order('start_at')),
  readBriefingPage(s.from('shifts').select('event_id').eq('user_id',user.id).neq('status','cancelled').neq('response_status','declined').lte('scheduled_start','now').gte('scheduled_end','now').order('scheduled_start')),
 ])
 const windowIds=confirmedEventIds({data:eventWindows,error:windowError},'id')
 const membershipIds=confirmedEventIds({data:ownMemberships,error:membershipError},'event_id')
 const generalReady=briefError===null&&Array.isArray(briefs)&&briefs.every(completeInstruction)&&uniqueInstructions(briefs)
 const personalReady=personalError===null&&Array.isArray(personal)&&personal.every(row=>completeInstruction(row)&&readNonemptyText(row.user_id))&&uniqueInstructions(personal)
 const generalAckReady=completeAcknowledgements(acks,ackError,ack=>ack.briefing_id)
 const personalAckReady=completeAcknowledgements(packs,personalAckError,ack=>ack.instruction_id)
 const audienceUnavailable=windowIds===null||(!isAdmin&&membershipIds===null)
 const listUnavailable=audienceUnavailable||!generalReady||!personalReady
 const readableEventIds=new Set(windowIds??[]),assignedEventIds=new Set(membershipIds??[])
 const hasOpenAssignedEvent=[...assignedEventIds].some(id=>readableEventIds.has(id))
 const staffCanReadBriefing=(b:Tables<'briefings'>)=>assignedEventIds.has(b.event_id)&&readableEventIds.has(b.event_id)
 const staffCanReadInstruction=(i:Tables<'personal_instructions'>)=>i.user_id===user.id&&assignedEventIds.has(i.event_id)&&readableEventIds.has(i.event_id)
 let visibleBriefs=!generalReady?[]:isAdmin?(briefs||[]).filter(b=>readableEventIds.has(b.event_id)):isResponsible?(briefs||[]).filter(b=>assignedEventIds.has(b.event_id)&&readableEventIds.has(b.event_id)):(briefs||[]).filter(staffCanReadBriefing)
 let visiblePersonal=!personalReady?[]:isAdmin?(personal||[]).filter(i=>readableEventIds.has(i.event_id)):isResponsible?(personal||[]).filter(i=>assignedEventIds.has(i.event_id)&&readableEventIds.has(i.event_id)):(personal||[]).filter(staffCanReadInstruction)
 visibleBriefs=visibleBriefs.filter(b=>(!params.event||b.event_id===params.event)&&(!params.workplace||b.workplace_id===params.workplace))
 visiblePersonal=visiblePersonal.filter(i=>(!params.event||i.event_id===params.event)&&(!params.workplace||i.workplace_id===params.workplace)&&(!params.user||i.user_id===params.user))
 const hasStaffInstruction=visibleBriefs.length>0||visiblePersonal.length>0
 let scopeReadError=false,directoryReadError=false
 let events:AssignmentEvent[]=[],workplaces:AssignmentWorkplace[]=[],people:AssignmentPerson[]=[],memberships:AssignmentMembership[]=[]
 const acknowledgedRows=<T,>(result:{data:T[]|null;error:unknown},valid:(row:T)=>boolean):result is {data:T[];error:null}=>
  result?.error===null&&Array.isArray(result.data)&&result.data.every(row=>row!==null&&typeof row==='object'&&valid(row))
 const eventReady=(row:AssignmentEvent)=>readNonemptyText(row.id)&&readNonemptyText(row.name)
 const workplaceReady=(row:AssignmentWorkplace)=>eventReady(row)&&readNonemptyText(row.event_id)
 const personReady=(row:AssignmentPerson)=>readNonemptyText(row.id)&&(row.full_name===null||typeof row.full_name==='string')
 const memberReady=(row:Pick<AssignmentMembership,'event_id'|'user_id'>)=>readNonemptyText(row.event_id)&&readNonemptyText(row.user_id)
 if(isAdmin){
  const [eventResult,workplaceResult,personResult,membershipResult]=await Promise.all([
   readBriefingPage(eventChoices),readBriefingPage(workplaceChoices),
   readBriefingPage(s.rpc('upt_visible_operational_profiles',undefined,{get:true}).select('id,full_name').eq('approved',true).order('full_name')),
   readBriefingPage(s.from('event_members').select('event_id,user_id')),
  ])
  const knownEvents=acknowledgedRows(eventResult,eventReady),knownWorkplaces=acknowledgedRows(workplaceResult,workplaceReady)
  const knownPeople=acknowledgedRows(personResult,personReady),knownMembers=acknowledgedRows(membershipResult,memberReady)
  scopeReadError=!knownEvents||!knownWorkplaces
  directoryReadError=!knownPeople||!knownMembers
  if(knownEvents)events=eventResult.data
  if(knownWorkplaces)workplaces=workplaceResult.data
  if(knownPeople)people=personResult.data
  if(knownMembers)memberships.push(...membershipResult.data.map(row=>({event_id:row.event_id,workplace_id:null,user_id:row.user_id})))
 }else if(isResponsible){
  const result=await readBriefingPage(s.from('responsible_assignments').select('event_id,workplace_id').eq('user_id',user.id))
  const knownAssignments=acknowledgedRows(result,row=>readNonemptyText(row.event_id)&&readNonemptyText(row.workplace_id))
  scopeReadError=!knownAssignments
  const responsibleRows=knownAssignments?result.data:[]
  const eventIds=[...new Set(responsibleRows.map(row=>row.event_id))],workplaceIds=[...new Set(responsibleRows.map(row=>row.workplace_id))]
  if(eventIds.length&&workplaceIds.length){
   const [eventResult,workplaceResult]=await Promise.all([readBriefingPage(eventChoices.in('id',eventIds).gte('end_at','now')),readBriefingPage(workplaceChoices.in('id',workplaceIds))])
   const knownEvents=acknowledgedRows(eventResult,eventReady),knownWorkplaces=acknowledgedRows(workplaceResult,workplaceReady)
   scopeReadError=!knownEvents||!knownWorkplaces
   if(knownEvents)events=eventResult.data
   if(knownWorkplaces)workplaces=workplaceResult.data
   if(!scopeReadError){
    const directories=await Promise.all(responsibleRows.map(async row=>{
     const result=await readBriefingPage(s.rpc('upt_responsible_event_members',{p_event:row.event_id,p_workplace:row.workplace_id}))
     return {eventId:row.event_id,workplaceId:row.workplace_id,result}
    }))
    const uniquePeople=new Map<string,AssignmentPerson>()
    for(const directory of directories){
     if(!acknowledgedRows(directory.result,personReady)){directoryReadError=true;continue}
     for(const person of directory.result.data){
      uniquePeople.set(person.id,{id:person.id,full_name:person.full_name})
      memberships.push({event_id:directory.eventId,workplace_id:directory.workplaceId,user_id:person.id})
     }
    }
    people=[...uniquePeople.values()].sort((a,b)=>(a.full_name||'').localeCompare(b.full_name||'','nl'))
   }
  }
 }
 const hasEventScope=params.event!==undefined
 const contextEventId=typeof params.event==='string'&&events.some(event=>event.id===params.event)?params.event:''
 const scopeWorkplaceId=typeof params.workplace==='string'&&workplaces.some(workplace=>workplace.id===params.workplace&&workplace.event_id===contextEventId)?params.workplace:''
 if(manager&&hasEventScope&&(scopeReadError||!contextEventId||(params.workplace!==undefined&&!scopeWorkplaceId))){
  const copy=briefingScopeCopy[await requestUiLocale()]
  return <main data-briefing-scope-unavailable data-no-translate className="space-y-4 p-4 md:p-8">
   <h1 className="text-3xl font-black">{copy.heading}</h1>
   <p role="status" className="rounded-xl border p-4">{scopeReadError?copy.notVerified:copy.notAvailable}</p>
   <a href={scopeReadError?'':'?'} className="inline-flex rounded-xl border px-4 py-3 font-semibold">{scopeReadError?copy.retry:copy.overview}</a>
  </main>
 }
 if(contextEventId){
  // The dossier link scopes both creation choices and existing checklist rows.
  events=events.filter(event=>event.id===contextEventId)
  workplaces=workplaces.filter(workplace=>workplace.event_id===contextEventId&&(!scopeWorkplaceId||workplace.id===scopeWorkplaceId))
  memberships=memberships.filter(row=>row.event_id===contextEventId&&(!scopeWorkplaceId||row.workplace_id===null||row.workplace_id===scopeWorkplaceId))
 }
 // An explicit dossier always wins. On the overview, never guess which
 // event to write to when the higher-priority active shift was not verified.
 const scopeContains=(id:string)=>events.some(event=>event.id===id)
 const shiftIds=confirmedEventIds(ownActiveShiftsResult,'event_id')
 const activeIds=confirmedEventIds(activeEventsResult,'id')
 const defaultEventId=contextEventId||(shiftIds===null?'':shiftIds.find(scopeContains)||activeIds?.find(scopeContains)||'')
 const eventContexts=events.map(event=>{const row=event as AssignmentEvent & {start_at?:string;end_at?:string;timezone?:string;address?:string|null;venue?:string|null;location?:string|null};const timezone=row.timezone||'Europe/Brussels';const format=(value?:string,options?:Intl.DateTimeFormatOptions)=>{if(!value)return undefined;const date=new Date(value);if(Number.isNaN(date.getTime()))return undefined;try{return new Intl.DateTimeFormat('nl-BE',{timeZone:timezone,...options}).format(date)}catch{return new Intl.DateTimeFormat('nl-BE',{timeZone:'Europe/Brussels',...options}).format(date)}};return {id:event.id,name:event.name,date:format(row.start_at,{day:'2-digit',month:'2-digit',year:'numeric'}),startTime:format(row.start_at,{hour:'2-digit',minute:'2-digit',hour12:false}),endTime:format(row.end_at,{hour:'2-digit',minute:'2-digit',hour12:false}),endDate:format(row.end_at,{day:'2-digit',month:'2-digit',year:'numeric'}),address:row.address||row.venue||row.location||undefined}})
 const workplaceContexts=workplaces.map(workplace=>({id:workplace.id,event_id:workplace.event_id,name:workplace.name}))
 const eventNames=new Map(events.map(event=>[event.id,event.name]))
 async function attachmentList(key:'briefing_id'|'personal_instruction_id',ids:string[]){
  if(!ids.length)return []
  try{
   const {data,error}=await withRequestDeadline(3200,signal=>s.from('work_attachments')
    .select('*').in(key,ids).order('created_at').abortSignal(signal))
   if(error!==null||!Array.isArray(data)||data.some(row=>!row||!readNonemptyText(row[key])))return null
   const allowed=new Set(ids)
   const matching=data.filter(row=>allowed.has(row[key]??''))
   if(matching.some(row=>!readNonemptyText(row.id)||!readNonemptyText(row.storage_path)||!readNonemptyText(row.mime_type)))return null
   return matching
  }catch{return null}
 }
 const [generalAttachments,personalAttachments]=await Promise.all([
  attachmentList('briefing_id',visibleBriefs.map(item=>item.id)),
  attachmentList('personal_instruction_id',visiblePersonal.map(item=>item.id)),
 ])
 const attachments=[...(generalAttachments??[]),...(personalAttachments??[])]
 const signedAttachments=signedWorkMediaWithExpiry(attachments.map(attachment=>attachment.storage_path),(paths,seconds)=>s.storage.from('work-media').createSignedUrls(paths,seconds))
 const briefingPhotos=(id:string)=>(generalAttachments??[]).filter(item=>item.briefing_id===id),instructionPhotos=(id:string)=>(personalAttachments??[]).filter(item=>item.personal_instruction_id===id)
 const checklistOptions=manager&&!scopeReadError?workplaces.map(workplace=>({
  id:workplace.id,
  eventId:workplace.event_id,
  label:`${eventNames.get(workplace.event_id)||'Evenement'} — ${workplace.name}`,
 })):[]
 const [{urls:photoUrls,expiresAt:attachmentsExpireAt},locale]=await Promise.all([signedAttachments,requestUiLocale()])
 const acknowledgementUnavailable=<p role="status" data-briefing-acknowledgement-unavailable data-no-translate className="rounded-xl border p-3">
  {briefingAcknowledgementUnavailableCopy[locale]} <a href="" className="font-semibold underline">{briefingScopeCopy[locale].retry}</a>
 </p>
 const checklistLoading={
  nl:'Operationele checklists laden…',fr:'Chargement des listes de contrôle opérationnelles…',
  en:'Loading operational checklists…',de:'Operative Checklisten werden geladen…',
 }[locale]
 const creationReady=manager&&!scopeReadError&&!directoryReadError
 // An Admin's shift assignment alone is not the event membership
 // required by the personal-instruction action.
 const recipientIds=new Set(people.map(person=>person.id))
 const selectableEventIds=new Set(events.map(item=>item.id))
 const canAssignPersonal=memberships.some(row=>recipientIds.has(row.user_id)&&selectableEventIds.has(row.event_id))
 const recipientEmptyCopy={
  nl:'Er zijn geen toegewezen medewerkers voor een persoonlijke instructie.',
  fr:'Aucun membre affecté ne peut recevoir d’instruction personnelle.',
  en:'No assigned crew members are available for a personal instruction.',
  de:'Für eine persönliche Anweisung stehen keine zugewiesenen Teammitglieder zur Verfügung.',
 }[locale]
 const eventSetupCopy={
  nl:isAdmin?'Maak eerst een evenement aan om instructies toe te voegen.':'Je hebt nog geen evenement toegewezen gekregen. Daarna kun je instructies voorbereiden.',
  en:isAdmin?'Create an event first to add instructions.':'You have not been assigned to an event yet. Once assigned, you can prepare instructions.',
  fr:isAdmin?'Créez d’abord un événement pour ajouter des instructions.':'Aucun événement ne vous a encore été attribué. Vous pourrez ensuite préparer des instructions.',
  de:isAdmin?'Erstelle zuerst eine Veranstaltung, um Anweisungen hinzuzufügen.':'Dir wurde noch keine Veranstaltung zugewiesen. Danach kannst du Anweisungen vorbereiten.',
 }[locale]
 return <main data-briefing-workspace="true" className="space-y-5 p-4 md:p-8"><div><h1 className="text-3xl font-black">Briefing & checklists</h1>{isResponsible&&<p className="text-sm text-muted-foreground">Je kunt instructies voorbereiden voor evenementen waaraan je als verantwoordelijke bent toegewezen.</p>}<StaffUnavailableMessage available={hasOpenAssignedEvent||audienceUnavailable}><p className="mt-3 rounded-xl border p-4 text-muted-foreground">Instructies worden zichtbaar zodra je aan een evenement bent toegevoegd.</p></StaffUnavailableMessage></div>
 <RoleGuideBriefing role={user.role}/>
 {isAdmin&&<PlatformAiAssistant eventId={defaultEventId||undefined} contextKey="briefing" contextLabel="Briefing & checklists"/>}
 {manager&&(scopeReadError||directoryReadError)&&<p role="status" data-briefing-manager-scope-unavailable data-no-translate className="rounded-xl border p-4">{directoryReadError?briefingDirectoryUnavailableCopy[locale]:briefingScopeCopy[locale].notVerified} <a href="" className="font-semibold underline">{briefingScopeCopy[locale].retry}</a></p>}
 {creationReady&&events.length===0&&<p role="status" data-briefing-setup-required data-no-translate className="rounded-xl border p-4">{eventSetupCopy}</p>}
 {creationReady&&events.length>0&&<ManagerOnly><div className="grid gap-4 lg:grid-cols-2"><form action={createBriefing} className="grid gap-3 rounded-xl border p-4"><h2 className="font-bold">Nieuwe algemene instructie</h2><AssignmentScopeFields events={events} workplaces={workplaces} people={people} memberships={memberships} isAdmin={isAdmin} showEventSelect requirePerson={false} workplaceRequired={false} defaultEventId={defaultEventId} defaultWorkplaceId={params.workplace||''}/><BriefingAnalysisFields eventName={eventNames.get(defaultEventId)} eventContexts={eventContexts} workplaceContexts={workplaceContexts}/><BriefingMediaInput/><button data-briefing-create="true" className="rounded-xl bg-violet-600 p-3">Instructie aanmaken</button></form>
 {canAssignPersonal?<form action={createPersonalInstruction} className="grid gap-3 rounded-xl border border-violet-500 p-4"><h2 className="font-bold">Persoonlijke instructie</h2><AssignmentScopeFields events={events} workplaces={workplaces} people={people} memberships={memberships} isAdmin={isAdmin} showEventSelect workplaceRequired={false} defaultEventId={defaultEventId} defaultWorkplaceId={params.workplace||''} defaultPersonId={params.user||''}/><BriefingAnalysisFields bodyPlaceholder="Persoonlijke instructie" eventContexts={eventContexts} workplaceContexts={workplaceContexts}/><BriefingMediaInput/><button className="rounded-xl bg-violet-600 p-3">Instructie toewijzen</button></form>:<p role="status" data-briefing-recipients-empty data-no-translate className="rounded-xl border p-4 text-sm text-muted-foreground">{recipientEmptyCopy}</p>}</div></ManagerOnly>}
 {manager&&checklistOptions.length>0&&<div data-briefing-checklists="true">
  <Suspense fallback={<p role="status" data-briefing-checklists-pending="true" className="rounded-2xl border p-4 text-sm text-muted-foreground">{checklistLoading}</p>}>
   <OperationalChecklistPanel userId={user.id} canManage={manager} canClose={manager} workplaceOptions={checklistOptions} locale={locale} templatesExpanded scope={contextEventId?{eventId:contextEventId,workplaceId:scopeWorkplaceId||undefined}:undefined} kinds={['opening','closing','safety','custom']}/>
  </Suspense>
 </div>}
 {listUnavailable&&<p role="status" data-briefing-list-unavailable="true" data-no-translate className="rounded-xl border p-4">
  {briefingListUnavailableCopy[locale]} <a href="" className="font-semibold underline">{briefingScopeCopy[locale].retry}</a>
 </p>}
 {!listUnavailable&&!manager&&hasOpenAssignedEvent&&!hasStaffInstruction&&<p className="rounded-xl border p-4 text-muted-foreground">Nog geen instructies voor jouw evenement.</p>}
 {(!generalAttachments||!personalAttachments)&&<p role="status" data-briefing-attachment-list-unavailable data-no-translate className="rounded-xl border p-4">
  {briefingAttachmentListCopy[locale]} <a href="" className="font-semibold underline">{briefingScopeCopy[locale].retry}</a>
 </p>}
 {visibleBriefs.map(briefing=><StaffAvailability key={briefing.id} available={staffCanReadBriefing(briefing)}><article className="space-y-3 rounded-xl border p-4"><h2 className="text-xl font-bold">{briefing.title} · v{briefing.version}</h2><p className="whitespace-pre-wrap">{briefing.body}</p><PhotoGallery rows={briefingPhotos(briefing.id)} urls={photoUrls} locale={locale} expiresAt={attachmentsExpireAt}/>{manager?<ManagerOnly><form action={updateBriefing} className="grid gap-2 border-t pt-3"><input type="hidden" name="id" value={briefing.id}/><input name="title" defaultValue={briefing.title} required className="border bg-background p-2"/><textarea name="body" defaultValue={briefing.body} required className="border bg-background p-2"/><BriefingMediaInput/><button className="rounded-lg border p-2">Wijzig instructie + nieuwe bevestiging</button></form></ManagerOnly>:!generalAckReady?acknowledgementUnavailable:acks?.some(ack=>ack.briefing_id===briefing.id&&ack.version===briefing.version)?<p>INSTRUCTIE GELEZEN</p>:<CrewConfirmationForm action={acknowledgeBriefing} locale={locale}><input type="hidden" name="id" value={briefing.id}/><button className="rounded-xl border p-3">INSTRUCTIE GELEZEN</button></CrewConfirmationForm>}</article></StaffAvailability>)}
 {visiblePersonal.map(instruction=><StaffAvailability key={instruction.id} available={staffCanReadInstruction(instruction)}><article className="space-y-3 rounded-xl border border-violet-500 p-4"><h2 className="text-xl font-bold">Persoonlijk: {instruction.title} · v{instruction.version}</h2><p className="whitespace-pre-wrap">{instruction.body}</p><PhotoGallery rows={instructionPhotos(instruction.id)} urls={photoUrls} locale={locale} expiresAt={attachmentsExpireAt}/>{manager?<ManagerOnly><form action={updatePersonalInstruction} className="grid gap-2 border-t pt-3"><input type="hidden" name="id" value={instruction.id}/><input name="title" defaultValue={instruction.title} required className="border bg-background p-2"/><textarea name="body" defaultValue={instruction.body} required className="border bg-background p-2"/><BriefingMediaInput/><button className="rounded-lg border p-2">Wijzig instructie + nieuwe bevestiging</button></form></ManagerOnly>:!personalAckReady?acknowledgementUnavailable:packs?.some(ack=>ack.instruction_id===instruction.id&&ack.version===instruction.version)?<p>Gelezen</p>:<CrewConfirmationForm action={acknowledgeInstruction} locale={locale}><input type="hidden" name="id" value={instruction.id}/><button className="rounded-xl border p-3">Gelezen bevestigen</button></CrewConfirmationForm>}</article></StaffAvailability>)}</main>
}
