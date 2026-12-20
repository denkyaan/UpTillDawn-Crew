'use client'

import {useRef,useState,type FormEvent,type ReactNode} from 'react'
import {withRequestDeadline} from '@/lib/request-deadline'
import {driverTripSaveCopy} from '@/lib/operations/driver-trip-save-receipt'
import type {SupportedUiLocale} from '@/lib/locale-preferences'

const saved={nl:'Taak opgeslagen.',fr:'Tâche enregistrée.',en:'Task saved.',de:'Aufgabe gespeichert.'}
const refresh={nl:'Taken opnieuw laden',fr:'Recharger les tâches',en:'Reload tasks',de:'Aufgaben neu laden'}

type WriteFormProps={
 createAction:(form:FormData)=>Promise<unknown>;children:ReactNode;className?:string;id?:string
 submitLabel:string;submitClassName:string;keepValues?:boolean;timeoutMs?:number;disabled?:boolean
}
type FormMessages={saved:string;unknown:string;refresh:string;errors?:Readonly<Record<string,string>>}
type Feedback='ready'|'saving'|'saved'|'unconfirmed'|{error:string}

// Bound the browser wait as well as the server work. An interrupted write
// is still unconfirmed; resolving it later must not unlock an automatic retry.
const taskWriteDeadlineMs=45_000

export function TaskCreateForm({locale,timeoutMs=taskWriteDeadlineMs,...props}:WriteFormProps&{locale:SupportedUiLocale}){
 return <ConfirmedWriteForm {...props} timeoutMs={timeoutMs} messages={{saved:saved[locale],unknown:driverTripSaveCopy[locale],refresh:refresh[locale]}}/>
}

export function ConfirmedWriteForm({createAction,children,className,id,submitLabel,submitClassName,keepValues=false,timeoutMs,disabled=false,messages}:WriteFormProps&{messages:FormMessages}){
 const busy=useRef(false)
 const blocked=useRef(false)
 const [state,setState]=useState<Feedback>('ready')
 async function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault()
  if(disabled||busy.current||blocked.current)return
  const form=event.currentTarget
  const data=new FormData(form)
  busy.current=true
  setState('saving')
  let code:unknown
  try{
   const result=await (timeoutMs?withRequestDeadline(timeoutMs,()=>createAction(data)):createAction(data))
   if(result&&typeof result==='object'&&'saved' in result&&result.saved===true){
    if(!keepValues)form.reset()
    setState('saved')
    return
   }
   if(result&&typeof result==='object'&&'code' in result)code=result.code
  }catch(error){
   if(error instanceof Error)code=error.cause
  }finally{busy.current=false}
  if(typeof code==='string'&&messages.errors&&Object.hasOwn(messages.errors,code)){
   setState({error:messages.errors[code]})
   return
  }
  // An interrupted request does not prove that the change was rejected.
  blocked.current=true
  setState('unconfirmed')
 }
 return <form id={id} method="post" onSubmit={submit} className={className} aria-busy={state==='saving'}>
  <fieldset className="contents" disabled={state==='saving'}>{children}</fieldset>
  <button type="submit" className={submitClassName} disabled={disabled||state==='saving'||state==='unconfirmed'}>{submitLabel}</button>
  {state==='saved'&&<p data-no-translate role="status" className="col-span-full">{messages.saved}</p>}
  {typeof state==='object'&&<p data-no-translate role="alert" className="col-span-full">{state.error}</p>}
  {state==='unconfirmed'&&<div data-no-translate className="space-y-2 col-span-full">
   <p role="alert">{messages.unknown}</p>
   <button type="button" className="underline" onClick={()=>window.location.reload()}>{messages.refresh}</button>
  </div>}
 </form>
}
