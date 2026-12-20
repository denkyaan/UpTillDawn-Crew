import {redirect} from 'next/navigation'
import {getCurrentUser} from '@/lib/actions/auth'
import {createClient} from '@/lib/supabase/crew-server'
import {setBackstageWorkplace} from '@/lib/actions/guestlist'
import {GuestlistEntranceClient} from '@/components/crew/guestlist-entrance-client'
import {guestlistEntryList} from '@/lib/guestlist-entry-observation'
import {BackstageArtistChecklist,type ArtistChecklistRow} from '@/components/crew/backstage-artist-checklist'
import {GuestlistImportForm} from '@/components/crew/guestlist-import-form'
import {GuestlistCreateForm} from '@/components/crew/guestlist-create-form'
import {PlatformAiAssistant} from '@/components/admin/platform-ai-assistant'
import {requestUiLocale} from '@/lib/server-locale'
import {guestlistFieldCopy,guestlistScopeCopy} from '@/lib/events/guestlist-scope-copy'
import {withRequestDeadline} from '@/lib/request-deadline'
import {guestlistRequestedEvent,observeGuestlistAssignments,observeGuestlistEvents,observeGuestlistShifts,observeGuestlistWorkplaces,observeGuestlistBackstageSetting} from '@/lib/events/guestlist-event-scope'

export const dynamic='force-dynamic'

const readGuestlist=<T,>(load:(signal:AbortSignal)=>PromiseLike<T>)=>
  withRequestDeadline(4200,load).catch(()=>null)

function GuestlistReadRetry({part,message,retry}:{part:string;message:string;retry:string}){
  return <section data-guestlist-read-retry={part} data-no-translate className="space-y-2 rounded-xl border p-4">
    <p role="status">{message}</p>
    <a href="" className="inline-flex rounded-lg border px-3 py-2 font-semibold">{retry}</a>
  </section>
}

export default async function GuestlistPage({
  searchParams,
}:{
  searchParams:Promise<{event?:string;workplace?:string}>
}){
  const current=await getCurrentUser()
  if(!current)redirect('/login')
  const s=await createClient()
  const params=await searchParams
  const isAdmin=current.isAdmin===true

  let events:NonNullable<ReturnType<typeof observeGuestlistEvents>>=[]
  let eventLoadError=false
  let ownShifts:Array<{event_id:string;scheduled_start:string;scheduled_end:string;status:string;response_status:string}>=[]
  let ownResponsible:Array<{event_id:string}>=[]

  if(isAdmin){
    const result=await readGuestlist(signal=>s.from('events').select('id,name,status,start_at,end_at')
      .neq('status','archived').order('start_at').abortSignal(signal))
    const verified=observeGuestlistEvents(result)
    eventLoadError=verified===null
    if(verified)events=verified
  }else{
    const [shiftResult,responsibleResult,memberResult]=await Promise.all([
      readGuestlist(signal=>s.from('shifts').select('event_id,scheduled_start,scheduled_end,status,response_status')
        .eq('user_id',current.id).neq('status','cancelled').neq('response_status','declined').abortSignal(signal)),
      readGuestlist(signal=>s.from('responsible_assignments').select('event_id').eq('user_id',current.id).abortSignal(signal)),
      readGuestlist(signal=>s.from('event_members').select('event_id').eq('user_id',current.id).abortSignal(signal)),
    ])
    const shifts=observeGuestlistShifts(shiftResult), responsible=observeGuestlistAssignments(responsibleResult)
    const members=observeGuestlistAssignments(memberResult)
    eventLoadError=shifts===null||responsible===null||members===null
    ownShifts=(shifts??[]).filter(row=>row.status!=='cancelled'&&row.response_status!=='declined')
    ownResponsible=responsible??[]
    const allowed=new Set([...ownShifts,...ownResponsible,...(members??[])].map(row=>row.event_id))
    const ids=[...allowed]
    if(!eventLoadError&&ids.length){
      const result=await readGuestlist(signal=>s.from('events').select('id,name,status,start_at,end_at')
        .in('id',ids).neq('status','archived').order('start_at').abortSignal(signal))
      const verified=observeGuestlistEvents(result,allowed)
      eventLoadError=verified===null
      if(verified)events=verified
    }
  }

  // Opening a link is not permission to move the operator to a different guest list.
  const eventRequested=params.event!==undefined
  const requestedEvent=guestlistRequestedEvent(params.event)
  const selected=eventLoadError?null:eventRequested?events.find(event=>event.id===requestedEvent)??null:events[0]??null
  if(!selected){
    const copy=guestlistScopeCopy[await requestUiLocale()]
    return <main className="space-y-4 p-4 pb-28 md:p-8" data-guestlist-event-unavailable data-no-translate>
      <h1 className="text-3xl font-black">{copy.title}</h1>
      <p role="status" className="rounded-2xl border p-4 text-muted-foreground">{eventLoadError?copy.failed:eventRequested?copy.unavailable:copy.empty}</p>
      {eventLoadError?<a href="" className="inline-flex rounded-xl border px-4 py-3 font-bold">{copy.retry}</a>:
       events.length>0&&<form method="get" className="flex flex-col gap-2 sm:flex-row">
        <select name="event" aria-label={copy.choose} defaultValue="" required className="min-w-0 flex-1 rounded-xl border bg-background p-3">
          <option value="" disabled>{copy.choose}</option>
          {events.map(event=><option key={event.id} value={event.id}>{event.name}</option>)}
        </select>
        <button className="rounded-xl border px-4 py-3 font-bold">{copy.open}</button>
       </form>}
    </main>
  }

  const now=new Date().getTime()
  const canCheckIn=isAdmin
    || ownResponsible.some(row=>row.event_id===selected.id)
    || ownShifts.some(row=>row.event_id===selected.id&&Date.parse(row.scheduled_start)<=now&&Date.parse(row.scheduled_end)>=now)

  const settingsReads=isAdmin?Promise.all([
    readGuestlist(signal=>s.from('workplaces').select('id,name').eq('event_id',selected.id)
      .eq('is_active',true).order('name').abortSignal(signal)),
    readGuestlist(signal=>s.from('event_guestlist_settings').select('backstage_workplace_id')
      .eq('event_id',selected.id).abortSignal(signal).maybeSingle()),
  ]):null
  const [entriesResult,checklistResult,settings]=await Promise.all([
    readGuestlist(signal=>s.from('event_guestlist_entries')
      .select('id,event_id,name,entry_type,spots_total,spots_checked_in,notes,source,source_document_name,last_checked_in_at,arrival_notified_at')
      .eq('event_id',selected.id)
      .eq('is_active',true)
      .order('entry_type')
      .order('name').abortSignal(signal)),
    readGuestlist(signal=>s.from('artist_backstage_checklists')
      .select('guestlist_entry_id,event_id,drinks,hospitality_notes,drinks_ready,artist_received,drinks_ready_at,artist_received_at')
      .eq('event_id',selected.id).abortSignal(signal)),
    settingsReads,
  ])

  const verifiedEntries=entriesResult?.error===null?guestlistEntryList(entriesResult.data,selected.id):null
  const guestlistLoadError=verifiedEntries===null
  const backstageLoadError=checklistResult?.error!==null||!Array.isArray(checklistResult?.data)||
    checklistResult.data.some(row=>!row||row.event_id!==selected.id)
  const entries=verifiedEntries??[]
  const checklist=(backstageLoadError?[]:checklistResult!.data) as ArtistChecklistRow[]
  const artists=entries.filter(entry=>entry.entry_type==='artist').map(entry=>({
    id:entry.id,
    name:entry.name,
    spots_checked_in:entry.spots_checked_in,
  }))

  let workplaces:Array<{id:string;name:string}>=[]
  let workplaceContextName:string|null=null
  let backstageWorkplaceId=''
  let settingsLoadError=false
  if(settings){
    const [workplaceResult,settingsResult]=settings
    const verifiedWorkplaces=observeGuestlistWorkplaces(workplaceResult)
    const verifiedSetting=observeGuestlistBackstageSetting(settingsResult)
    settingsLoadError=verifiedWorkplaces===null||verifiedSetting===null
    workplaces=verifiedWorkplaces??[]
    const requestedWorkplace=guestlistRequestedEvent(params.workplace)
    workplaceContextName=requestedWorkplace?workplaces.find(workplace=>workplace.id===requestedWorkplace)?.name||null:null
    backstageWorkplaceId=settingsLoadError?'':verifiedSetting?.workplaceId??''
  }

  const locale=await requestUiLocale(), fields=guestlistFieldCopy[locale], copy=guestlistScopeCopy[locale]
  return <main className="mx-auto max-w-6xl space-y-6 p-4 pb-28 md:p-8">

    <header className="space-y-3">
      <div>
        <p className="text-xs font-black uppercase tracking-[.2em] text-violet-400">INKOM</p>
        <h1 className="text-3xl font-black">Inkom & Guestlist</h1>
        <p className="mt-1 text-sm text-muted-foreground">Zoek guests en artiesten snel op, registreer aankomst en stuur artiesten realtime door naar backstage.</p>
        {workplaceContextName&&<p className="mt-2 inline-flex rounded-full border px-3 py-1 text-xs font-bold text-violet-400">Werkplekmodule: {workplaceContextName}</p>}
      </div>
      <form method="get" className="flex flex-col gap-2 sm:flex-row">
        <label className="grid min-w-0 flex-1 gap-1"><span className="text-sm font-semibold">{fields.event}</span>
          <select name="event" defaultValue={selected.id} className="min-w-0 rounded-xl border bg-background p-3">
            {events.map(event=><option key={event.id} value={event.id}>{event.name}</option>)}
          </select>
        </label>
        <button className="rounded-xl border px-4 py-3 font-bold">EVENEMENT OPENEN</button>
      </form>
    </header>


    {isAdmin&&<section className="grid gap-4 lg:grid-cols-2" data-tour="guestlist-create">
      <div className="lg:col-span-2"><h2 className="text-2xl font-black">Guestlist maken & beheren</h2><p className="mt-1 text-sm text-muted-foreground">Voeg gasten en artiesten handmatig toe of importeer een bestaand bestand.</p></div>
      <article className="space-y-3 rounded-2xl border p-4">
        <h2 className="text-xl font-black">Guest of artiest toevoegen</h2>
        <GuestlistCreateForm key={selected.id} eventId={selected.id} locale={locale}>
          <input type="hidden" name="event_id" value={selected.id}/>
          <label className="grid gap-1 text-sm font-semibold">{fields.name}
            <input name="name" required maxLength={240} className="rounded-lg border bg-background p-3 font-normal"/>
          </label>
          <label className="grid gap-1 text-sm font-semibold">{fields.kind}
            <select name="entry_type" defaultValue="guest" className="rounded-lg border bg-background p-3 font-normal">
              <option value="guest">Guest</option>
              <option value="artist">Artiest</option>
            </select>
          </label>
          <div className="grid gap-1">
            <label className="grid gap-1 text-sm font-semibold">{fields.spots}
              <input name="spots" type="number" min="1" max="100" defaultValue="1" required aria-describedby="guestlist-spots-help" className="rounded-lg border bg-background p-3 font-normal"/>
            </label>
            <p id="guestlist-spots-help" className="text-xs text-muted-foreground">{fields.spotsHelp}</p>
          </div>
          <div className="grid gap-1">
            <label className="grid gap-1 text-sm font-semibold">{fields.notes}
              <input name="notes" maxLength={2000} aria-describedby="guestlist-notes-help" className="rounded-lg border bg-background p-3 font-normal"/>
            </label>
            <p id="guestlist-notes-help" className="text-xs text-muted-foreground">{fields.notesHelp}</p>
          </div>
        </GuestlistCreateForm>
      </article>

      <article className="space-y-3 rounded-2xl border p-4">
        <h2 className="text-xl font-black">Guestlist uit bestand</h2>
        <GuestlistImportForm eventId={selected.id} locale={locale}/>
      </article>

      <article className="space-y-3 rounded-2xl border p-4 lg:col-span-2">
        <h2 className="text-xl font-black">Backstage koppeling</h2>
        <p className="text-sm text-muted-foreground">Bij de eerste check-in van een artiest krijgt de verantwoordelijke van deze werkplek direct: “Artiest - naam, is aangekomen.” Dezelfde tekst wordt in de backstagechat geplaatst.</p>
        {settingsLoadError?<GuestlistReadRetry part="settings" message={copy.settingsFailed} retry={copy.retry}/>:
        <form action={setBackstageWorkplace} className="flex flex-col gap-2 sm:flex-row">
          <input type="hidden" name="event_id" value={selected.id}/>
          <label className="grid min-w-0 flex-1 gap-1"><span className="text-sm font-semibold">{fields.backstage}</span>
            <select name="workplace_id" required defaultValue={backstageWorkplaceId} className="min-w-0 rounded-xl border bg-background p-3">
              <option value="">Backstage werkplek kiezen…</option>
              {workplaces.map(workplace=><option key={workplace.id} value={workplace.id}>{workplace.name}</option>)}
            </select>
          </label>
          <button className="rounded-xl border px-4 py-3 font-bold">BACKSTAGE INSTELLEN</button>
        </form>}
      </article>
    </section>}

    {isAdmin&&<PlatformAiAssistant eventId={selected.id} contextKey="guestlist" contextLabel={'Guestlist · '+selected.name}/>}

    {guestlistLoadError?<GuestlistReadRetry part="entries" message={copy.rowsFailed} retry={copy.retry}/>:
    <GuestlistEntranceClient
      key={selected.id}
      eventId={selected.id}
      initialEntries={entries}
      canCheckIn={canCheckIn}
      canManage={isAdmin}
    />}

    {backstageLoadError?<GuestlistReadRetry part="backstage" message={copy.backstageFailed} retry={copy.retry}/>:
    !guestlistLoadError&&(isAdmin||checklist.length>0)&&<BackstageArtistChecklist
      key={'backstage-'+selected.id}
      eventId={selected.id}
      artists={artists}
      initialRows={checklist}
      canManageHospitality={isAdmin}
    />}
  </main>
}
