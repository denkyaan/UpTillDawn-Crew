import type {SupportedUiLocale} from '../locale-preferences.ts'

export const shiftPlanUnknown={
 nl:'Wijziging niet bevestigd. Controleer de planning voordat je opnieuw probeert.',
 fr:'Modification non confirmée. Vérifiez le planning avant de réessayer.',
 en:'Change not confirmed. Check the schedule before trying again.',
 de:'Änderung nicht bestätigt. Prüfe den Dienstplan, bevor du es erneut versuchst.',
} as const

const copy={
 nl:['Dienst toegevoegd.','Planning opnieuw laden','De dienst is niet toegevoegd. Controleer beschikbaarheid en uren.','De maximumbezetting van deze werkplek is bereikt.'],
 fr:['Service ajouté.','Recharger le planning','Le service n’a pas été ajouté. Vérifiez les disponibilités et les heures.','La capacité maximale de ce poste est atteinte.'],
 en:['Shift added.','Reload schedule','The shift was not added. Check availability and hours.','This workplace has reached its staffing limit.'],
 de:['Schicht hinzugefügt.','Dienstplan neu laden','Die Schicht wurde nicht hinzugefügt. Prüfe Verfügbarkeit und Zeiten.','Dieser Arbeitsplatz hat seine Maximalbesetzung erreicht.'],
} as const

export function shiftPlanCopy(locale:SupportedUiLocale){
 const [saved,refresh,action_failed,workplace_capacity_exceeded]=copy[locale]
 return {saved,refresh,unknown:shiftPlanUnknown[locale],errors:{action_failed,workplace_capacity_exceeded}}
}
