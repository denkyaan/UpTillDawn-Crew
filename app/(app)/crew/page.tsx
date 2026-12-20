
import {operationalClock} from '@/lib/events/operational-clock'
import {loadPersonnelDirectoryPhotos,readPersonnelDirectoryPages,readPersonnelProfilePages} from '@/lib/crew/personnel-directory-read'
import Image from 'next/image'
import { createClient } from '@/lib/supabase/crew-server'
import { redirect } from 'next/navigation'
import { getCurrentUser } from '@/lib/actions/auth'
import { setPersonnelBlock } from '@/lib/actions/personnel'
import { nlRole } from '@/lib/ui-nl'
import { PersonnelBlockForm } from '@/components/admin/personnel-block-form'
import { requestUiLocale } from '@/lib/server-locale'
import { PersonnelDeleteButton } from '@/components/admin/personnel-delete-button'

export const dynamic='force-dynamic'
const crewDirectoryCopy={
 nl:{heading:'Personeel',staffError:'Personeelslijst kon niet worden geladen.',adminError:'Personeelsgegevens konden niet worden geladen.',retry:'Opnieuw proberen',noColleagues:'Geen medewerkers beschikbaar in je personeelslijst.',active:(n:number)=>`${n} actief`,shifts:(n:number)=>`${n} komende shifts`,tasks:(n:number)=>`${n} openstaande toewijzingen`,shiftsUnknown:'Komende shifts niet beschikbaar',tasksUnknown:'Openstaande toewijzingen niet beschikbaar',portalsUnknown:'Portaalrollen niet beschikbaar',reason:'Reden voor blokkering (optioneel)',reasonHelp:'Noteer waarom je de toegang van deze medewerker blokkeert.'},
 fr:{heading:'Personnel',staffError:'Impossible de charger la liste du personnel.',adminError:'Impossible de charger les données du personnel.',retry:'Réessayer',noColleagues:'Aucun membre du personnel disponible dans votre liste.',active:(n:number)=>`${n} en service`,shifts:(n:number)=>`${n} services à venir`,tasks:(n:number)=>`${n} missions ouvertes`,shiftsUnknown:'Services à venir indisponibles',tasksUnknown:'Missions ouvertes indisponibles',portalsUnknown:'Rôles des portails indisponibles',reason:'Motif du blocage (facultatif)',reasonHelp:'Indiquez pourquoi vous bloquez l’accès de cette personne.'},
 en:{heading:'Staff',staffError:'Could not load the staff directory.',adminError:'Could not load staff details.',retry:'Try again',noColleagues:'No staff members are available in your directory.',active:(n:number)=>`${n} active`,shifts:(n:number)=>`${n} upcoming shifts`,tasks:(n:number)=>`${n} open assignments`,shiftsUnknown:'Upcoming shifts unavailable',tasksUnknown:'Open assignments unavailable',portalsUnknown:'Portal roles unavailable',reason:'Reason for blocking (optional)',reasonHelp:'Explain why you are blocking this staff member’s access.'},
 de:{heading:'Personal',staffError:'Die Personalliste konnte nicht geladen werden.',adminError:'Personaldaten konnten nicht geladen werden.',retry:'Erneut versuchen',noColleagues:'In deiner Personalliste sind keine Mitarbeitenden verfügbar.',active:(n:number)=>`${n} aktiv`,shifts:(n:number)=>`${n} anstehende Schichten`,tasks:(n:number)=>`${n} offene Zuweisungen`,shiftsUnknown:'Anstehende Schichten nicht verfügbar',tasksUnknown:'Offene Zuweisungen nicht verfügbar',portalsUnknown:'Portalrollen nicht verfügbar',reason:'Grund für die Sperre (optional)',reasonHelp:'Gib an, warum du den Zugang dieser Person sperrst.'},
} as const

export default async function Page({searchParams}:{searchParams?:Promise<{user?:string}>}){
  const params=searchParams?await searchParams:{}
  const current=await getCurrentUser()
  if(!current)redirect('/login')
  const s=await createClient()
  const isAdmin=current.isAdmin===true
  const locale=await requestUiLocale()
  const t=crewDirectoryCopy[locale]
  const retryLink=<a href="" className="inline-flex rounded-lg border px-3 py-2 text-sm font-semibold" data-no-translate>{t.retry}</a>

  if(!isAdmin){
    const {data:crew,error}=await readPersonnelProfilePages((from,to,signal)=>s.rpc('upt_crew_directory',undefined,{count:'exact'})
      .order('full_name',{nullsFirst:false}).order('id').range(from,to).retry(false).abortSignal(signal))
    if(error||!Array.isArray(crew))return <main className="mx-auto max-w-4xl space-y-4 p-4 md:p-8" data-no-translate><h1 className="text-3xl font-black">{t.heading}</h1><div className="space-y-2 rounded-xl border p-4"><p role="alert">{t.staffError}</p>{retryLink}</div></main>
    const photos=await loadPersonnelDirectoryPhotos(crew,(paths,expiresIn)=>s.storage.from('profile-photos').createSignedUrls(paths,expiresIn))
    return <main className="mx-auto max-w-4xl space-y-5 p-4 pb-28 md:p-8">
      <div><h1 className="text-3xl font-black">Personeel</h1><p className="text-sm text-muted-foreground">Contactgegevens van personeel waarmee je operationeel kunt samenwerken.</p></div>
      {crew.length===0&&<p data-no-translate>{t.noColleagues}</p>}
      <div className="grid gap-3 sm:grid-cols-2">{(crew||[]).map(member=><article key={member.id} className="flex items-center gap-4 rounded-2xl border p-4">
        <div className="relative grid h-16 w-16 shrink-0 place-items-center overflow-hidden rounded-xl border bg-muted text-xl font-black">{photos[member.id]?<Image src={photos[member.id]!} alt="" fill sizes="64px" unoptimized className="object-cover"/>:(member.full_name||'?').trim().charAt(0).toUpperCase()}</div>
        <div className="min-w-0"><h2 className="truncate font-bold">{member.full_name||'Naam ontbreekt'}</h2>{member.phone_number?<a href={`tel:${member.phone_number}`} className="break-all text-sm underline">{member.phone_number}</a>:<p className="text-sm text-muted-foreground">Geen telefoonnummer</p>}</div>
      </article>)}</div>
    </main>
  }

  const directoryNow=new Date().toISOString()
  const [{data,error},{data:shiftRows,error:shiftError},{data:taskRows,error:taskError},{data:portalAssignments,error:portalError}]=await Promise.all([
    readPersonnelProfilePages((from,to,signal)=>s.rpc('upt_admin_personnel_details_v2',undefined,{count:'exact'})
      .order('full_name',{nullsFirst:false}).order('email',{nullsFirst:false}).order('id').range(from,to).retry(false).abortSignal(signal)),
    readPersonnelDirectoryPages((from,to,signal)=>s.from('shifts')
      .select('id,user_id,event_id,workplace_id,role_name,scheduled_start,scheduled_end,status,response_status,events(name),workplaces(name)',{count:'exact'})
      .neq('status','cancelled')
      .gte('scheduled_end',directoryNow)
      .order('scheduled_start').order('id').range(from,to).retry(false).abortSignal(signal)),
    readPersonnelDirectoryPages((from,to,signal)=>s.from('task_assignments').select('id,user_id,status',{count:'exact'})
      .neq('status','COMPLETED').order('id').range(from,to).retry(false).abortSignal(signal)),
    readPersonnelDirectoryPages((from,to,signal)=>s.from('portal_role_assignments')
      .select('id,user_id,portal,role,approved,revoked_at',{count:'exact'})
      .order('id').range(from,to).retry(false).abortSignal(signal)),
  ])
  if(error||!Array.isArray(data))return <main className="mx-auto max-w-7xl space-y-4 p-4 md:p-8" data-no-translate><h1 className="text-3xl font-black">{t.heading}</h1><div className="space-y-2 rounded-xl border p-4"><p role="alert">{t.adminError}</p>{retryLink}</div></main>
  const shiftsLoaded=!shiftError&&Array.isArray(shiftRows)
  const tasksLoaded=!taskError&&Array.isArray(taskRows)
  const portalsLoaded=!portalError&&Array.isArray(portalAssignments)
  const partialDirectory=!shiftsLoaded||!tasksLoaded||!portalsLoaded
  const active=data.filter(person=>person.approved===true&&person.account_blocked!==true).length
  const crew=data.filter(person=>person.approved===true||person.account_blocked===true).sort((a,b)=>Number(b.id===params.user)-Number(a.id===params.user))
  const photos=await loadPersonnelDirectoryPhotos(crew,(paths,expiresIn)=>s.storage.from('profile-photos').createSignedUrls(paths,expiresIn))
  const shiftsByUser=new Map<string,typeof shiftRows>()
  for(const shift of shiftsLoaded?shiftRows:[]){
    const currentRows=shiftsByUser.get(shift.user_id)||[]
    currentRows.push(shift)
    shiftsByUser.set(shift.user_id,currentRows)
  }
  const taskCount=new Map<string,number>()
  for(const task of tasksLoaded?taskRows:[])taskCount.set(task.user_id,(taskCount.get(task.user_id)||0)+1)
  const portalsByUser=new Map<string,NonNullable<typeof portalAssignments>>()
  for(const assignment of portalsLoaded?portalAssignments:[]){
    if(!assignment.approved||assignment.revoked_at)continue
    const entries=portalsByUser.get(assignment.user_id)||[]
    entries.push(assignment)
    portalsByUser.set(assignment.user_id,entries)
  }

  return <main className="mx-auto max-w-7xl space-y-5 p-4 pb-28 md:p-8">
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <p className="text-xs font-black uppercase tracking-[.2em] text-violet-400">TEAMBEHEER</p>
        <h1 className="text-3xl font-black">Personeel</h1>
        <p className="mt-1 text-sm text-muted-foreground">Beheer goedgekeurde medewerkers, rollen, toegang, contactgegevens en komende planning. Nieuwe accounts staan onder Goedkeuringen.</p>
      </div>
      <span className="rounded-full border px-3 py-2 text-sm font-black"><span data-no-translate>{t.active(active)}</span></span>
    </header>

    {partialDirectory&&<div className="space-y-2 rounded-xl border border-amber-500 p-4" data-no-translate>
      <ul className="space-y-1 text-sm" role="status">{!shiftsLoaded&&<li>{t.shiftsUnknown}</li>}{!tasksLoaded&&<li>{t.tasksUnknown}</li>}{!portalsLoaded&&<li>{t.portalsUnknown}</li>}</ul>
      {retryLink}
    </div>}
    <div className="grid gap-4 xl:grid-cols-2">{crew.map(person=>{
      const own=person.id===current.id
      const future=shiftsByUser.get(person.id)||[]
      const next=future[0]
      const focused=person.id===params.user
      const assignedPortals=portalsLoaded?portalsByUser.get(person.id)||[]:[]
      return <article id={focused?'personnel-focus':undefined} key={person.id} className={'rounded-2xl border p-4 '+(focused?'border-violet-500/70 ring-1 ring-violet-500/20':'')}>
        <div className="flex gap-4">
          <div className="relative grid h-20 w-20 shrink-0 place-items-center overflow-hidden rounded-xl border bg-muted text-xl font-black">{photos[person.id]?<Image src={photos[person.id]!} alt="" fill sizes="80px" unoptimized className="object-cover"/>:(person.full_name||'?').trim().charAt(0).toUpperCase()}</div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2"><h2 className="text-lg font-black">{person.full_name||'Naam ontbreekt'}</h2>{person.account_blocked&&<span className="rounded-full border border-red-500/50 px-2 py-1 text-xs font-black text-red-500">GEBLOKKEERD</span>}</div>
            <p className="break-all text-sm text-muted-foreground">{person.email||'Geen e-mail'}</p>
            <p className="text-sm text-muted-foreground">{nlRole(person.role)}{assignedPortals.length>0&&<> · {assignedPortals.map(a=>a.portal==="promotion"?"Promotie":a.portal==="administration"?"Administratie":a.role==="event_responsible"?"Evenementverantwoordelijke":"Evenementpersoneel").join(" · ")}</>} · <span data-no-translate>{shiftsLoaded?t.shifts(future.length):t.shiftsUnknown}</span> · <span data-no-translate>{tasksLoaded?t.tasks(taskCount.get(person.id)||0):t.tasksUnknown}</span></p>
          </div>
        </div>

        {next&&<div className="mt-4 rounded-xl border p-3 text-sm">
          <b>Volgende shift</b>
          <p className="text-muted-foreground">{next.events?.name||'Evenement'} · {next.workplaces?.name||'Werkplek'} · {operationalClock(next.scheduled_start,locale)}</p>
        </div>}

        <details className="mt-4 rounded-xl border p-3">
          <summary className="cursor-pointer font-semibold">Personeelsgegevens & historiek</summary>
          <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
            <div><dt className="text-muted-foreground">Telefoon</dt><dd>{person.phone_number||'—'}</dd></div>
            <div><dt className="text-muted-foreground">Geboortedatum</dt><dd>{person.date_of_birth||'—'}</dd></div>
            <div className="sm:col-span-2"><dt className="text-muted-foreground">Adres</dt><dd>{person.home_address||'—'}</dd></div>
            <div><dt className="text-muted-foreground">Rijksregisternummer</dt><dd>{person.national_register_number||'—'}</dd></div>
            <div><dt className="text-muted-foreground">IBAN</dt><dd>{person.iban||'—'}</dd></div>
          </dl>
          {future.length>0&&<div className="mt-4 space-y-2"><b className="text-sm">Komende shifts</b>{future.slice(0,5).map(shift=><div key={shift.id} className="rounded-lg border p-2 text-xs"><b>{shift.events?.name||'Evenement'} · {shift.workplaces?.name||'Werkplek'}</b><p className="text-muted-foreground">{operationalClock(shift.scheduled_start,locale)} → {operationalClock(shift.scheduled_end,locale)} · {shift.role_name}</p></div>)}</div>}
        </details>


        <div className="mt-4 grid gap-3">

          <div className="space-y-2 rounded-xl border p-3">
            {own?<p className="text-xs text-muted-foreground">Je eigen beheeraccount kan hier niet worden geblokkeerd, gedegradeerd of verwijderd.</p>:<PersonnelBlockForm userId={person.id} blocked={person.account_blocked===true} locale={locale}
                reasonLabel={t.reason} reasonHelp={t.reasonHelp} save={setPersonnelBlock}/>}
            {!own&&<div><PersonnelDeleteButton userId={person.id} name={person.full_name||'Naam ontbreekt'}/><p className="mt-1 text-xs text-muted-foreground">Alleen gebruiken wanneer het account echt moet verdwijnen. Operationele auditgegevens blijven waar vereist behouden.</p></div>}
          </div>
        </div>
      </article>
    })}</div>
  </main>
}
