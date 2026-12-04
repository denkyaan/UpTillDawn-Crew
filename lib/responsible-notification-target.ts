const canonicalUuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function notificationTargetId(value:unknown):string|null {
 return typeof value==="string"&&canonicalUuid.test(value)?value.toLowerCase():null
}

type ResponsibleTargetRow={id:string;event_id:string|null;workplace_id:string|null}
type ResponsibleTargetScope={event?:unknown;workplace?:unknown}

// This only chooses from the caller's already-authorized visible rows; the
// requested ID and context are never used as inputs to a privileged read.
export function findResponsibleNotificationTarget<Row>(
 visible:readonly Row[],id:string|null,scope:ResponsibleTargetScope,entity:(row:Row)=>ResponsibleTargetRow|null|undefined,
):Row|undefined {
 if(!id)return undefined
 const event=notificationTargetId(scope.event)
 const workplace=notificationTargetId(scope.workplace)
 if((scope.event!==undefined&&!event)||(scope.workplace!==undefined&&!workplace))return undefined
 return visible.find(row=>{
  const item=entity(row)
  return item?.id===id
    &&(!event||item.event_id===event)
    &&(!workplace||item.workplace_id===workplace)
 })
}

export const responsibleNotificationUnavailable={
 nl:"Deze melding is niet beschikbaar binnen je huidige werkcontext. Hieronder staat wat je wel kunt openen.",
 fr:"Cette notification n’est pas disponible dans votre contexte de travail actuel. Les éléments accessibles sont affichés ci-dessous.",
 en:"This notification is not available in your current work context. Available items are shown below.",
 de:"Diese Meldung ist in deinem aktuellen Arbeitskontext nicht verfügbar. Unten findest du die verfügbaren Einträge.",
} as const
