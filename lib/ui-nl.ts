const statuses:Record<string,string> = {
    draft: "Concept",
    published: "Gepubliceerd",
    scheduled: "Gepland",
    confirmed: "Bevestigd",
    active: "Actief",
    archived: "Gearchiveerd",
    pending: "In afwachting",
    approved: "Goedgekeurd",
    rejected: "Afgewezen",
    cancelled: "Geannuleerd",
    open: "Open",
    acknowledged: "Erkend",
    resolved: "Opgelost",
    not_started: "Niet gestart",
    in_progress: "Bezig",
    completed: "Voltooid",
    synced: "Gesynchroniseerd",
    failed: "Mislukt",
    conflict: "Conflict",
    incident: "Incident",
    task: "Taak",
    message: "Bericht",
    check_ins: "Inklokken",
    check_outs: "Uitklokken",
    briefing: "Instructie",
    info: "Informatie",
    suspended: "Geschorst",
    private: "Privé",
    organization: "Organisatie",
    event: "Evenement",
    workplace: "Werkplek",
}

const roles:Record<string,string> = {
    staff: "Personeel",
    employee: "Personeel",
    responsible: "Verantwoordelijke",
    responsible_lead: "Verantwoordelijke",
    admin: "Beheerder",
}

export function nlStatus(value: string | null | undefined) {
  if (!value) return ""
  const key = value.trim().toLowerCase().replaceAll(" ", "_")
  return Object.hasOwn(statuses,key)?statuses[key]:value
}

export function nlRole(value: string | null | undefined) {
  if (!value) return ""
  return Object.hasOwn(roles,value)?roles[value]:value
}
