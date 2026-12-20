'use client'

import {useRef,useState,type FormEvent,type ReactNode} from 'react'
import {updateEventEmergencyInformation} from '@/lib/actions/uptilldawn'
import {emergencyDialNumber} from '@/lib/emergency-mode'
import {emergencySaveReviewCopy,emergencySaveUnconfirmedCopy} from '@/lib/events/emergency-save-copy'
import {withRequestDeadline} from '@/lib/request-deadline'
import type {SupportedUiLocale} from '@/lib/locale-preferences'

export function EmergencyInformationSaveForm({children,locale,invalidNumber}:{
 children:ReactNode;locale:SupportedUiLocale;invalidNumber:string
}){
 const active=useRef(false)
 const reviewRequired=useRef(false)
 const [save,recheck,rejected]=emergencySaveReviewCopy[locale]
 const [busy,setBusy]=useState(false)
 const [issue,setIssue]=useState<'phone'|'unconfirmed'|'rejected'|null>(null)

 async function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault()
  if(active.current||reviewRequired.current)return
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
  // The RPC has its own budget, but a stalled browser response may never
  // reach that result. Treat the outcome as unknown, never as a rejected save.
  try{await withRequestDeadline(15_000,()=>updateEventEmergencyInformation(payload))}
  catch(error){
   if(error instanceof Error&&error.cause==='emergency_save_rejected')setIssue('rejected')
   else {reviewRequired.current=true;setIssue('unconfirmed')}
  }
  finally{active.current=false;setBusy(false)}
 }

 return <form action={updateEventEmergencyInformation} onSubmit={submit} className="mt-3 grid gap-2" aria-busy={busy} data-emergency-save-form>
  <fieldset disabled={busy} className="contents">{children}</fieldset>
  <button type="submit" disabled={busy||issue==='unconfirmed'} className="rounded-lg bg-violet-600 p-3 font-bold text-white" data-no-translate>{save}</button>
  {issue&&<p role="alert" data-no-translate className="text-sm text-amber-600">{issue==='phone'?invalidNumber:issue==='rejected'?rejected:emergencySaveUnconfirmedCopy[locale]}</p>}
  {issue==='unconfirmed'&&<button type="button" className="underline" data-no-translate onClick={()=>window.location.reload()}>{recheck}</button>}
 </form>
}
