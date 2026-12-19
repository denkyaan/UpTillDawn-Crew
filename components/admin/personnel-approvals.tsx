import Image from 'next/image'
import { getCurrentUser } from '@/lib/actions/auth'
import { createClient } from '@/lib/supabase/crew-server'
import { approvePersonnelAccount } from '@/lib/actions/uptilldawn'
import { nlRole } from '@/lib/ui-nl'
import { PendingSubmitButton } from '@/components/ui/pending-submit-button'
import {PersonnelTwoRoleEditor,type AssignableRole} from '@/components/admin/personnel-two-role-editor'
import {loadPersonnelDirectoryPhotos,readPersonnelDirectory} from '@/lib/crew/personnel-directory-read'
import {readPersonnelRolePages,readPersonnelRoleSnapshots} from '@/lib/crew/personnel-approval-role-read'
import {personnelRoleRevision,personnelRoleRecoveryCopy} from '@/lib/personnel-role-revision'
import {personnelApprovalRecoveryCopy} from '@/lib/personnel-workspace'
import {requestUiLocale} from '@/lib/server-locale'
import {translateQaBotName} from '@/lib/ui-translation-catalog-app'

export type PersonnelApprovalSearch={feedback?:string;user?:string;focus?:string}

export async function PersonnelApprovals({params,origin='admin'}:{params:PersonnelApprovalSearch;origin?:'admin'|'administration'}) {
  const current=await getCurrentUser()
  if(!current?.isAdmin)return null
  const s=await createClient()
  const locale=await requestUiLocale()
  const [{data,error},roleReads]=await Promise.all([
   readPersonnelDirectory(signal=>s.rpc('upt_admin_personnel_details_v2').retry(false).abortSignal(signal)),
   readPersonnelRoleSnapshots(signal=>Promise.all([
    readPersonnelRolePages(signal,(from,to)=>s.from('portal_role_assignments').select('user_id,portal,role',{count:'exact'})
     .eq('approved',true).is('revoked_at',null).in('portal',['promotion','administration'])
     .in('role',['promoter','administrative_staff']).order('user_id').order('portal').order('role')
     .range(from,to).retry(false).abortSignal(signal),row=>row.user_id+':'+row.portal+':'+row.role),
    readPersonnelRolePages(signal,(from,to)=>s.from('upt_organization_leadership').select('slot,user_id',{count:'exact'})
     .order('slot').range(from,to).retry(false).abortSignal(signal),row=>row.slot),
    readPersonnelRolePages(signal,(from,to)=>s.from('upt_personnel_role_slots').select('user_id,role_one,role_two,updated_at',{count:'exact'})
     .order('user_id').range(from,to).retry(false).abortSignal(signal),row=>row.user_id),
   ]))
  ])
  const copy=personnelRoleRecoveryCopy[locale]
  const approvalIssue=params.feedback==='approval_unconfirmed'||params.feedback==='profile_gate_unconfirmed'
   ? <p data-no-translate role="alert" className="rounded-xl border p-3">{personnelApprovalRecoveryCopy[locale][params.feedback]}</p>:null
  const roleUnavailable=<div data-no-translate className="space-y-2 rounded-xl border p-3">
    <p role="alert">{copy.unavailable}</p><a href="" className="underline">{copy.reload}</a>
  </div>
  if(error||!Array.isArray(data)||data.some(person=>!person||typeof person.id!=='string'||
   typeof person.approved!=='boolean'||(person.full_name!=null&&typeof person.full_name!=='string'))){
   return <main className="mx-auto max-w-6xl space-y-4 p-4 pb-28 md:p-8">
    <h1 className="text-3xl font-black">Goedkeuringen</h1>
    {approvalIssue}
    <div role="alert" className="space-y-2 rounded-xl border p-4">
     <p>Accountaanvragen konden niet worden geladen.</p><a href="" className="underline">Opnieuw proberen</a>
    </div>
   </main>
  }
  const approved=data.filter(person=>person.approved===true&&person.account_blocked!==true)
  const rolePair=(person:(typeof approved)[number]):{one:AssignableRole;two:AssignableRole|null;revision:string}|null=>{
    if(!roleReads)return null
    const [activeAssignments,positions,savedRoles]=roleReads
    const saved=savedRoles.find(row=>row.user_id===person.id)
    if(saved){
     const revision=personnelRoleRevision(saved.updated_at)
     return revision?{one:saved.role_one as AssignableRole,two:saved.role_two as AssignableRole|null,revision}:null
    }
    const slot=positions.find(row=>row.user_id===person.id)?.slot
    const one:AssignableRole=slot==='head'?'head':slot==='left_hand'?'left_hand':slot==='right_hand'?'right_hand'
      :person.role==='admin'&&person.id===current.id?'head':person.role==='responsible_lead'?'responsible_lead':'staff'
    const matches=activeAssignments.filter(row=>row.user_id===person.id)
    const two:AssignableRole|null=matches.some(row=>row.portal==='promotion'&&row.role==='promoter')?'promotion'
      :slot?null:matches.some(row=>row.portal==='administration'&&row.role==='administrative_staff')?'administration':null
    return {one,two,revision:'none'}
  }
  const pending=data.filter(person=>person.approved===false&&person.account_blocked!==true).sort((a,b)=>Number(b.id===params.user)-Number(a.id===params.user))

  const photos=await loadPersonnelDirectoryPhotos(pending,(paths,expiresIn)=>
   s.storage.from('profile-photos').createSignedUrls(paths,expiresIn))

  return <main className="mx-auto max-w-6xl space-y-5 p-4 pb-28 md:p-8">
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <p className="text-xs font-black uppercase tracking-[.2em] text-violet-400">TOEGANG</p>
        <h1 className="text-3xl font-black">Goedkeuringen</h1>
        <p className="mt-1 text-sm text-muted-foreground">Keur nieuwe accounts goed en beheer hier Rol 1, Rol 2 en alle organisatiebevoegdheden voor goedgekeurde medewerkers.</p>
      </div>
      <span className="rounded-full border px-3 py-2 text-sm font-black">{pending.length} openstaand</span>
    </header>

    {approvalIssue}
    {params.feedback==='roles_saved'&&<p role="status" className="rounded-xl border border-emerald-500/40 p-3 font-semibold text-emerald-600">Rol gewijzigd en bevoegdheden bijgewerkt.</p>}
    {params.feedback==='approved'&&<p role="status" className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 font-semibold text-emerald-600">Account goedgekeurd. De gebruiker heeft nu toegang en ontvangt hiervan een melding.</p>}
    {!pending.length&&<p className="rounded-2xl border p-5 text-muted-foreground">Er zijn geen openstaande accountaanvragen.</p>}

    <div className="grid gap-3">{pending.map(person=>{const focused=person.id===params.user;return <article id={focused?'approval-focus':undefined} key={person.id} className={'rounded-2xl border p-4 '+(focused?'border-violet-500/70 ring-1 ring-violet-500/20':'')}>
      <div className="flex flex-col gap-4 md:flex-row md:items-start">
        <div className="relative grid h-20 w-20 shrink-0 place-items-center overflow-hidden rounded-xl border bg-muted text-xl font-black">
          {photos[person.id]
            ? <Image src={photos[person.id]!} alt="" fill sizes="80px" unoptimized className="object-cover"/>
            : (person.full_name||'?').trim().charAt(0).toUpperCase()}
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-black">{translateQaBotName(person.full_name,locale)||'Naam ontbreekt'}</h2>
          <p className="break-all text-sm text-muted-foreground">{person.email||'Geen e-mail'}</p>
          <p className="mt-1 text-sm text-muted-foreground">Voorgestelde rol: {nlRole(person.role)}</p>
          <details className="mt-3 rounded-xl border p-3">
            <summary className="cursor-pointer font-semibold">Registratiegegevens controleren</summary>
            <dl className="mt-3 grid gap-2 text-sm md:grid-cols-2">
              <div><dt className="text-muted-foreground">Telefoon</dt><dd>{person.phone_number||'—'}</dd></div>
              <div><dt className="text-muted-foreground">Geboortedatum</dt><dd>{person.date_of_birth||'—'}</dd></div>
              <div className="md:col-span-2"><dt className="text-muted-foreground">Adres</dt><dd>{person.home_address||'—'}</dd></div>
            </dl>
          </details>
        </div>
        <form action={approvePersonnelAccount} className="grid min-w-0 gap-2 md:min-w-[290px]">
          <input type="hidden" name="user_id" value={person.id}/>
          <input type="hidden" name="personnel_origin" value={origin}/>
          <label className="grid gap-1 text-sm font-semibold">Initiële rol
            <select name="role" defaultValue={person.role} className="rounded-xl border bg-background p-3">
              <option value="staff">Personeel</option>
              <option value="responsible_lead">Verantwoordelijke</option>

            </select>
          </label>
          <p className="text-xs text-muted-foreground">Na goedkeuring wordt toegang onmiddellijk actief en ontvangt de gebruiker een melding.</p>
          <PendingSubmitButton pendingLabel="GOEDKEUREN…" className="rounded-xl bg-emerald-700 p-3 font-black text-white">ACCOUNT GOEDKEUREN</PendingSubmitButton>
        </form>
      </div>
    </article>})}</div>
    <section className="space-y-4" aria-label="Rollen en bevoegdheden">
      <header><h2 className="text-xl font-bold">Rollen en bevoegdheden</h2>
      <p className="text-sm text-muted-foreground">Alle goedgekeurde medewerkers hebben hier één of maximaal twee rollen. Hoofdadmin, Linkerhand en Rechterhand beheer je met dezelfde twee rolvelden — zonder extra beheermenu.</p></header>
      {!roleReads&&roleUnavailable}
      {approved.map(person=>{
       const role=rolePair(person)
       return <article key={person.id} id={person.id===params.user?'approval-user-focus':undefined} className="space-y-2 rounded-2xl border p-4">
        <div><h3 className="font-bold">{translateQaBotName(person.full_name,locale)||'Naam ontbreekt'}</h3>
         <p className="break-all text-xs text-muted-foreground">{person.email||'Geen e-mail'}</p></div>
        {role?<details className="rounded-xl border p-3" open={person.id===params.user?true:undefined}><summary className="cursor-pointer text-sm font-semibold">Rollen beheren · {role.one}{role.two?` + ${role.two}`:""}</summary><PersonnelTwoRoleEditor key={role.revision} userId={person.id} roleOne={role.one} roleTwo={role.two} revision={role.revision} locale={locale} origin={origin}/></details>:roleReads?roleUnavailable:null}
       </article>
      })}
    </section>
  </main>
}
