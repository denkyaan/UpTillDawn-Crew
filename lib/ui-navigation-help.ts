import type {UiFieldHelp} from './ui-field-help'

const FEATURE_HELP:Record<string,UiFieldHelp>={
 overview:{label:'Overzicht',description:'Centrale actiequeue met live operationele signalen, goedkeuringen, problemen en directe vervolgstappen.'},
 events:{label:'Evenementen',description:'Beheer de volledige eventlevenscyclus, briefing, readiness, documenten, afsluiting en archief.'},
 operations:{label:'Werkuren',description:'Beheer live werkuren, pauzes, check-in/out, correcties, timesheets en Excel-export.'},
 shifts:{label:'Diensten',description:'Geplande diensten en dienstbevestigingen. Voor admin geïntegreerd in Werkplaatsen & shifts.'},
 workplaces:{label:'Werkplaatsen & shifts',description:'Plan werkplekken, verantwoordelijken, personeel en shifts; open hier ook inventaris en inkommodules per werkplek.'},
 tasks:{label:'Taken',description:'Maak, wijs toe en volg operationele taken op, inclusief deadlines, checklists en escalaties.'},
 inventory:{label:'Inventaris',description:'Beheer materiaal en voorraad per werkplek, meld ontbrekend of beschadigd materiaal en bewaak minimumvoorraad.'},
 guestlist:{label:'Inkom & Guestlist',description:'Operationele inkommodule voor guests en artiesten, gekoppeld aan de betreffende werkplek.'},
 sales:{label:'Sales',description:'Volg eventomzet, merch, kassa/tokens, betaalmethodes, refunds en kasverschillen op.'},
 briefings:{label:'Briefing',description:'Beheer event- en werkplekbriefings, bevestigingen, checklists en reminders vanuit het evenement.'},
 personnel:{label:'Goedkeuringen',description:'Behandel uitsluitend nieuwe accountaanvragen en kies de initiële rol voordat toegang wordt verleend.'},
 chat:{label:'Chats',description:'Algemene, event- en werkplekcommunicatie met unread-status en contextuele navigatie.'},
 crew:{label:'Personeel',description:'Beheer goedgekeurd personeel, rollen, toegang, profielinformatie, toekomstige shifts en operationele historiek.'},
 incidents:{label:'Help',description:'Centrale hulp- en incidentqueue met erkenning, escalatie, opvolging en oplossing.'},
 emergency:{label:'Noodinformatie',description:'Noodprocedures en kritieke eventinformatie die snel beschikbaar moet zijn.'},
 documents:{label:'Documenten',description:'Documenten en bestanden die aan evenementen of werkplekken gekoppeld zijn.'},
 exports:{label:'Excel',description:'Exporteer goedgekeurde en gelockte werkuren; voor admin geïntegreerd in Werkuren.'},
 platform:{label:'Platformbeheer',description:'Geavanceerde automatisering, rollouts, recovery, AI, rapportage en technische configuratie onder Beheer.'},
 settings:{label:'Beheer',description:'Centrale beheerhub voor profiel, taal, notificaties, automatiseringen, platforminstellingen, audit en geavanceerd beheer.'},
}

export function humanizeTechnicalKey(key:string){
 return key
  .replace(/_/g,' ')
  .replace(/\b\w/g,letter=>letter.toUpperCase())
}

export function featureHelp(key:string,label?:string):UiFieldHelp{
 return FEATURE_HELP[key]||{
  label:label||humanizeTechnicalKey(key),
  description:'Onderdeel van de app. De instellingen hieronder bepalen voor wie het zichtbaar en bruikbaar is.',
 }
}
