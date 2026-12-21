import type {Locale} from "./i18n"

const crew={
 nl:{
  title:"Mijn planning en uren",nav:"Crewoverzicht",note:"Bekijk je diensten, registraties en materiaal op één plek.",
  shifts:"Mijn diensten",checkIns:"Check-ins",hours:"Gewerkte uren",timesheets:"Timesheets",equipment:"Materiaal",
  timesheetsLoading:"Timesheets laden…",equipmentLoading:"Materiaal laden…",shift:"Dienst",from:"Van",to:"tot",
  event:"Evenement",shiftReadOnly:"Shiftbevestigingen zijn tijdelijk alleen-lezen in deze versie.",
  ownCheckIns:"Mijn check-ins",request:"Aanvraag",requested:"Aangevraagd",decided:"Beslist",
  requestNote:"Gebruik de bestaande GPS/QR-controle om een nieuwe check-in aan te vragen.",
  workRecords:"Mijn werkregistraties",workRecord:"Werkregistratie",start:"Start",end:"Einde",
  breaksLoading:"Pauze en uren laden…",hoursNote:"De officiële goedkeuring van uren en overuren verloopt via de timesheets.",
 },
 fr:{
  title:"Mon planning et mes heures",nav:"Espace équipe",note:"Retrouvez vos services, pointages et matériel au même endroit.",
  shifts:"Mes services",checkIns:"Pointages",hours:"Heures travaillées",timesheets:"Relevés d’heures",equipment:"Matériel",
  timesheetsLoading:"Chargement des relevés d’heures…",equipmentLoading:"Chargement du matériel…",shift:"Service",from:"De",to:"à",
  event:"Événement",shiftReadOnly:"La confirmation des services est temporairement en lecture seule dans cette version.",
  ownCheckIns:"Mes pointages d’entrée",request:"Demande",requested:"Demandé",decided:"Décision",
  requestNote:"Utilisez le contrôle GPS/QR existant pour demander un nouveau pointage.",
  workRecords:"Mes enregistrements de travail",workRecord:"Enregistrement de travail",start:"Début",end:"Fin",
  breaksLoading:"Chargement des pauses et des heures…",hoursNote:"Les heures et heures supplémentaires sont officiellement approuvées dans les relevés d’heures.",
 },
 en:{
  title:"My schedule and work hours",nav:"Crew overview",note:"View your shifts, time records and equipment in one place.",
  shifts:"My shifts",checkIns:"Check-ins",hours:"Hours worked",timesheets:"Timesheets",equipment:"Equipment",
  timesheetsLoading:"Loading timesheets…",equipmentLoading:"Loading equipment…",shift:"Shift",from:"From",to:"to",
  event:"Event",shiftReadOnly:"Shift confirmations are temporarily read-only in this version.",
  ownCheckIns:"My check-ins",request:"Request",requested:"Requested",decided:"Decided",
  requestNote:"Use the existing GPS/QR check to request a new check-in.",
  workRecords:"My work time records",workRecord:"Work time record",start:"Start",end:"End",
  breaksLoading:"Loading breaks and work hours…",hoursNote:"Official time and overtime approval takes place in the timesheets.",
 },
 de:{
  title:"Mein Dienstplan und meine Arbeitszeit",nav:"Teamübersicht",note:"Sieh deine Schichten, Zeiterfassungen und Ausrüstung an einem Ort.",
  shifts:"Meine Schichten",checkIns:"Check-ins",hours:"Geleistete Arbeitszeit",timesheets:"Stundenzettel",equipment:"Ausrüstung",
  timesheetsLoading:"Stundenzettel werden geladen…",equipmentLoading:"Ausrüstung wird geladen…",shift:"Schicht",from:"Von",to:"bis",
  event:"Veranstaltung",shiftReadOnly:"Schichtbestätigungen sind in dieser Version vorübergehend schreibgeschützt.",
  ownCheckIns:"Meine Check-ins",request:"Antrag",requested:"Beantragt",decided:"Entschieden",
  requestNote:"Nutze die bestehende GPS-/QR-Prüfung, um einen neuen Check-in zu beantragen.",
  workRecords:"Meine Zeiterfassungen",workRecord:"Zeiterfassung",start:"Beginn",end:"Ende",
  breaksLoading:"Pausen und Arbeitszeit werden geladen…",hoursNote:"Arbeitszeit und Überstunden werden offiziell in den Stundenzetteln genehmigt.",
 },
} as const

const statuses={
 pending:["In afwachting","En attente","Pending","Ausstehend"],
 scheduled:["Gepland","Planifié","Scheduled","Geplant"],
 confirmed:["Bevestigd","Confirmé","Confirmed","Bestätigt"],
 approved:["Goedgekeurd","Approuvé","Approved","Genehmigt"],
 rejected:["Afgewezen","Refusé","Rejected","Abgelehnt"],
 accepted:["Aanvaard","Accepté","Accepted","Angenommen"],
 declined:["Geweigerd","Refusé","Declined","Abgelehnt"],
 cancelled:["Geannuleerd","Annulé","Cancelled","Abgesagt"],
 active:["Actief","Actif","Active","Aktiv"],
 stopped:["Gestopt","Arrêté","Stopped","Gestoppt"],
 completed:["Voltooid","Terminé","Completed","Abgeschlossen"],
 open:["Open","Ouvert","Open","Offen"],
 closed:["Gesloten","Fermé","Closed","Geschlossen"],
} as const

export function crewWorkspaceCopy(locale:Locale){return crew[locale]}
export function crewWorkStatus(value:string,locale:Locale){
 return Object.hasOwn(statuses,value)?statuses[value as keyof typeof statuses][({nl:0,fr:1,en:2,de:3} as const)[locale]]:value
}
