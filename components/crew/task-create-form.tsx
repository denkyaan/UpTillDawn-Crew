'use client'

import {useRef,useState,type FormEvent,type ReactNode} from 'react'
import {driverTripSaveCopy} from '@/lib/operations/driver-trip-save-receipt'
import type {SupportedUiLocale} from '@/lib/locale-preferences'

const saved={nl:'Taak opgeslagen.',fr:'Tâche enregistrée.',en:'Task saved.',de:'Aufgabe gespeichert.'}
const refresh={nl:'Taken opnieuw laden',fr:'Recharger les tâches',en:'Reload tasks',de:'Aufgaben neu laden'}

export function TaskCreateForm({createAction,locale,children,className,submitLabel,submitClassName,keepValues=false}:{
 createAction:(form:FormData)=>Promise<unknown>;locale:SupportedUiLocale
 children:ReactNode;className:string;submitLabel:string;submitClassName:string;keepValues?:boolean
}){
 const busy=useRef(false)
 const blocked=useRef(false)
 const [state,setState]=useState<'ready'|'saving'|'saved'|'unconfirmed'>('ready')
 async function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault()
  if(busy.current||blocked.current)return
  const form=event.currentTarget
  const data=new FormData(form)
  busy.current=true
  setState('saving')
  try{
   const result=await createAction(data)
   if(result&&typeof result==='object'&&'saved' in result&&result.saved===true){
    if(!keepValues)form.reset()
    setState('saved')
    return
   }
  }catch{/* An interrupted request does not prove that the task was not created. */}
  finally{busy.current=false}
  blocked.current=true
  setState('unconfirmed')
 }
 return <form method="post" onSubmit={submit} className={className} aria-busy={state==='saving'}>
  <fieldset className="contents" disabled={state==='saving'}>{children}</fieldset>
  <button type="submit" className={submitClassName} disabled={state==='saving'||state==='unconfirmed'}>{submitLabel}</button>
  {state==='saved'&&<p data-no-translate role="status" className="md:col-span-2">{saved[locale]}</p>}
  {state==='unconfirmed'&&<div data-no-translate className="space-y-2 md:col-span-2">
   <p role="alert">{driverTripSaveCopy[locale]}</p>
   <button type="button" className="underline" onClick={()=>window.location.reload()}>{refresh[locale]}</button>
  </div>}
 </form>
}
