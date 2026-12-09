'use client'

import { useId,useState,useSyncExternalStore } from 'react'
import {enteredLocalDateIso,localDateInputValue,localDateInputLabel,localDateInputMessages,repeatedLocalDateIso} from '@/lib/date-input'

function subscribeTimezone(update:()=>void){
 window.addEventListener('focus',update)
 return()=>window.removeEventListener('focus',update)
}

export function DateInput({ name, initial, required = true,label,timeZoneLabel='Lokale tijd' }: { name: string; initial?: string; required?: boolean;label?:string;timeZoneLabel?:string }) {
  const hintId=useId()
  const [validation,setValidation]=useState('')
  const [choice,setChoice]=useState<{instants:[string,string];labels:readonly [string,string,string]}|null>(null)
  const [iso, setIso] = useState(initial || '')
  const [editedLocal,setEditedLocal]=useState<string|null>(null)
  // SSR and the hydration render use UTC; only the subscribed client snapshot
  // applies the device offset. Saved UTC instants never change during hydration.
  const offset=useSyncExternalStore(subscribeTimezone,()=>{
    const date=new Date(iso||Date.now())
    return Number.isFinite(date.getTime())?date.getTimezoneOffset():0
  },()=>0)
  const local=editedLocal??localDateInputValue(iso,offset)

  return <div className="grid min-w-0 gap-1 text-sm"><label className="grid min-w-0 gap-1">
    <span>{label??localDateInputLabel(name)} <span className="text-xs text-muted-foreground">{timeZoneLabel}</span></span>
    <input
      type="datetime-local"
      required={required}
      value={local}
      aria-invalid={validation?true:undefined}
      aria-describedby={validation?hintId:undefined}
      className="w-full min-w-0 max-w-full rounded-lg border bg-background p-3"
      onChange={e => {
        const value=e.target.value
        const utc=enteredLocalDateIso(value)
        const later=repeatedLocalDateIso(value,utc)
        const [unavailable,...labels]=localDateInputMessages(document.documentElement.lang)
        const message=value&&!utc?unavailable:''
        e.currentTarget.setCustomValidity(message)
        setEditedLocal(value)
        setIso(later?'':utc)
        setValidation(message)
        setChoice(later?{instants:[utc,later],labels}:null)
      }}
    />
    {validation&&<span id={hintId} role="alert" data-no-translate="true" className="text-sm text-red-500">{validation}</span>}
    <input type="hidden" name={name} value={iso}/>
    </label>
    {choice&&<label data-no-translate="true">{choice.labels[0]}
      <select required value={iso} onChange={event=>setIso(event.target.value)} className="mt-1 block w-full rounded-lg border bg-background p-2">
        <option value="">{choice.labels[0]}</option>
        {choice.instants.map((instant,index)=><option key={instant} value={instant}>{choice.labels[index+1]}</option>)}
      </select>
    </label>}
  </div>
}
