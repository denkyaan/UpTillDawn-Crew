import {redirect} from 'next/navigation'
import Link from 'next/link'
import {createClient} from '@/lib/supabase/crew-server'
import {getCurrentUser} from '@/lib/actions/auth'
import {requestUiLocale} from '@/lib/server-locale'
import TimesheetControls from '@/components/crew/timesheet-controls'
import {readCompleteRowPages} from '@/lib/complete-row-pages'
import {withRequestDeadline} from '@/lib/request-deadline'
import {summarizeTimesheetDriving} from '@/lib/crew/timesheet-driving-totals'
import {translateUiExtension} from '@/lib/ui-translation-extensions'
export const dynamic='force-dynamic'
const COPY={
 nl:{title:'Werkstaten',mine:'Mijn werkstaat',team:'Werkstaten team',submit:'INDIENEN',resubmit:'OPNIEUW INDIENEN',approve:'GOEDKEUREN',reject:'AFWIJZEN',lock:'VERGRENDELEN',reason:'Reden van afwijzing',empty:'Geen werkstaten beschikbaar.',loadError:'Werkstaten konden niet worden geladen.',working:'Bezig…',statuses:{open:'Open',submitted:'Ingediend',approved:'Goedgekeurd',rejected:'Afgewezen',locked:'Vergrendeld'}},
 fr:{title:'Feuilles de temps',mine:'Ma feuille de temps',team:"Feuilles de temps de l'équipe",submit:'SOUMETTRE',resubmit:'SOUMETTRE À NOUVEAU',approve:'APPROUVER',reject:'REFUSER',lock:'VERROUILLER',reason:'Motif du refus',empty:'Aucune feuille de temps disponible.',loadError:'Impossible de charger les feuilles de temps.',working:'Traitement…',statuses:{open:'Ouvert',submitted:'Soumis',approved:'Approuvé',rejected:'Refusé',locked:'Verrouillé'}},
 en:{title:'Timesheets',mine:'My timesheet',team:'Team timesheets',submit:'SUBMIT',resubmit:'RESUBMIT',approve:'APPROVE',reject:'REJECT',lock:'LOCK',reason:'Rejection reason',empty:'No timesheets available.',loadError:'Unable to load timesheets.',working:'Working…',statuses:{open:'Open',submitted:'Submitted',approved:'Approved',rejected:'Rejected',locked:'Locked'}},
 de:{title:'Stundenzettel',mine:'Mein Stundenzettel',team:'Team-Stundenzettel',submit:'EINREICHEN',resubmit:'ERNEUT EINREICHEN',approve:'GENEHMIGEN',reject:'ABLEHNEN',lock:'SPERREN',reason:'Ablehnungsgrund',empty:'Keine Stundenzettel verfügbar.',loadError:'Stundenzettel konnten nicht geladen werden.',working:'Wird verarbeitet…',statuses:{open:'Offen',submitted:'Eingereicht',approved:'Genehmigt',rejected:'Abgelehnt',locked:'Gesperrt'}}
} as const
const SCOPE_COPY={
 nl:{missing:'Het gekozen evenement is niet beschikbaar. Er wordt geen ander evenement geopend.',choose:'Kies een evenement',retry:'Opnieuw proberen'},
 fr:{missing:'L’événement sélectionné est indisponible. Aucun autre événement n’est ouvert.',choose:'Choisir un événement',retry:'Réessayer'},
 en:{missing:'The selected event is unavailable. No other event has been opened.',choose:'Choose an event',retry:'Try again'},
 de:{missing:'Die ausgewählte Veranstaltung ist nicht verfügbar. Es wird keine andere Veranstaltung geöffnet.',choose:'Veranstaltung wählen',retry:'Erneut versuchen'},
} as const
function batches(ids:string[]){
 const result:string[][]=[]
 for(let from=0;from<ids.length;from+=100)result.push(ids.slice(from,from+100))
 return result
}
const EVENT_ID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
export default async function Page({searchParams,navigationBasePath='/timesheets',reviewMode=false}:{searchParams?:Promise<{event?:string}>;navigationBasePath?:string;reviewMode?:boolean}){
 const params=searchParams?await searchParams:{};const current=await getCurrentUser();if(!current)redirect('/login')
 const s=await createClient();const locale=await requestUiLocale();const copy=COPY[locale];const isAdmin=current.role==='admin'||current.realIsAdmin||current.isOwner;const isResponsible=current.role==='responsible_lead'
 const requested=params.event
 const explicit=requested!==undefined
 const requestedId=typeof requested==='string'&&EVENT_ID.test(requested)?requested.toLowerCase():undefined
 const scope=SCOPE_COPY[locale]
 const href=(id?:string)=>{
  const query=new URLSearchParams()
  if(id!==undefined)query.set('event',id)
  if(reviewMode)query.set('mode','review')
  const search=query.toString()
  return navigationBasePath+(search?'?'+search:'')
 }
 // Never turn an explicit, unavailable selection into a different writable timesheet.
 const unavailable=(transient:boolean,options:{id:string;name:string}[]=[],retryId=requestedId??(explicit?'':undefined))=>
  <main className="space-y-4 p-4 pb-28 md:p-8"><h1 className="text-3xl font-black">{copy.title}</h1>
   <div data-timesheet-scope-unavailable className="space-y-3 rounded-xl border p-4">
    <p role="alert">{transient?copy.loadError:scope.missing}</p>
    {transient?<a className="inline-block rounded-lg border px-3 py-2" href={href(retryId)}>{scope.retry}</a>:
     options.length>0&&<nav aria-label={scope.choose} className="flex flex-wrap gap-2">
      {options.map(event=><Link prefetch={false} key={event.id} href={href(event.id)} className="rounded-lg border px-3 py-2">{event.name}</Link>)}
     </nav>}
   </div>
  </main>
 const isEventOption=(row:{id:unknown;name:unknown}|null|undefined):row is {id:string;name:string}=>
  typeof row?.id==='string'&&EVENT_ID.test(row.id)&&typeof row.name==='string'
 const eventOptions=await withRequestDeadline(4200,async signal=>{
  if(isAdmin){
   const rows=await readCompleteRowPages((from,to)=>s.from('events').select('id,name',{count:'exact'})
    .order('start_at',{ascending:false}).order('id').range(from,to).retry(false).abortSignal(signal),row=>isEventOption(row)?row.id:null,'timesheet_event_directory_unavailable',signal)
   return rows.filter(isEventOption)
  }
  const rows=await readCompleteRowPages((from,to)=>s.from('event_members').select('event_id,events(id,name)',{count:'exact'})
   .eq('user_id',current.id).order('event_id').range(from,to).retry(false).abortSignal(signal),row=>
    typeof row?.event_id==='string'&&EVENT_ID.test(row.event_id)&&
    (row.events===null||(isEventOption(row.events)&&row.events.id===row.event_id))?row.event_id:null,'timesheet_event_directory_unavailable',signal)
  // A membership can remain present when RLS no longer exposes its event.
  return rows.flatMap(row=>isEventOption(row.events)?[row.events]:[])
 }).catch(()=>null)
 if(!eventOptions)return unavailable(true)
 // Recheck the exact selected event when it wasn't in the catalogue snapshot.
 if(requestedId&&!eventOptions.some(event=>event.id===requestedId)){
  if(isAdmin){
   const check=await withRequestDeadline(4200,signal=>s.from('events').select('id,name').eq('id',requestedId)
    .retry(false).abortSignal(signal).maybeSingle()).catch(()=>null)
   if(!check||check.error||(check.data&&(!isEventOption(check.data)||check.data.id!==requestedId)))return unavailable(true)
   if(check.data)eventOptions.unshift({id:check.data.id,name:check.data.name})
  }else{
   const check=await withRequestDeadline(4200,signal=>s.from('event_members').select('event_id,events(id,name)')
    .eq('user_id',current.id).eq('event_id',requestedId).retry(false).abortSignal(signal).maybeSingle()).catch(()=>null)
   if(!check||check.error||(check.data&&(check.data.event_id!==requestedId||
    (check.data.events!==null&&(!isEventOption(check.data.events)||check.data.events.id!==requestedId)))))return unavailable(true)
   if(check.data?.events)eventOptions.unshift({id:check.data.events.id,name:check.data.events.name})
  }
 }
 if(explicit&&(!requestedId||!eventOptions.some(event=>event.id===requestedId)))return unavailable(false,eventOptions)
 const eventId=requestedId??eventOptions[0]?.id
 if(!eventId)return <main className="p-8"><h1 className="text-3xl font-black">{copy.title}</h1><p className="mt-4">{copy.empty}</p></main>
 // REST caps unpaged responses. A missing row on an incomplete list is not an open timesheet.
 const team=isAdmin||isResponsible
 const rows=await withRequestDeadline(4200,signal=>readCompleteRowPages((from,to)=>{
  const query=s.from('timesheets').select('id,event_id,user_id,status,rejection_reason,updated_at',{count:'exact'}).eq('event_id',eventId)
  return (team?query:query.eq('user_id',current.id)).order('id').range(from,to).retry(false).abortSignal(signal)
 },row=>row?.id,'timesheet_scope_unavailable',signal)).catch(()=>null)
 if(!rows||rows.some(row=>row?.event_id!==eventId))return unavailable(true,[],eventId)
 if(rows.some(row=>typeof row.user_id!=='string'||(!team&&row.user_id!==current.id))||new Set(rows.map(row=>row.user_id)).size!==rows.length)return unavailable(true,[],eventId)
 // Use the immutable ID for page boundaries, preserving the existing latest-first display.
 rows.sort((a,b)=>{
  const left=Date.parse(a.updated_at),right=Date.parse(b.updated_at)
  return (Number.isFinite(right)?right:0)-(Number.isFinite(left)?left:0)
 })
 const own=rows.find(row=>row.user_id===current.id)||null
 const visibleUserIds=team?rows.map(row=>row.user_id):[current.id]
 if(!visibleUserIds.length)visibleUserIds.push(current.id)
 const driverTitle=translateUiExtension('Driver',locale)
 const driverLabels={
  nl:{event:'Evenement',driving:'Rijtijd',total:'Totaal',rides:'ritten',recorded:'Geregistreerde km',unmeasured:'niet gemeten',unknown:'Rijtijd en kilometers konden niet volledig worden gecontroleerd.'},
  en:{event:'Event',driving:'Driving',total:'Total',rides:'rides',recorded:'Recorded km',unmeasured:'not measured',unknown:'Driving time and mileage could not be fully verified.'},
  fr:{event:'Événement',driving:'Conduite',total:'Total',rides:'trajets',recorded:'Km enregistrés',unmeasured:'non mesuré',unknown:'Impossible de vérifier complètement les temps de conduite et les kilomètres.'},
  de:{event:'Event',driving:'Fahrzeit',total:'Gesamt',rides:'Fahrten',recorded:'Erfasste km',unmeasured:'nicht gemessen',unknown:'Fahrzeit und Kilometer konnten nicht vollständig geprüft werden.'},
 }[locale]
 const [driverTotals,profileRows]=await Promise.all([
  withRequestDeadline(5000,async signal=>{
   const drives=[]
   for(const ids of batches(visibleUserIds)){
    if(signal.aborted)return null
    drives.push(...await readCompleteRowPages((from,to)=>s.from('driver_sessions').select('id,event_id,work_session_id,user_id,started_at,ended_at,actual_km',{count:'exact'}).eq('event_id',eventId).in('user_id',ids).order('id').range(from,to).retry(false).abortSignal(signal),row=>row?.id,'timesheet_driving_unavailable',signal))
   }
   if(drives.length===0)return []
   const drivers=[...new Set(drives.map(row=>row.user_id))]
   const visible=new Set(visibleUserIds)
   if(drives.some(row=>row.event_id!==eventId||!visible.has(row.user_id)))return null
   const work=[]
   for(const ids of batches(drivers)){
    if(signal.aborted)return null
    work.push(...await readCompleteRowPages((from,to)=>s.from('work_sessions').select('id,event_id,user_id,started_at,ended_at',{count:'exact'}).eq('event_id',eventId).in('user_id',ids).order('id').range(from,to).retry(false).abortSignal(signal),row=>row?.id,'timesheet_driving_unavailable',signal))
   }
   return summarizeTimesheetDriving(work,drives,eventId,drivers)
  }).catch(()=>null),
  withRequestDeadline(1800,async signal=>{
   const result=[]
   // Keep each GET URL small, including when the team spans several result pages.
   for(const ids of batches(visibleUserIds)){
    signal.throwIfAborted()
    const {data,error}=await s.rpc('upt_visible_operational_profiles',undefined,{get:true}).select('id,full_name').in('id',ids).retry(false).abortSignal(signal)
    if(!error&&Array.isArray(data))result.push(...data.filter(row=>ids.includes(row.id)))
   }
   return result
  }).catch(()=>[]),
 ])
 const names:Record<string,string>=Object.fromEntries((Array.isArray(profileRows)?profileRows:[]).filter((p):p is typeof p & {full_name:string}=>typeof p?.full_name==='string'&&p.full_name.trim().length>0).map(p=>[p.id,p.full_name]))
 const duration=(seconds:number)=>`${Math.floor(seconds/3600)}${locale==='nl'?'u':'h'} ${Math.floor(seconds%3600/60)}m`
 const kilometers=new Intl.NumberFormat(locale,{minimumFractionDigits:1,maximumFractionDigits:2})
 return <main className="space-y-6 p-4 pb-28 md:p-8"><h1 className="text-3xl font-black">{copy.title}</h1><nav aria-label={copy.title} className="flex flex-wrap gap-2">{eventOptions.map(event=><Link prefetch={false} key={event.id} aria-current={event.id===eventId?'page':undefined} className={event.id===eventId?'rounded-lg bg-violet-600 px-3 py-2 text-white':'rounded-lg border px-3 py-2'} href={href(event.id)}>{event.name}</Link>)}</nav><TimesheetControls key={eventId} eventId={eventId} userId={current.id} isAdmin={isAdmin} isResponsible={isResponsible} own={own} rows={rows} names={names} copy={copy} locale={locale} recheckHref={href(eventId)}/>{driverTotals===null?<section data-timesheet-driver-unavailable className="space-y-2 rounded-2xl border p-4"><h2 className="text-xl font-bold">{driverTitle}</h2><p role="alert">{driverLabels.unknown}</p><a className="inline-block rounded-lg border px-3 py-2" href={href(eventId)}>{scope.retry}</a></section>:
 driverTotals.length>0&&<section data-timesheet-driver-totals className="space-y-3 rounded-2xl border p-4"><h2 className="text-xl font-bold">{driverTitle}</h2>{driverTotals.map(row=><article key={row.userId} className="rounded-xl border p-3"><p className="font-bold">{names[row.userId]||driverTitle}</p><p className="text-sm">{driverLabels.event} {duration(row.eventSeconds)} · {driverLabels.driving} {duration(row.drivingSeconds)} · {driverLabels.total} {duration(row.eventSeconds+row.drivingSeconds)} · {driverLabels.recorded}: {kilometers.format(row.recordedKmCents/100)} · {row.rides} {driverLabels.rides}{row.unmeasured>0&&<> · {row.unmeasured} {driverLabels.unmeasured}</>}</p></article>)}</section>}</main>
}
