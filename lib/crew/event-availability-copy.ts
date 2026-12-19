export const availabilityUnconfirmedCopy={
 nl:['Opslaan kon niet worden bevestigd. Controleer je beschikbaarheid voordat je opnieuw opslaat.','Beschikbaarheid controleren'],
 fr:['L’enregistrement n’a pas pu être confirmé. Vérifiez votre disponibilité avant de réessayer.','Vérifier la disponibilité'],
 en:['Saving could not be confirmed. Check your availability before trying again.','Check availability'],
 de:['Das Speichern konnte nicht bestätigt werden. Prüfe deine Verfügbarkeit vor einem erneuten Versuch.','Verfügbarkeit prüfen'],
} as const

const saved={nl:'Beschikbaarheid opgeslagen.',fr:'Disponibilité enregistrée.',en:'Availability saved.',de:'Verfügbarkeit gespeichert.'} as const
export function availabilityFormCopy(locale:keyof typeof saved){
 const [unknown,refresh]=availabilityUnconfirmedCopy[locale]
 return {saved:saved[locale],unknown,refresh}
}
