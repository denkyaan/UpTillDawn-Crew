const timestamp=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/

export function personnelRoleRevision(value:unknown){
 return typeof value==='string'&&timestamp.test(value)&&Number.isFinite(Date.parse(value))?value:null
}

/** Preserve database precision; converting to Date loses sub-millisecond revisions. */
export function expectedPersonnelRoleRevision(value:unknown):string|null|undefined {
 return value==='none'?null:personnelRoleRevision(value)??undefined
}

export function confirmedPersonnelRolePair(value:unknown,first:string,second:string|null):boolean{
 if(!value||typeof value!=='object'||Array.isArray(value))return false
 const row=value as Record<string,unknown>
 return row.roleOne===first&&row.roleTwo===second
}

export const personnelRoleRecoveryCopy={
 nl:{unavailable:'De rollen konden niet volledig worden geladen. Herlaad deze pagina voordat je rollen wijzigt.',stale:'De rollen zijn intussen gewijzigd. Herlaad de pagina en controleer de huidige rollen voordat je opnieuw opslaat.',unconfirmed:'Opslaan is niet bevestigd. Controleer de huidige rollen.',reload:'Rollen herladen'},
 fr:{unavailable:'Impossible de charger tous les rôles. Rechargez la page avant de les modifier.',stale:'Les rôles ont changé entre-temps. Rechargez la page et vérifiez les rôles actuels avant de réessayer.',unconfirmed:'Enregistrement non confirmé. Vérifiez les rôles actuels.',reload:'Recharger les rôles'},
 en:{unavailable:'The roles could not be loaded in full. Reload this page before changing roles.',stale:'The roles have changed. Reload this page and check the current roles before saving again.',unconfirmed:'Saving was not confirmed. Check the current roles.',reload:'Reload roles'},
 de:{unavailable:'Die Rollen konnten nicht vollständig geladen werden. Lade die Seite neu, bevor du Rollen änderst.',stale:'Die Rollen wurden inzwischen geändert. Lade die Seite neu und prüfe die aktuellen Rollen vor dem Speichern.',unconfirmed:'Speichern nicht bestätigt. Prüfe die aktuellen Rollen.',reload:'Rollen neu laden'},
} as const
