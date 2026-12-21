import type { SupportedUiLocale } from './locale-preferences.ts'

type ScopeRow={event_id:string;workplace_id:string|null;user_id:string|null;shift_id:string|null}
type Alert=ScopeRow&{kind:string}
type Approval=ScopeRow&{kind:'in'|'out';id:string}

export function operationalAlertPhase(kind:string){
 if(kind==='late-check-in'||kind==='no-show')return 'in'
 if(kind==='missing-checkout'||kind==='shift-overrun')return 'out'
 return null
}

export function findOperationalAlertApproval(alert:Alert,approvals:readonly Approval[]){
 const phase=operationalAlertPhase(alert.kind)
 if(!phase||!alert.user_id||!alert.workplace_id||!alert.shift_id)return null
 const matches=approvals.filter(item=>item.kind===phase&&item.event_id===alert.event_id&&
  item.workplace_id===alert.workplace_id&&item.user_id===alert.user_id&&item.shift_id===alert.shift_id)
 return matches.length===1?matches[0]:null
}

export function visibleOperationsAlerts<T extends {event_id:string;workplace_id:string|null}>(
 alerts:readonly T[],eventId:string|null,
){
 return eventId?alerts.filter(alert=>alert.event_id===eventId):alerts.slice()
}

const copy={
 nl:{checkIn:'Controleer of de medewerker aanwezig is. Vraag zo nodig om de starturen in te dienen.',checkOut:'Controleer of de medewerker nog werkt. Vraag zo nodig om de stopuren in te dienen.',pending:'Er staat al een aanvraag klaar voor goedkeuring.',open:'Open aanvraag',unavailable:'De aanvraagstatus is niet beschikbaar. Controleer die opnieuw voordat je om een nieuwe aanvraag vraagt.'},
 fr:{checkIn:'Vérifiez si la personne est présente. Si nécessaire, demandez-lui de déclarer son heure de début.',checkOut:'Vérifiez si la personne travaille encore. Si nécessaire, demandez-lui de déclarer son heure de fin.',pending:'Une demande est déjà en attente d’approbation.',open:'Ouvrir la demande',unavailable:'Le statut de la demande est indisponible. Vérifiez-le avant de demander une nouvelle déclaration.'},
 en:{checkIn:'Check whether the crew member is present. If needed, ask them to submit their start time.',checkOut:'Check whether the crew member is still working. If needed, ask them to submit their end time.',pending:'A request is already waiting for approval.',open:'Open request',unavailable:'The request status is unavailable. Check it again before asking for a new request.'},
 de:{checkIn:'Prüfen Sie, ob das Teammitglied anwesend ist. Bitten Sie es bei Bedarf, die Startzeit einzureichen.',checkOut:'Prüfen Sie, ob das Teammitglied noch arbeitet. Bitten Sie es bei Bedarf, die Endzeit einzureichen.',pending:'Ein Antrag wartet bereits auf Genehmigung.',open:'Antrag öffnen',unavailable:'Der Antragsstatus ist nicht verfügbar. Prüfen Sie ihn erneut, bevor Sie einen neuen Antrag anfordern.'},
} satisfies Record<SupportedUiLocale,Record<'checkIn'|'checkOut'|'pending'|'open'|'unavailable',string>>

export function operationalAlertFollowup(locale:SupportedUiLocale,phase:'in'|'out',pending:boolean,unavailable=false){
 const labels=copy[locale]
 return {detail:unavailable?labels.unavailable:pending?labels.pending:phase==='in'?labels.checkIn:labels.checkOut,open:labels.open}
}
