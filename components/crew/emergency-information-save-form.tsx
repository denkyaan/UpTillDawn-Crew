'use client'

import {useRef,useState,type FormEvent,type ReactNode} from 'react'
import {updateEventEmergencyInformation} from '@/lib/actions/uptilldawn'
import {emergencyDialNumber} from '@/lib/emergency-mode'
import {emergencySaveUnconfirmedCopy} from '@/lib/events/emergency-save-copy'
import type {SupportedUiLocale} from '@/lib/locale-preferences'

export function EmergencyInformationSaveForm({children,locale,invalidNumber}:{
 children:ReactNode;locale:SupportedUiLocale;invalidNumber:string
}){
 const active=useRef(false)
 const [busy,setBusy]=useState(false)
 const [issue,setIssue]=useState<'phone'|'save'|null>(null)

 async function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault()
  if(active.current)return
  const form=event.currentTarget
  const payload=new FormData(form)
  if(!emergencyDialNumber(String(payload.get('emergency_number')??'').trim())){
   setIssue('phone')
   form.querySelector<HTMLInputElement>('input[name=emergency_number]')?.focus()
   return
  }
  active.current=true
  setBusy(true)
  setIssue(null)
  try{await updateEventEmergencyInformation(payload)}
  catch{setIssue('save')}
  finally{active.current=false;setBusy(false)}
 }

 return <form action={updateEventEmergencyInformation} onSubmit={submit} className="mt-3 grid gap-2" aria-busy={busy} data-emergency-save-form>
  <fieldset disabled={busy} className="contents">{children}</fieldset>
  {issue&&<p role="alert" data-no-translate className="text-sm text-amber-600">{issue==='phone'?invalidNumber:emergencySaveUnconfirmedCopy[locale]}</p>}
 </form>
}
