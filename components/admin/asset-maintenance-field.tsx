'use client'

import {useId,useState} from 'react'
import {assetMaintenanceFields} from '@/lib/administration/asset-maintenance-clock'
import {parseBrusselsRosterTime,RosterTimeError,type BrusselsClockOccurrence} from '@/lib/administration/roster-local-time'
import type {SupportedUiLocale} from '@/lib/locale-preferences'

const copy={
 nl:['Onderhoud gepland op','Belgische tijd. Laat leeg als er geen datum gepland is.','Dit uur komt twee keer voor. Kies welke keer.','Dit is geen geldige Belgische tijd.','Kies een tijd','Eerste keer (UTC+2)','Tweede keer (UTC+1)'],
 en:['Maintenance due','Belgian time. Leave blank if no date is scheduled.','This time occurs twice. Choose which one.','This is not a valid Belgian time.','Choose a time','First occurrence (UTC+2)','Second occurrence (UTC+1)'],
 fr:['Date de maintenance','Heure belge. Laissez vide si aucune date n’est prévue.','Cette heure survient deux fois. Indiquez laquelle.','Cette heure belge n’est pas valide.','Choisir une heure','Première occurrence (UTC+2)','Deuxième occurrence (UTC+1)'],
 de:['Wartung fällig','Belgische Zeit. Ohne geplantes Datum leer lassen.','Diese Uhrzeit kommt zweimal vor. Wähle eine davon.','Das ist keine gültige belgische Uhrzeit.','Uhrzeit wählen','Erstes Vorkommen (UTC+2)','Zweites Vorkommen (UTC+1)'],
} as const

export function AssetMaintenanceField({stored,locale}:{stored:string|null;locale:SupportedUiLocale}){
 const id=useId(),text=copy[locale]
 const [fields,setFields]=useState(()=>assetMaintenanceFields(stored))
 let repeated=false,invalid=false
 if(fields.value)try{parseBrusselsRosterTime(fields.value)}
 catch(error){repeated=error instanceof RosterTimeError&&error.reason==='ambiguous';invalid=!repeated}
 return <div data-no-translate className="space-y-1">
  <label className="block text-sm" htmlFor={id}>{text[0]}</label>
  <input id={id} name="maintenance_due_at" type="datetime-local" value={fields.value}
   aria-describedby={id+'-help'} aria-invalid={invalid}
   onChange={event=>{
    const value=event.currentTarget.value
    let invalid=false
    if(value)try{parseBrusselsRosterTime(value)}catch(error){invalid=!(error instanceof RosterTimeError&&error.reason==='ambiguous')}
    event.currentTarget.setCustomValidity(invalid?text[3]:'')
    setFields({value,occurrence:''})
   }} className="w-full rounded-xl border bg-background p-3"/>
  <p id={id+'-help'} className="text-xs text-muted-foreground">{text[1]}</p>
  {invalid&&<p role="status" className="text-sm">{text[3]}</p>}
  {repeated&&<label className="grid gap-1 text-sm">{text[2]}
   <select name="maintenance_occurrence" required value={fields.occurrence}
    onChange={event=>setFields({...fields,occurrence:event.target.value as BrusselsClockOccurrence|''})}
    className="rounded-xl border bg-background p-3">
    <option value="">{text[4]}</option><option value="earlier">{text[5]}</option><option value="later">{text[6]}</option>
   </select>
  </label>}
 </div>
}
