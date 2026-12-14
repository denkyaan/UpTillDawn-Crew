"use client"

import { useEffect, useId, useMemo, useState } from "react"
import { activeUiLocale, LANGUAGE_APPLIED_EVENT, type SupportedUiLocale } from "@/lib/locale-preferences"

export type AssignmentEvent = { id: string; name: string }
export type AssignmentWorkplace = { id: string; name: string; event_id: string }
export type AssignmentPerson = { id: string; full_name: string | null }
export type AssignmentMembership = { event_id: string; workplace_id: string | null; user_id: string }

const copy={
  nl:{event:'Evenement',workplace:'Werkplek',person:'Medewerker',people:'Medewerkers',optional:'Laat leeg om het hele evenement te kiezen.',required:'Kies de werkplek waarvoor dit geldt.'},
  fr:{event:'Événement',workplace:'Poste de travail',person:'Membre de l’équipe',people:'Membres de l’équipe',optional:'Laissez vide pour choisir l’ensemble de l’événement.',required:'Choisissez le poste de travail concerné.'},
  en:{event:'Event',workplace:'Workstation',person:'Crew member',people:'Crew members',optional:'Leave blank to choose the whole event.',required:'Choose the workstation this applies to.'},
  de:{event:'Veranstaltung',workplace:'Arbeitsplatz',person:'Teammitglied',people:'Teammitglieder',optional:'Lass das Feld leer, um die ganze Veranstaltung zu wählen.',required:'Wähle den zutreffenden Arbeitsplatz.'},
} as const

export function AssignmentScopeFields({
  events,
  workplaces,
  people,
  memberships,
  isAdmin,
  showEventSelect = isAdmin,
  requirePerson = true,
  workplaceRequired = false,
  multiplePeople = false,
  availability = [],
  defaultEventId = "",
  defaultWorkplaceId = "",
  defaultPersonId = "",
}: {
  events: AssignmentEvent[]
  workplaces: AssignmentWorkplace[]
  people: AssignmentPerson[]
  memberships: AssignmentMembership[]
  isAdmin: boolean
  showEventSelect?: boolean
  requirePerson?: boolean
  workplaceRequired?: boolean
  multiplePeople?: boolean
  availability?: Array<{ event_id: string; user_id: string }>
  defaultEventId?: string
  defaultWorkplaceId?: string
  defaultPersonId?: string
}) {
  const validDefaultWorkplaceId = workplaces.some(workplace => workplace.id === defaultWorkplaceId && events.some(event => event.id === workplace.event_id) && (!defaultEventId || workplace.event_id === defaultEventId)) ? defaultWorkplaceId : ""
  const workplaceEventId = validDefaultWorkplaceId ? workplaces.find(workplace => workplace.id === validDefaultWorkplaceId)?.event_id || "" : ""
  const validDefaultEventId = events.some(event => event.id === defaultEventId)
    ? defaultEventId
    : events.some(event => event.id === workplaceEventId)
      ? workplaceEventId
      : ""
  const validDefaultPersonId = people.some(person => person.id === defaultPersonId) ? defaultPersonId : ""
  const [eventId, setEventId] = useState(validDefaultEventId)
  const [workplaceId, setWorkplaceId] = useState(validDefaultWorkplaceId)
  const [personId, setPersonId] = useState(validDefaultPersonId)
  const [locale,setLocale]=useState<SupportedUiLocale>('nl'),workplaceHelp=useId()
  useEffect(()=>{
    const apply=()=>setLocale(activeUiLocale())
    apply();window.addEventListener(LANGUAGE_APPLIED_EVENT,apply)
    return()=>window.removeEventListener(LANGUAGE_APPLIED_EVENT,apply)
  },[])
  const fields=copy[locale]


  const visibleWorkplaces = useMemo(
    () => eventId
      ? workplaces.filter(workplace => workplace.event_id === eventId)
      : workplaces,
    [eventId, workplaces],
  )

  const effectiveEventId = workplaceId
    ? visibleWorkplaces.find(workplace => workplace.id === workplaceId)?.event_id || eventId
    : eventId

  const allowedUserIds = useMemo(() => {
    if (!effectiveEventId) return new Set<string>()

    const base = new Set(
      memberships
        .filter(member =>
          member.event_id === effectiveEventId
          && (
            !workplaceId
            || member.workplace_id === null
            || member.workplace_id === workplaceId
          )
        )
        .map(member => member.user_id),
    )

    if (!availability.length) return base

    const can = new Set(
      availability
        .filter(item => item.event_id === effectiveEventId)
        .map(item => item.user_id),
    )

    return new Set([...base].filter(userId => can.has(userId)))
  }, [availability, effectiveEventId, memberships, workplaceId])

  const visiblePeople = people.filter(person => allowedUserIds.has(person.id))

  return <>
    {showEventSelect && <label className="grid gap-1"><span className="text-sm font-semibold">{fields.event}</span><select
      name="event_id"
      required={!workplaceId}
      value={eventId}
      onChange={event => {
        setEventId(event.target.value)
        setWorkplaceId("")
        setPersonId("")
      }}
      className="border bg-background p-3"
    >
      <option value="">Evenement…</option>
      {events.map(event => <option key={event.id} value={event.id}>{event.name}</option>)}
    </select></label>}

    <div className="grid gap-1"><label className="grid gap-1"><span className="text-sm font-semibold">{fields.workplace}</span><select
      name="workplace_id"
      aria-describedby={workplaceHelp}
      required={workplaceRequired}
      value={workplaceId}
      onChange={event => {
        setWorkplaceId(event.target.value)
        setPersonId("")
      }}
      className="border bg-background p-3"
    >
      {showEventSelect
        ? <option value="">{workplaceRequired?'Werkplek…':'Geheel evenement'}</option>
        : <option value="">Werkplek…</option>}
      {visibleWorkplaces.map(workplace => {
        const eventName = events.find(event => event.id === workplace.event_id)?.name
        return <option key={workplace.id} value={workplace.id}>
          {eventName ? `${eventName} — ` : ""}{workplace.name}
        </option>
      })}
    </select></label>
      <p id={workplaceHelp} className="text-xs text-muted-foreground">{workplaceRequired?fields.required:fields.optional}</p>
    </div>

    {requirePerson && (multiplePeople
      ? <fieldset className="grid gap-2 rounded-xl border p-3">
          <legend className="px-1 text-sm font-semibold">{fields.people}</legend>
          {!effectiveEventId
            ? <p className="text-sm text-muted-foreground">Kies eerst een evenement.</p>
            : !visiblePeople.length
              ? <p className="text-sm text-muted-foreground">Geen toegevoegde medewerkers die hebben aangeduid dat ze kunnen.</p>
              : <div className="grid max-h-56 gap-2 overflow-y-auto sm:grid-cols-2">
                  {visiblePeople.map(person => <label key={person.id} className="flex items-center gap-2 rounded-lg border p-3">
                    <input type="checkbox" name="user_id" value={person.id}/>
                    <span>{person.full_name || "Naam ontbreekt"}</span>
                  </label>)}
                </div>}
        </fieldset>
      : <label className="grid gap-1"><span className="text-sm font-semibold">{fields.person}</span><select
          name="user_id"
          required
          disabled={!effectiveEventId && !workplaceId}
          className="border bg-background p-3 disabled:opacity-50"
          value={allowedUserIds.has(personId) ? personId : ""}
          onChange={event => setPersonId(event.target.value)}
        >
          <option value="">Medewerker…</option>
          {visiblePeople.map(person =>
            <option key={person.id} value={person.id}>{person.full_name || "Naam ontbreekt"}</option>,
          )}
        </select></label>)}
  </>
}
