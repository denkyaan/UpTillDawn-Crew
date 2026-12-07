import {redirect} from 'next/navigation'
import Link from 'next/link'
import {createClient} from '@/lib/supabase/crew-server'
import {getCurrentUser} from '@/lib/actions/auth'
import {requestUiLocale} from '@/lib/server-locale'
import TimesheetControls from '@/components/crew/timesheet-controls'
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
 const eventOptions:{id:string;name:string}[]=[]
 let eventLoadError=false
 if(isAdmin){
  const {data,error}=await s.from('events').select('id,name').order('start_at',{ascending:false}).limit(100)
  eventLoadError=Boolean(error)||!Array.isArray(data)
  eventOptions.push(...(Array.isArray(data)?data:[]).filter(row=>typeof row?.id==='string'&&EVENT_ID.test(row.id)&&typeof row.name==='string').map(row=>({id:row.id,name:row.name})))
 }else{
  const {data,error}=await s.from('event_members').select('event_id,events(id,name)').eq('user_id',current.id).limit(100)
  eventLoadError=Boolean(error)||!Array.isArray(data)
  eventOptions.push(...(Array.isArray(data)?data:[]).flatMap(row=>row?.events&&row.events.id===row.event_id&&EVENT_ID.test(row.event_id)&&typeof row.events.name==='string'?[{id:row.events.id,name:row.events.name}]:[]))
 }
 if(eventLoadError)return unavailable(true)
 // Selected historical events can fall beyond the first 100 entries; resolve them separately.
 if(requestedId&&!eventOptions.some(event=>event.id===requestedId)){
  if(isAdmin){
   const {data,error}=await s.from('events').select('id,name').eq('id',requestedId).maybeSingle()
   if(error||data&&data.id!==requestedId)return unavailable(true)
   if(data)eventOptions.unshift({id:data.id,name:data.name})
  }else{
   const {data,error}=await s.from('event_members').select('event_id,events(id,name)').eq('user_id',current.id).eq('event_id',requestedId).maybeSingle()
   if(error||data&&(data.event_id!==requestedId||data.events&&data.events.id!==requestedId))return unavailable(true)
   if(data?.events)eventOptions.unshift({id:data.events.id,name:data.events.name})
  }
 }
 if(explicit&&(!requestedId||!eventOptions.some(event=>event.id===requestedId)))return unavailable(false,eventOptions)
 const eventId=requestedId??eventOptions[0]?.id
 if(!eventId)return <main className="p-8"><h1 className="text-3xl font-black">{copy.title}</h1><p className="mt-4">{copy.empty}</p></main>
 const {data:rows,error}=await s.from('timesheets').select('id,event_id,user_id,status,rejection_reason').eq('event_id',eventId).order('updated_at',{ascending:false})
 if(error||!Array.isArray(rows)||rows.some(row=>row?.event_id!==eventId))return unavailable(true,[],eventId)
 const own=(rows||[]).find(r=>r.user_id===current.id)||null
 const visibleUserIds=(isAdmin||isResponsible?[...new Set((rows||[]).map(r=>r.user_id))]:[current.id]);if(!visibleUserIds.length)visibleUserIds.push(current.id)
 const driverLabels={nl:{event:'Event',driving:'Rijtijd',total:'Totaal',rides:'ritten',recorded:'Geregistreerde km',unmeasured:'niet gemeten'},en:{event:'Event',driving:'Driving',total:'Total',rides:'rides',recorded:'Recorded km',unmeasured:'not measured'},fr:{event:'Événement',driving:'Conduite',total:'Total',rides:'trajets',recorded:'Km enregistrés',unmeasured:'non mesuré'},de:{event:'Event',driving:'Fahrzeit',total:'Gesamt',rides:'Fahrten',recorded:'Erfasste km',unmeasured:'nicht gemessen'}}[locale]
 const [{data:workRows},{data:driveRows},{data:profileRows}]=await Promise.all([
  s.from('work_sessions').select('id,user_id,started_at,ended_at').eq('event_id',eventId).in('user_id',visibleUserIds),
  s.from('driver_sessions').select('id,work_session_id,user_id,started_at,ended_at,actual_km,task_id').eq('event_id',eventId).in('user_id',visibleUserIds).order('started_at'),
  s.rpc('upt_visible_operational_profiles',undefined,{get:true}).select('id,full_name').in('id',visibleUserIds),
 ])
 const names:Record<string,string>=Object.fromEntries((profileRows||[]).filter((p):p is typeof p & {full_name:string}=>typeof p.full_name==='string'&&p.full_name.trim().length>0).map(p=>[p.id,p.full_name]))
 const driverTotals=[...new Set((driveRows||[]).map(d=>d.user_id))].map(userId=>{const sessions=(workRows||[]).filter(w=>w.user_id===userId);const drives=(driveRows||[]).filter(d=>d.user_id===userId);const totalSeconds=sessions.reduce((n,w)=>n+Math.max(0,(Date.parse(w.ended_at||new Date().toISOString())-Date.parse(w.started_at))/1000),0);const drivingSeconds=drives.reduce((n,d)=>n+Math.max(0,(Date.parse(d.ended_at||new Date().toISOString())-Date.parse(d.started_at))/1000),0);return {userId,name:(profileRows||[]).find(p=>p.id===userId)?.full_name||'Driver',eventSeconds:Math.max(0,totalSeconds-drivingSeconds),drivingSeconds,km:drives.reduce((n,d)=>n+Number(d.actual_km??0),0),unmeasured:drives.filter(d=>d.ended_at&&d.actual_km===null).length,rides:drives.length}})
 const duration=(seconds:number)=>`${Math.floor(seconds/3600)}u ${Math.floor(seconds%3600/60)}m`
 return <main className="space-y-6 p-4 pb-28 md:p-8"><h1 className="text-3xl font-black">{copy.title}</h1><nav aria-label={copy.title} className="flex flex-wrap gap-2">{eventOptions.map(event=><Link prefetch={false} key={event.id} aria-current={event.id===eventId?'page':undefined} className={event.id===eventId?'rounded-lg bg-violet-600 px-3 py-2 text-white':'rounded-lg border px-3 py-2'} href={href(event.id)}>{event.name}</Link>)}</nav><TimesheetControls key={eventId} eventId={eventId} userId={current.id} isAdmin={isAdmin} isResponsible={isResponsible} own={own} rows={rows||[]} names={names} copy={copy}/>{driverTotals.length>0&&<section className="space-y-3 rounded-2xl border p-4"><h2 className="text-xl font-bold">Driver</h2>{driverTotals.map(row=><article key={row.userId} className="rounded-xl border p-3"><p className="font-bold">{row.name}</p><p className="text-sm">{driverLabels.event} {duration(row.eventSeconds)} · {driverLabels.driving} {duration(row.drivingSeconds)} · {driverLabels.total} {duration(row.eventSeconds+row.drivingSeconds)} · {driverLabels.recorded}: {row.km.toFixed(1)} · {row.rides} {driverLabels.rides}{row.unmeasured>0&&<> · {row.unmeasured} {driverLabels.unmeasured}</>}</p></article>)}</section>}</main>
}
