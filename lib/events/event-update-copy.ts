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

const templateCopy={
 nl:['Kies een geldig evenement of template en vul de naam in.','Selecteer minstens één templateonderdeel.','Vul geldige uren in. Het einde moet na de start liggen.','De templateactie is geweigerd. Controleer je invoer en probeer opnieuw.'],
 fr:['Choisissez un événement ou un modèle valide et indiquez un nom.','Choisissez au moins une section du modèle.','Vérifiez les heures. La fin doit suivre le début.','L’action sur le modèle a été refusée. Vérifiez la saisie et réessayez.'],
 en:['Choose a valid event or template and enter a name.','Select at least one template section.','Enter valid times. The end must be after the start.','The template action was rejected. Check your input and try again.'],
 de:['Wähle ein gültiges Event oder eine Vorlage und gib einen Namen ein.','Wähle mindestens einen Abschnitt der Vorlage.','Prüfe die Zeiten. Das Ende muss nach dem Beginn liegen.','Die Aktion wurde abgelehnt. Prüfe deine Eingaben und versuche es erneut.'],
} as const
export function eventTemplateCopy(locale:SupportedUiLocale){
 const [event_template_invalid,event_template_sections,event_template_dates,event_template_rejected]=templateCopy[locale]
 return {...platformOperationCopy(locale),errors:{event_template_invalid,event_template_sections,event_template_dates,event_template_rejected}}
}

const eventCreationRejection={
 nl:'Het evenement is niet opgeslagen. Controleer je rechten en invoer en probeer opnieuw.',
 fr:'L’événement n’a pas été enregistré. Vérifiez vos droits et les données, puis réessayez.',
 en:'The event was not saved. Check your access and the entered details, then try again.',
 de:'Die Veranstaltung wurde nicht gespeichert. Prüfe deinen Zugriff und deine Eingaben und versuche es erneut.',
} as const
const eventImportUnavailable={
 nl:'Het Facebook-evenement kon niet worden opgehaald. Probeer opnieuw of verwijder de link en vul de gegevens zelf in.',
 fr:'Impossible de récupérer l’événement Facebook. Réessayez ou retirez le lien et saisissez les données manuellement.',
 en:'Could not load the Facebook event. Try again or remove the link and enter the details manually.',
 de:'Die Facebook-Veranstaltung konnte nicht geladen werden. Versuche es erneut oder entferne den Link und gib die Daten selbst ein.',
} as const
export function eventCreateCopy(locale:SupportedUiLocale){
 const base=eventUpdateCopy(locale)
 return {...base,errors:{...base.errors,event_edit_dates:templateCopy[locale][2],event_create_rejected:eventCreationRejection[locale],event_create_import_unavailable:eventImportUnavailable[locale]}}
}
