import type {Locale} from "./i18n"
const text={
 nl:{title:"Verantwoordelijke · werkpostplanning",event:"Evenement",reviewLoading:"Check-ins laden…",
  adminEmpty:"Geen toegewezen evenementen. Je kunt openstaande check-ins en check-outs hieronder beoordelen.",
  noAssignments:"Geen actieve werkpostverantwoordelijkheid zichtbaar.",note:"Je ziet alleen teamgegevens waarvoor je toegang hebt.",
  shifts:"Diensten per werkpost",shift:"Dienst",workplace:"Werkplek",readOnly:"De personeelsregistratie kan hier niet worden gewijzigd."},
 fr:{title:"Responsable · planning des postes",event:"Événement",reviewLoading:"Chargement des pointages…",
  adminEmpty:"Aucun événement attribué. Vous pouvez examiner les pointages en attente ci-dessous.",
  noAssignments:"Aucune responsabilité de poste active.",note:"Seules les données d’équipe auxquelles vous avez accès sont affichées.",
  shifts:"Services par poste",shift:"Service",workplace:"Poste",readOnly:"L’enregistrement du personnel ne peut pas être modifié ici."},
 en:{title:"Supervisor · workplace schedule",event:"Event",reviewLoading:"Loading attendance reviews…",
  adminEmpty:"No assigned events. You can review pending check-ins and check-outs below.",
  noAssignments:"No active workplace responsibility.",note:"Only team data you have access to is shown.",
  shifts:"Shifts by workplace",shift:"Shift",workplace:"Workplace",readOnly:"Staff records cannot be changed here."},
 de:{title:"Verantwortliche · Arbeitsplatzplanung",event:"Veranstaltung",reviewLoading:"Zeiterfassungsprüfungen werden geladen…",
  adminEmpty:"Keine Veranstaltungen zugewiesen. Offene Check-ins und Check-outs kannst du unten prüfen.",
  noAssignments:"Keine aktive Arbeitsplatzverantwortung.",note:"Es werden nur Teamdaten angezeigt, auf die du Zugriff hast.",
  shifts:"Schichten nach Arbeitsplatz",shift:"Schicht",workplace:"Arbeitsplatz",readOnly:"Personalregistrierungen können hier nicht geändert werden."},
} as const
export function responsibleCopy(locale:Locale){return text[locale]}
