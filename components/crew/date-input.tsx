'use client'

import { useEffect,useId,useRef,useState,useSyncExternalStore } from 'react'
import {enteredLocalDateIso,localDateInputValue,localDateInputLabel,localDateInputMessages,repeatedLocalDateIso} from '@/lib/date-input'
import {LANGUAGE_APPLIED_EVENT} from '@/lib/locale-preferences'

function subscribeTimezone(update:()=>void){
 window.addEventListener('focus',update)
 return()=>window.removeEventListener('focus',update)
}

function subscribeLanguage(update:()=>void){
 window.addEventListener(LANGUAGE_APPLIED_EVENT,update)
 return()=>window.removeEventListener(LANGUAGE_APPLIED_EVENT,update)
}

type DateInputProps={name:string;initial?:string;required?:boolean;label?:string;timeZoneLabel?:string;describedBy?:string}

export function DateInput(props:DateInputProps){
 // A refreshed stored date must replace the old draft and its DST choice,
 // while locale and other unrelated updates keep the user's current edit.
 return <EditableDateInput key={JSON.stringify([props.name,props.initial||''])} {...props}/>
}

function EditableDateInput({ name, initial, required = true,label,timeZoneLabel='Lokale tijd',describedBy }:DateInputProps) {
  const hintId=useId()
  const inputRef=useRef<HTMLInputElement>(null)
  const [invalid,setInvalid]=useState(false)
  const [choice,setChoice]=useState<[string,string]|null>(null)
  const language=useSyncExternalStore(subscribeLanguage,()=>document.documentElement.lang,()=>'nl')
  const [unavailable,...labels]=localDateInputMessages(language)
  const validation=invalid?unavailable:''
  useEffect(()=>{inputRef.current?.setCustomValidity(validation)},[validation])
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
      ref={inputRef}
      type="datetime-local"
      required={required}
      value={local}
      aria-invalid={validation?true:undefined}
      aria-describedby={[describedBy,validation?hintId:undefined].filter(Boolean).join(' ')||undefined}
      className="w-full min-w-0 max-w-full rounded-lg border bg-background p-3"
      onChange={e => {
        const value=e.target.value
        const utc=enteredLocalDateIso(value)
        const later=repeatedLocalDateIso(value,utc)
        const invalidTime=Boolean(value&&!utc)
        e.currentTarget.setCustomValidity(invalidTime?unavailable:'')
        setEditedLocal(value)
        setIso(later?'':utc)
        setInvalid(invalidTime)
        setChoice(later?[utc,later]:null)
      }}
    />
    {validation&&<span id={hintId} role="alert" data-no-translate="true" className="text-sm text-red-500">{validation}</span>}
    <input type="hidden" name={name} value={iso}/>
    </label>
    {choice&&<label data-no-translate="true">{labels[0]}
      <select required value={iso} onChange={event=>setIso(event.target.value)} className="mt-1 block w-full rounded-lg border bg-background p-2">
        <option value="">{labels[0]}</option>
        {choice.map((instant,index)=><option key={instant} value={instant}>{labels[index+1]}</option>)}
      </select>
    </label>}
  </div>
}
