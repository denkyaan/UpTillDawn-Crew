import {platformOperationCopy} from '../administration/platform-operation-receipts.ts'
import type {SupportedUiLocale} from '../locale-preferences.ts'

const copy={
 nl:['Het evenement is niet opgeslagen. Controleer de ingevulde gegevens.','Het einde moet na de start liggen.','De aanmelddeadline mag niet na de start liggen.','Het evenement is niet opgeslagen. Controleer of je het nog mag bewerken.'],
 fr:['L’événement n’a pas été enregistré. Vérifiez les données saisies.','La fin doit être après le début.','La date limite d’inscription ne peut pas être après le début.','L’événement n’a pas été enregistré. Vérifiez que vous pouvez toujours le modifier.'],
 en:['The event was not saved. Check the entered details.','The end must be after the start.','The registration deadline cannot be after the start.','The event was not saved. Check that you can still edit it.'],
 de:['Die Veranstaltung wurde nicht gespeichert. Prüfe deine Eingaben.','Das Ende muss nach dem Beginn liegen.','Die Anmeldefrist darf nicht nach dem Beginn liegen.','Die Veranstaltung wurde nicht gespeichert. Prüfe, ob du sie noch bearbeiten darfst.'],
} as const
export function eventUpdateCopy(locale:SupportedUiLocale){
 const [event_edit_invalid,event_edit_dates,event_edit_deadline,event_edit_rejected]=copy[locale]
 return {...platformOperationCopy(locale),errors:{event_edit_invalid,event_edit_dates,event_edit_deadline,event_edit_rejected}}
}
