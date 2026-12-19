import {operationalClock} from '@/lib/events/operational-clock'
import type { SupportedUiLocale } from '@/lib/locale-preferences'
import {
  cancelShiftChange,
  claimOpenShift,
  decideShiftChange,
  requestShiftReplacement,
  requestShiftSwap,
  respondShiftChange,
} from '@/lib/actions/uptilldawn'
import { shiftChangeIsReadyForApproval, type ShiftChangeType } from '@/lib/shift-change-requests'
import {ShiftDecisionScope,ShiftRequestForm} from './shift-request-form'

export type ShiftChangeRequestView={
  id:string
  type:ShiftChangeType
  shiftId:string
  targetShiftId:string|null
  requesterId:string
  requesterName:string
  replacementUserId:string|null
  replacementName:string|null
  status:'pending'|'approved'|'rejected'|'cancelled'
  replacementResponse:'pending'|'accepted'|'declined'|'not-required'
  reason:string
  decisionReason:string|null
  sourceScheduledStart:string
  sourceScheduledEnd:string
  sourceRoleName:string
  sourceWorkplaceName:string
  targetScheduledStart:string|null
  targetScheduledEnd:string|null
  targetRoleName:string|null
  targetWorkplaceName:string|null
  isStale:boolean
}

export type ShiftReplacementCandidate={
  userId:string
  fullName:string
}

export type ShiftSwapCandidate={
  targetShiftId:string
  userId:string
  fullName:string
  workplaceName:string
  roleName:string
  scheduledStart:string
  scheduledEnd:string
}

export type ClaimableShift={
  shiftId:string
  eventName:string
  workplaceName:string
  roleName:string
  shiftKind:string
  scheduledStart:string
  scheduledEnd:string
}

export const shiftChangeCopy={
  nl:{
    heading:"Shiftwijzigingen",
    intro:"Vervanging, ruil en open diensten verlopen met expliciete bevestiging en Admin-goedkeuring.",
    pending:"Open aanvragen",
    swap:"RUIL",
    cover:"VERVANGING",
    claim:"OPEN DIENST",
    approved:"GOEDGEKEURD",
    rejected:"AFGEWEZEN",
    cancelled:"GEANNULEERD",
    stale:"VEROUDERD",
    waitingColleague:"WACHT OP COLLEGA",
    waitingAdmin:"WACHT OP ADMIN",
    swapShift:"Ruildienst",
    workplace:"Werkplek",
    reason:"Reden",
    accept:"ACCEPTEREN",
    decline:"WEIGEREN",
    cancel:"AANVRAAG ANNULEREN",
    approve:"GOEDKEUREN",
    changed:"Planning is intussen gewijzigd.",
    awaitConfirmation:"Wacht op bevestiging van de andere medewerker.",
    invalidRequest:"Deze aanvraag kan niet worden goedgekeurd.",
    rejectionReason:"Reden voor afwijzing",
    reject:"AFWIJZEN",
    openShifts:"Open diensten",
    claimReason:"Reden om deze dienst te claimen",
    available:"Ik ben beschikbaar voor deze dienst.",
    claimButton:"DIENST CLAIMEN",
    recent:"Recente beslissingen",
    hasRequest:"Er staat al een wijzigingsaanvraag open voor deze dienst.",
    requestChange:"Vervanging of ruil aanvragen",
    coverTitle:"Vervanging",
    colleague:"Collega",
    selectColleague:"Kies een collega",
    coverReason:"Reden voor vervanging",
    coverButton:"VERVANGING AANVRAGEN",
    swapTitle:"Dienst ruilen",
    swapReason:"Reden voor de ruil",
    swapButton:"DEZE RUIL AANVRAGEN",
    warning:"Planningwaarschuwing",
    retryLoad:"Opnieuw proberen",
    warningText:"Niet alle shiftwijzigingen konden worden geladen. Je bestaande planning blijft behouden. Vernieuw de pagina.",
  },
  en:{
    heading:"Shift changes",
    intro:"Cover, swaps and open shifts require confirmation and admin approval.",
    pending:"Open requests",
    swap:"SWAP",
    cover:"COVER",
    claim:"OPEN SHIFT",
    approved:"APPROVED",
    rejected:"REJECTED",
    cancelled:"CANCELLED",
    stale:"OUTDATED",
    waitingColleague:"WAITING FOR COLLEAGUE",
    waitingAdmin:"WAITING FOR ADMIN",
    swapShift:"Shift to swap",
    workplace:"Workplace",
    reason:"Reason",
    accept:"ACCEPT",
    decline:"DECLINE",
    cancel:"CANCEL REQUEST",
    approve:"APPROVE",
    changed:"The schedule has changed.",
    awaitConfirmation:"Waiting for the other crew member to confirm.",
    invalidRequest:"This request cannot be approved.",
    rejectionReason:"Reason for rejection",
    reject:"REJECT",
    openShifts:"Open shifts",
    claimReason:"Reason for claiming",
    available:"I am available for this shift.",
    claimButton:"CLAIM SHIFT",
    recent:"Recent decisions",
    hasRequest:"A change request is already open for this shift.",
    requestChange:"Request cover or a swap",
    coverTitle:"Cover",
    colleague:"Colleague",
    selectColleague:"Choose a colleague",
    coverReason:"Reason for cover",
    coverButton:"REQUEST COVER",
    swapTitle:"Swap a shift",
    swapReason:"Reason for swap",
    swapButton:"REQUEST THIS SWAP",
    warning:"Scheduling warning",
    retryLoad:"Try again",
    warningText:"Some shift changes could not load. Your schedule is unchanged. Refresh the page.",
  },
  fr:{
    heading:"Modifications de service",
    intro:"Les remplacements, échanges et services ouverts nécessitent une confirmation et l’approbation d’un administrateur.",
    pending:"Demandes en cours",
    swap:"ÉCHANGE",
    cover:"REMPLACEMENT",
    claim:"SERVICE OUVERT",
    approved:"APPROUVÉ",
    rejected:"REJETÉ",
    cancelled:"ANNULÉ",
    stale:"EXPIRÉ",
    waitingColleague:"EN ATTENTE DU COLLÈGUE",
    waitingAdmin:"EN ATTENTE D’APPROBATION",
    swapShift:"Service à échanger",
    workplace:"Poste",
    reason:"Motif",
    accept:"ACCEPTER",
    decline:"REFUSER",
    cancel:"ANNULER LA DEMANDE",
    approve:"APPROUVER",
    changed:"Le planning a changé.",
    awaitConfirmation:"En attente de la confirmation de l’autre membre de l’équipe.",
    invalidRequest:"Cette demande ne peut pas être approuvée.",
    rejectionReason:"Motif du rejet",
    reject:"REJETER",
    openShifts:"Services ouverts",
    claimReason:"Motif de la demande de service",
    available:"Je suis disponible pour ce service.",
    claimButton:"DEMANDER CE SERVICE",
    recent:"Décisions récentes",
    hasRequest:"Une demande de modification est déjà ouverte pour ce service.",
    requestChange:"Demander un remplacement ou un échange",
    coverTitle:"Remplacement",
    colleague:"Collègue",
    selectColleague:"Choisissez un collègue",
    coverReason:"Motif du remplacement",
    coverButton:"DEMANDER UN REMPLACEMENT",
    swapTitle:"Échanger un service",
    swapReason:"Motif de l’échange",
    swapButton:"DEMANDER CET ÉCHANGE",
    warning:"Avertissement de planning",
    retryLoad:"Réessayer",
    warningText:"Certaines modifications n’ont pas pu être chargées. Le planning reste inchangé. Actualisez la page.",
  },
  de:{
    heading:"Dienständerungen",
    intro:"Vertretungen, Diensttausch und offene Dienste erfordern eine Bestätigung und die Genehmigung der Administration.",
    pending:"Offene Anfragen",
    swap:"TAUSCH",
    cover:"VERTRETUNG",
    claim:"OFFENER DIENST",
    approved:"GENEHMIGT",
    rejected:"ZURÜCKGEWIESEN",
    cancelled:"STORNIERT",
    stale:"VERALTET",
    waitingColleague:"WARTET AUF RÜCKMELDUNG",
    waitingAdmin:"WARTET AUF GENEHMIGUNG",
    swapShift:"Tauschdienst",
    workplace:"Einsatzort",
    reason:"Grund",
    accept:"ANNEHMEN",
    decline:"ABLEHNEN",
    cancel:"ANFRAGE STORNIEREN",
    approve:"GENEHMIGEN",
    changed:"Der Dienstplan wurde inzwischen geändert.",
    awaitConfirmation:"Die Bestätigung durch das andere Teammitglied steht noch aus.",
    invalidRequest:"Diese Anfrage kann nicht genehmigt werden.",
    rejectionReason:"Grund für die Zurückweisung",
    reject:"ZURÜCKWEISEN",
    openShifts:"Offene Dienste",
    claimReason:"Grund für die Dienstanfrage",
    available:"Ich bin für diesen Dienst verfügbar.",
    claimButton:"DIENST BEANTRAGEN",
    recent:"Letzte Entscheidungen",
    hasRequest:"Für diesen Dienst liegt bereits eine Änderungsanfrage vor.",
    requestChange:"Vertretung oder Tausch anfragen",
    coverTitle:"Vertretung",
    colleague:"Kollege oder Kollegin",
    selectColleague:"Teammitglied auswählen",
    coverReason:"Grund für die Vertretung",
    coverButton:"VERTRETUNG ANFRAGEN",
    swapTitle:"Dienst tauschen",
    swapReason:"Grund für den Tausch",
    swapButton:"DIESEN TAUSCH ANFRAGEN",
    warning:"Hinweis zum Dienstplan",
    retryLoad:"Erneut versuchen",
    warningText:"Einige Dienständerungen konnten nicht geladen werden. Der Dienstplan bleibt unverändert. Laden Sie die Seite neu.",
  },
} as const

type ShiftChangeCopy=(typeof shiftChangeCopy)[SupportedUiLocale]

function typeLabel(type:ShiftChangeType,c:ShiftChangeCopy){
  if(type==='swap')return c.swap
  if(type==='replacement')return c.cover
  return c.claim
}

function statusLabel(row:ShiftChangeRequestView,c:ShiftChangeCopy){
  if(row.status==='approved')return c.approved
  if(row.status==='rejected')return c.rejected
  if(row.status==='cancelled')return c.cancelled
  if(row.isStale)return c.stale
  if(row.replacementResponse==='pending')return c.waitingColleague
  return c.waitingAdmin
}

export function ShiftChangeCenter({
  locale,
  userId,
  isAdmin,
  requests,
  claimableShifts,
}:{
  locale:SupportedUiLocale
  userId:string
  isAdmin:boolean
  requests:ShiftChangeRequestView[]
  claimableShifts:ClaimableShift[]
}){
  const c=shiftChangeCopy[locale]
  const pending=requests.filter(row=>row.status==='pending')
  const recent=requests.filter(row=>row.status!=='pending').slice(0,6)
  if(!pending.length&&!recent.length&&!claimableShifts.length)return null

  return <section className="space-y-4 rounded-2xl border p-4">
    <div>
      <h2 className="text-xl font-black">{c.heading}</h2>
      <p className="text-sm text-muted-foreground">{c.intro}</p>
    </div>

    {pending.length>0&&<div className="space-y-3">
      <h3 className="text-sm font-black uppercase tracking-wide">{c.pending}</h3>
      {pending.map(row=>{
        const nominee=row.replacementUserId===userId&&row.requesterId!==userId
        const valid=shiftChangeIsReadyForApproval({
          id:row.id,
          type:row.type,
          shiftId:row.shiftId,
          requesterId:row.requesterId,
          replacementUserId:row.replacementUserId,
          status:row.status,
          createdAt:0,
        })
        const ready=valid&&row.replacementResponse==='accepted'&&!row.isStale
        return <article key={row.id} className="space-y-3 rounded-xl border p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="font-bold">{typeLabel(row.type,c)} · {row.sourceWorkplaceName}</p>
              <p className="text-sm text-muted-foreground">{operationalClock(row.sourceScheduledStart,locale)} → {operationalClock(row.sourceScheduledEnd,locale)} · {row.sourceRoleName}</p>
              <p className="mt-1 text-sm">{row.requesterName}{row.replacementName?' → '+row.replacementName:''}</p>
              {row.type==='swap'&&row.targetScheduledStart&&<p className="text-sm text-muted-foreground">{c.swapShift}: {row.targetWorkplaceName||c.workplace} · {operationalClock(row.targetScheduledStart,locale)} → {operationalClock(row.targetScheduledEnd||row.targetScheduledStart,locale)}</p>}
              <p className="mt-2 text-sm text-muted-foreground">{c.reason}: {row.reason}</p>
              {row.decisionReason&&<p className="mt-1 text-sm text-muted-foreground">{row.decisionReason}</p>}
            </div>
            <span className="rounded-full border px-3 py-1 text-xs font-black">{statusLabel(row,c)}</span>
          </div>

          <ShiftDecisionScope key={row.id+':'+row.status+':'+row.replacementResponse+':'+String(row.isStale)}>
          {nominee&&row.replacementResponse==='pending'&&!row.isStale&&<div className="grid gap-2 sm:grid-cols-2">
            <ShiftRequestForm locale={locale} action={respondShiftChange}>
              <input type="hidden" name="request_id" value={row.id}/>
              <input type="hidden" name="response" value="accepted"/>
              <button className="w-full rounded-lg bg-emerald-600 p-3 font-bold text-white">{c.accept}</button>
            </ShiftRequestForm>
            <ShiftRequestForm locale={locale} action={respondShiftChange}>
              <input type="hidden" name="request_id" value={row.id}/>
              <input type="hidden" name="response" value="declined"/>
              <button className="w-full rounded-lg border border-red-500/50 p-3 font-bold text-red-600">{c.decline}</button>
            </ShiftRequestForm>
          </div>}

          {row.requesterId===userId&&<ShiftRequestForm locale={locale} action={cancelShiftChange}>
            <input type="hidden" name="request_id" value={row.id}/>
            <button className="rounded-lg border px-3 py-2 text-sm font-bold">{c.cancel}</button>
          </ShiftRequestForm>}

          {isAdmin&&<div className="grid gap-2 border-t pt-3 sm:grid-cols-2">
            <ShiftRequestForm locale={locale} action={decideShiftChange} className="grid gap-2">
              <input type="hidden" name="request_id" value={row.id}/>
              <input type="hidden" name="decision" value="approved"/>
              <button disabled={!ready} className="rounded-lg bg-violet-600 p-3 font-bold text-white disabled:opacity-40">{c.approve}</button>
              {!ready&&<p className="text-xs text-muted-foreground">{row.isStale?c.changed:!valid||row.replacementResponse!=='pending'?c.invalidRequest:c.awaitConfirmation}</p>}
            </ShiftRequestForm>
            <ShiftRequestForm locale={locale} action={decideShiftChange} className="grid gap-2">
              <input type="hidden" name="request_id" value={row.id}/>
              <input type="hidden" name="decision" value="rejected"/>
              <label className="grid gap-1">{c.rejectionReason}<input name="reason" required minLength={3} maxLength={500} className="rounded-lg border bg-background p-3"/></label>
              <button className="rounded-lg border border-red-500/50 p-3 font-bold text-red-600">{c.reject}</button>
            </ShiftRequestForm>
          </div>}
          </ShiftDecisionScope>
        </article>
      })}
    </div>}

    {!isAdmin&&claimableShifts.length>0&&<details className="rounded-xl border p-3">
      <summary className="cursor-pointer font-semibold">{c.openShifts} ({claimableShifts.length})</summary>
      <div className="mt-3 space-y-3">
        {claimableShifts.map(shift=><article key={shift.shiftId} className="rounded-lg border p-3">
          <p className="font-bold">{shift.eventName} · {shift.workplaceName}</p>
          <p className="text-sm text-muted-foreground">{operationalClock(shift.scheduledStart,locale)} → {operationalClock(shift.scheduledEnd,locale)} · {shift.roleName}</p>
          <ShiftRequestForm locale={locale} action={claimOpenShift} className="mt-3 grid items-end gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
            <input type="hidden" name="shift_id" value={shift.shiftId}/>
            <label className="grid gap-1">{c.claimReason}<input name="reason" required minLength={3} maxLength={500} defaultValue={c.available} className="rounded-lg border bg-background p-3"/></label>
            <button className="rounded-lg bg-violet-600 px-4 py-3 font-bold text-white">{c.claimButton}</button>
          </ShiftRequestForm>
        </article>)}
      </div>
    </details>}

    {recent.length>0&&<details className="rounded-xl border p-3">
      <summary className="cursor-pointer font-semibold">{c.recent}</summary>
      <div className="mt-3 space-y-2">
        {recent.map(row=><div key={row.id} className="rounded-lg border p-3 text-sm">
          <div className="flex flex-wrap justify-between gap-2">
            <span className="font-semibold">{typeLabel(row.type,c)} · {row.sourceWorkplaceName}</span>
            <span className="font-bold">{statusLabel(row,c)}</span>
          </div>
          <p className="text-muted-foreground">{row.requesterName}{row.replacementName?' → '+row.replacementName:''}</p>
          {row.decisionReason&&<p className="mt-1 text-muted-foreground">{row.decisionReason}</p>}
        </div>)}
      </div>
    </details>}
  </section>
}

export function OwnShiftChangeControls({
  locale,
  shiftId,
  replacementCandidates,
  swapCandidates,
  hasOpenRequest,
}:{
  locale:SupportedUiLocale
  shiftId:string
  replacementCandidates:ShiftReplacementCandidate[]
  swapCandidates:ShiftSwapCandidate[]
  hasOpenRequest:boolean
}){
  const c=shiftChangeCopy[locale]
  if(hasOpenRequest)return <p className="mt-3 rounded-lg border p-3 text-sm text-muted-foreground">{c.hasRequest}</p>
  if(!replacementCandidates.length&&!swapCandidates.length)return null

  return <details className="mt-3 rounded-lg border p-3">
    <summary className="cursor-pointer text-sm font-semibold">{c.requestChange}</summary>
    <div className="mt-3 grid gap-4 lg:grid-cols-2">
      {replacementCandidates.length>0&&<ShiftRequestForm locale={locale} action={requestShiftReplacement} className="grid gap-2 rounded-lg border p-3">
        <p className="font-semibold">{c.coverTitle}</p>
        <input type="hidden" name="shift_id" value={shiftId}/>
        <label className="grid gap-1">{c.colleague}<select aria-label={c.colleague} name="replacement_user_id" required className="rounded-lg border bg-background p-3">
          <option value="">{c.selectColleague}</option>
          {replacementCandidates.map(candidate=><option key={candidate.userId} value={candidate.userId}>{candidate.fullName}</option>)}
        </select></label>
        <label className="grid gap-1">{c.coverReason}<textarea name="reason" required minLength={3} maxLength={500} className="min-h-20 rounded-lg border bg-background p-3"/></label>
        <button className="rounded-lg border p-3 font-bold">{c.coverButton}</button>
      </ShiftRequestForm>}

      {swapCandidates.length>0&&<div className="grid gap-2 rounded-lg border p-3">
        <p className="font-semibold">{c.swapTitle}</p>
        {swapCandidates.map(candidate=><ShiftRequestForm locale={locale} key={candidate.targetShiftId} action={requestShiftSwap} className="grid gap-2 rounded-lg border p-3">
          <input type="hidden" name="shift_id" value={shiftId}/>
          <input type="hidden" name="target_shift_id" value={candidate.targetShiftId}/>
          <input type="hidden" name="replacement_user_id" value={candidate.userId}/>
          <p className="text-sm font-semibold">{candidate.fullName} · {candidate.workplaceName}</p>
          <p className="text-xs text-muted-foreground">{operationalClock(candidate.scheduledStart,locale)} → {operationalClock(candidate.scheduledEnd,locale)} · {candidate.roleName}</p>
          <label className="grid gap-1">{c.swapReason}<textarea name="reason" required minLength={3} maxLength={500} className="min-h-20 rounded-lg border bg-background p-3"/></label>
          <button className="rounded-lg border p-3 font-bold">{c.swapButton}</button>
        </ShiftRequestForm>)}
      </div>}
    </div>
  </details>
}
