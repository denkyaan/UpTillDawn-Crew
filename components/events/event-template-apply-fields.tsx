import {useId} from 'react'
import {DateInput} from '@/components/crew/date-input'
import {GeoapifyPlaceFields} from '@/components/events/geoapify-place-fields'
import type {SupportedUiLocale} from '@/lib/locale-preferences'

const copy={
 nl:['Naam nieuw evenement','Geef de nieuwe editie een herkenbare naam.','Begindatum en -tijd','Einddatum en -tijd','Lokale tijd van dit toestel. Het einde moet na het begin liggen.'],
 en:['New event name','Give this edition a name people will recognize.','Start date and time','End date and time','Local time on this device. The event must end after it starts.'],
 fr:['Nom du nouvel événement','Donnez un nom reconnaissable à cette édition.','Date et heure de début','Date et heure de fin','Heure locale de cet appareil. La fin doit suivre le début.'],
 de:['Name der neuen Veranstaltung','Gib dieser Ausgabe einen eindeutigen Namen.','Startdatum und -zeit','Enddatum und -zeit','Ortszeit dieses Geräts. Das Ende muss nach dem Beginn liegen.'],
} as const

export function EventTemplateApplyFields({locale}:{locale:SupportedUiLocale}){
 const id=useId()
 const [name,nameHelp,start,end,timeHelp]=copy[locale]
 return <>
  <div data-no-translate className="grid gap-1">
   <label htmlFor={id+'-name'} className="text-sm font-semibold">{name}</label>
   <input id={id+'-name'} aria-describedby={id+'-name-help'} name="name" required maxLength={200} className="rounded-xl border bg-background p-3"/>
   <p id={id+'-name-help'} className="text-xs text-muted-foreground">{nameHelp}</p>
  </div>
  <div data-no-translate className="grid gap-2">
   <DateInput name="start_at" label={start} timeZoneLabel="" describedBy={id+'-time-help'}/>
   <DateInput name="end_at" label={end} timeZoneLabel="" describedBy={id+'-time-help'}/>
   <p id={id+'-time-help'} className="text-xs text-muted-foreground">{timeHelp}</p>
  </div>
  <GeoapifyPlaceFields withCoordinates={false}/>
 </>
}

const selectCopy={
 nl:{source:['Bronevenement','Kies het bestaande evenement waarvan je onderdelen bewaart.'],template:['Evenementtemplate','Kies de template waarvan je een nieuw evenement maakt.'],name:['Templatenaam','Kies een herkenbare naam van minstens drie tekens.']},
 en:{source:['Source event','Choose the existing event whose sections you want to save.'],template:['Event template','Choose the template to use for the new event.'],name:['Template name','Enter a recognizable name with at least three characters.']},
 fr:{source:['Événement source','Choisissez l’événement dont vous voulez enregistrer les éléments.'],template:['Modèle d’événement','Choisissez le modèle du nouvel événement.'],name:['Nom du modèle','Saisissez un nom reconnaissable d’au moins trois caractères.']},
 de:{source:['Quellveranstaltung','Wähle die Veranstaltung, deren Bereiche du speichern möchtest.'],template:['Veranstaltungsvorlage','Wähle die Vorlage für die neue Veranstaltung.'],name:['Vorlagenname','Gib einen eindeutigen Namen mit mindestens drei Zeichen ein.']},
} as const

export function EventTemplateSelectionField({locale,kind,options=[],disabled=false}:{
 locale:SupportedUiLocale;kind:'source'|'template'|'name';options?:ReadonlyArray<{id:string;name:string}>;disabled?:boolean
}){
 const id=useId()
 const [label,help]=selectCopy[locale][kind]
 const common={id,'aria-describedby':id+'-help',required:true,disabled,className:'rounded-xl border bg-background p-3'}
 return <div data-no-translate className="grid gap-1">
  <label htmlFor={id} className="text-sm font-semibold">{label}</label>
  {kind==='name'?<input {...common} name="template_name" minLength={3} maxLength={200}/>:
   <select {...common} name={kind==='source'?'event_id':'template_id'}>
    <option value="">{label}…</option>
    {options.map(option=><option key={option.id} value={option.id}>{option.name}</option>)}
   </select>}
  <p id={id+'-help'} className="text-xs text-muted-foreground">{help}</p>
 </div>
}
