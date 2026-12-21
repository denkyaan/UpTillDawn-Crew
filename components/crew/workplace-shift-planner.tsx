
import {shiftResponseWindow} from '@/lib/crew/shift-response-window'
import {RosterReasonTextarea} from '@/components/crew/roster-reason-textarea'
import {driverTripShiftState,isDriverWorkplaceName} from '@/lib/operations/driver-trip-shift-observation'
import {operationalClock} from '@/lib/events/operational-clock'
import type { SupportedUiLocale } from '@/lib/locale-preferences'
import {shiftPlanCopy} from '@/lib/crew/shift-plan-copy'
import {ConfirmedWriteForm} from '@/components/crew/task-create-form'
import {DateInput} from '@/components/crew/date-input'
import {assignAvailableCrewShift,cancelShift,confirmShift,declineShift,reassignShift,updateShift} from '@/lib/actions/uptilldawn'
import { OwnShiftChangeControls, type ShiftReplacementCandidate, type ShiftSwapCandidate } from '@/components/crew/shift-change-controls'
import {ShiftDecisionScope,ShiftRequestForm} from '@/components/crew/shift-request-form'
import {DriverTransportForm} from '@/components/crew/driver-transport-form'

const editShiftCopy={
 nl:['DIENST OPSLAAN','Dienst opgeslagen.','De dienst is niet gewijzigd. Controleer de uren en overlap.'],
 fr:['ENREGISTRER LE SERVICE','Service enregistré.','Le service n’a pas été modifié. Vérifiez les heures et les chevauchements.'],
 en:['SAVE SHIFT','Shift saved.','The shift was not changed. Check its times and overlaps.'],
 de:['SCHICHT SPEICHERN','Schicht gespeichert.','Die Schicht wurde nicht geändert. Prüfe Zeiten und Überschneidungen.'],
} as const

export type WorkplacePlannerPerson={
 id:string
 fullName:string
 eventAvailable:boolean
 setupAvailable:boolean
 breakdownAvailable:boolean
}

export type WorkplacePlannerShift={
 id:string
 workplaceId:string
 userId:string
 roleName:string
 shiftKind:'event'|'setup'|'breakdown'
 scheduledStart:string
 scheduledEnd:string
 status:string
 responseStatus:string
 responseReason?:string|null
 confirmedAt?:string|null
 overlapAllowed:boolean
}

const availabilityCopy={
 nl:['Beschikbaarheid tijdelijk niet beschikbaar. Bestaande diensten blijven zichtbaar.','Beschikbaarheid opnieuw laden'],
 fr:['Les disponibilités sont temporairement indisponibles. Les services existants restent visibles.','Recharger les disponibilités'],
 en:['Availability is temporarily unavailable. Existing shifts remain visible.','Reload availability'],
 de:['Die Verfügbarkeit ist vorübergehend nicht verfügbar. Bestehende Schichten bleiben sichtbar.','Verfügbarkeit neu laden'],
} as const

export function WorkplaceShiftPlanner({
 workplaceId,
 eventId,
 isAdmin,
 currentUserId,
 requestNow,
 defaultStart,
 defaultEnd,
 workplaceName,
 people,
 shifts,
 locale,
 replacementCandidatesByShift,
 swapCandidatesByShift,
 openRequestShiftIds,
 driverArtists=[],
 driverArtistsUnavailable=false,
 availabilityUnavailable=false,
 staffIdentityUnavailable=false,
 assignedNames,
}:{
 workplaceId:string
 eventId:string
 isAdmin:boolean
 currentUserId:string
 requestNow:string
 defaultStart?:string
 defaultEnd?:string
 workplaceName:string
 people:WorkplacePlannerPerson[]
 shifts:WorkplacePlannerShift[]
 locale:SupportedUiLocale
 replacementCandidatesByShift:Map<string,ShiftReplacementCandidate[]>
 swapCandidatesByShift:Map<string,ShiftSwapCandidate[]>
 openRequestShiftIds:string[]
 driverArtists?:Array<{id:string;name:string}>
 driverArtistsUnavailable?:boolean
 availabilityUnavailable?:boolean
 staffIdentityUnavailable?:boolean
 assignedNames?:Map<string,string>
}){
 const canManageShifts=isAdmin&&!staffIdentityUnavailable
 const nameById=new Map(assignedNames)
 for(const person of people)nameById.set(person.id,person.fullName)

 return <section className="rounded-xl border p-3">
  <div className="flex flex-wrap items-center justify-between gap-2">
   <div>
    <p className="font-semibold">Planning & diensten</p>
    <p className="text-xs text-muted-foreground">Personeel, werkuren en rol rechtstreeks aan deze werkplaats koppelen.</p>
   </div>
   <span className="rounded-full border px-2 py-1 text-xs font-bold">{shifts.length} DIENST{shifts.length===1?'':'EN'}</span>
  </div>

  {canManageShifts&&availabilityUnavailable&&<div data-planning-availability-unavailable data-no-translate className="mt-3 rounded-lg border border-amber-500/40 p-3 text-sm">
   <p role="status">{availabilityCopy[locale][0]}</p>
   <a href="" className="mt-2 inline-flex rounded-lg border px-3 py-2 font-semibold">{availabilityCopy[locale][1]}</a>
  </div>}
  {canManageShifts&&!availabilityUnavailable&&people.length>0&&<details className="mt-3 rounded-lg border border-violet-500/30 p-3">
   <summary className="cursor-pointer font-semibold">Personeel + uren toevoegen</summary>
   <ConfirmedWriteForm createAction={assignAvailableCrewShift} messages={shiftPlanCopy(locale)} timeoutMs={15_000}
    submitLabel="PERSONEEL & UREN TOEVOEGEN" submitClassName="rounded-lg bg-violet-600 p-3 font-bold text-white md:col-span-2" className="mt-3 grid gap-2 md:grid-cols-2">
    <input type="hidden" name="event_id" value={eventId}/>
    <input type="hidden" name="workplace_id" value={workplaceId}/>
    <select name="user_id" required className="rounded-lg border bg-background p-3">
     <option value="">Personeelslid…</option>
     {people.map(person=><option key={person.id} value={person.id}>
      {person.fullName} · {[
       person.eventAvailable?'event':null,
       person.setupAvailable?'opbouw':null,
       person.breakdownAvailable?'afbouw':null,
      ].filter(Boolean).join('/')||'geen beschikbaarheid'}
     </option>)}
    </select>
    {/bar|toog/i.test(workplaceName)
     ? <select name="role_name" required defaultValue="" className="rounded-lg border bg-background p-3">
        <option value="">Positie…</option>
        <option value="Bar">Bar</option>
        <option value="Toog">Toog</option>
       </select>
     : <input name="role_name" defaultValue="Personeel" maxLength={200} className="rounded-lg border bg-background p-3"/>}
    <select name="shift_kind" defaultValue="event" className="rounded-lg border bg-background p-3">
     <option value="event">Evenement</option>
     <option value="setup">Opbouw</option>
     <option value="breakdown">Afbouw</option>
    </select>
    <label className="flex items-center gap-2 rounded-lg border px-3">
     <input type="checkbox" name="overlap_allowed"/> Overlap toestaan
    </label>
    <DateInput name="start" initial={defaultStart}/>
    <DateInput name="end" initial={defaultEnd}/>
   </ConfirmedWriteForm>
  </details>}

  {!availabilityUnavailable&&!people.length&&canManageShifts&&<p className="mt-3 rounded-lg border border-dashed p-3 text-sm text-muted-foreground">Nog niemand heeft beschikbaarheid voor dit evenement aangeduid.</p>}

  <div className="mt-3 space-y-2">
   {shifts.map(shift=>{
    const {canConfirm,canChange}=shiftResponseWindow(shift,requestNow)
    const hasOpenRequest=openRequestShiftIds.includes(shift.id)
    return <article key={shift.id} className="rounded-lg border p-3">
    <ShiftDecisionScope key={JSON.stringify([shift.userId,shift.status,shift.responseStatus,shift.confirmedAt])}>
    <div className="flex flex-wrap items-start justify-between gap-3">
     <div>
      <p className="font-semibold">{nameById.get(shift.userId)||'Personeelslid'}</p>
      <p className="text-sm text-muted-foreground">
       {operationalClock(shift.scheduledStart,locale)} → {operationalClock(shift.scheduledEnd,locale)}
      </p>
      <p className="text-xs text-muted-foreground">
       {shift.shiftKind==='setup'?'Opbouw':shift.shiftKind==='breakdown'?'Afbouw':'Evenement'} · {shift.roleName}
      </p>
     </div>
     <div className="flex flex-wrap gap-2">
      <span className="rounded-full border px-2 py-1 text-xs font-bold">{shift.status.toUpperCase()}</span>
      <span className="rounded-full border px-2 py-1 text-xs font-bold">{shift.responseStatus==='accepted'?'BEVESTIGD':shift.responseStatus==='declined'?'GEWEIGERD':'WACHT OP REACTIE'}</span>
     </div>
    </div>

    {shift.userId===currentUserId&&shift.status!=='cancelled'&&<div className="mt-3 space-y-2">
     {shift.responseStatus==='accepted'&&shift.confirmedAt
      ? <p className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 text-sm font-semibold">SHIFT BEVESTIGD</p>
      : shift.responseStatus==='declined'
        ? <div className="space-y-2 rounded-lg border border-red-500/40 bg-red-500/5 p-3">
            <p className="text-sm font-semibold text-red-600">SHIFT GEWEIGERD</p>
            {shift.responseReason&&<p className="text-sm text-muted-foreground">{shift.responseReason}</p>}
            {canConfirm&&<ShiftRequestForm action={confirmShift} locale={locale} planning>
             <input type="hidden" name="shift_id" value={shift.id}/>
             <button className="w-full rounded-lg border p-3 font-bold">ALSNOCH BEVESTIGEN</button>
            </ShiftRequestForm>}
          </div>
        : canConfirm&&<div className="space-y-2">
            <ShiftRequestForm action={confirmShift} locale={locale} planning>
             <input type="hidden" name="shift_id" value={shift.id}/>
             <button className="w-full rounded-lg bg-violet-600 p-3 font-bold text-white">SHIFT BEVESTIGEN</button>
            </ShiftRequestForm>
            {canChange&&<details className="rounded-lg border p-3">
             <summary className="cursor-pointer text-sm font-semibold">Ik kan deze dienst niet uitvoeren</summary>
             <ShiftRequestForm action={declineShift} locale={locale} planning className="mt-3 grid gap-2">
              <input type="hidden" name="shift_id" value={shift.id}/>
              <RosterReasonTextarea locale={locale} max={500} placeholder="Reden van weigering" className="rounded-lg border bg-background p-3"/>
              <button className="rounded-lg border border-red-500/50 p-3 font-bold text-red-600">DIENST WEIGEREN</button>
             </ShiftRequestForm>
            </details>}
          </div>}
    </div>}

    {!isAdmin&&shift.userId===currentUserId&&shift.status!=='cancelled'&&shift.responseStatus!=='declined'&&(canChange||hasOpenRequest)&&<OwnShiftChangeControls
      locale={locale}
      shiftId={shift.id}
      replacementCandidates={replacementCandidatesByShift.get(shift.id)||[]}
      swapCandidates={swapCandidatesByShift.get(shift.id)||[]}
      hasOpenRequest={hasOpenRequest}
    />}

    {canManageShifts&&isDriverWorkplaceName(workplaceName)&&driverTripShiftState(shift.status,shift.responseStatus)==='eligible'&&<DriverTransportForm shiftId={shift.id} artists={driverArtists} artistsUnavailable={driverArtistsUnavailable}/>}

    {canManageShifts&&shift.status!=='cancelled'&&<details className="mt-3 rounded-lg border p-3">
     <summary className="cursor-pointer text-sm font-semibold">Dienst bewerken</summary>
     <ConfirmedWriteForm createAction={updateShift} keepValues timeoutMs={15_000}
      messages={{...shiftPlanCopy(locale),saved:editShiftCopy[locale][1],errors:{...shiftPlanCopy(locale).errors,action_failed:editShiftCopy[locale][2]}}}
      submitLabel={editShiftCopy[locale][0]} submitClassName="rounded-lg border p-3 font-bold" className="mt-3 grid gap-2 md:grid-cols-2">
      <input type="hidden" name="shift_id" value={shift.id}/>
      {/bar|toog/i.test(workplaceName)
       ? <select name="role_name" required defaultValue={shift.roleName} className="rounded-lg border bg-background p-3">
          {/* Keep roles assigned outside this planner from silently defaulting to Bar. */}
          {shift.roleName&&shift.roleName!=='Bar'&&shift.roleName!=='Toog'&&<option value={shift.roleName}>{shift.roleName}</option>}
          <option value="Bar">Bar</option>
          <option value="Toog">Toog</option>
         </select>
       : <input name="role_name" required maxLength={200} defaultValue={shift.roleName} className="rounded-lg border bg-background p-3"/>}
      <select name="shift_kind" defaultValue={shift.shiftKind} className="rounded-lg border bg-background p-3">
       <option value="event">Evenement</option>
       <option value="setup">Opbouw</option>
       <option value="breakdown">Afbouw</option>
      </select>
      <DateInput name="start" initial={shift.scheduledStart}/>
      <DateInput name="end" initial={shift.scheduledEnd}/>
      <label className="flex items-center gap-2"><input type="checkbox" name="overlap_allowed" defaultChecked={shift.overlapAllowed}/> Overlap toestaan</label>
     </ConfirmedWriteForm>
     {canConfirm&&!availabilityUnavailable&&people.some(person=>person.id!==shift.userId)&&<div className="mt-3 border-t pt-3">
      <p className="text-sm font-semibold">Personeelslid herplannen</p>
      <ShiftRequestForm action={reassignShift} locale={locale} planning className="mt-2 grid gap-2 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
       <input type="hidden" name="shift_id" value={shift.id}/>
       <select name="user_id" required className="rounded-lg border bg-background p-3">
        <option value="">Nieuw personeelslid…</option>
        {people.filter(person=>person.id!==shift.userId).map(person=><option key={person.id} value={person.id}>{person.fullName}</option>)}
       </select>
       <input name="reason" required minLength={3} maxLength={500} placeholder="Reden herplanning" className="rounded-lg border bg-background p-3"/>
       <button className="rounded-lg border px-4 py-3 font-bold">HERPLAN DIENST</button>
      </ShiftRequestForm>
     </div>}
     <ShiftRequestForm action={cancelShift} locale={locale} planning className="mt-2 grid gap-2 sm:grid-cols-[1fr_auto]">
      <input type="hidden" name="shift_id" value={shift.id}/>
      <input name="reason" maxLength={500} placeholder="Reden annulering (optioneel)" className="rounded-lg border bg-background p-3"/>
      <button className="rounded-lg border border-red-500/50 px-4 py-3 font-bold text-red-600">DIENST ANNULEREN</button>
     </ShiftRequestForm>
    </details>}
    </ShiftDecisionScope>
   </article>})}
   {!shifts.length&&<p className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground">Nog geen diensten ingepland voor deze werkplaats.</p>}
  </div>
 </section>
}
