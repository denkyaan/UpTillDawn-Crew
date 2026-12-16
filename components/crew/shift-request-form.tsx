'use client'

import {useRef,useState,type FormEvent,type ReactNode} from 'react'
import type {SupportedUiLocale} from '@/lib/locale-preferences'

const feedback={
 nl:['Aanvraag niet bevestigd. Controleer je diensten.','Status vernieuwen'],
 fr:['Demande non confirmée. Vérifiez vos services.','Actualiser le statut'],
 en:['Request unconfirmed. Check your shifts.','Refresh status'],
 de:['Anfrage nicht bestätigt. Prüfe deine Schichten.','Status aktualisieren'],
} as const

export function ShiftRequestForm({action,children,className,locale}:{
 action:(data:FormData)=>Promise<void>
 children:ReactNode
 className?:string
 locale:SupportedUiLocale
}){
 const pending=useRef(false)
 const [phase,setPhase]=useState<'idle'|'pending'|'uncertain'>('idle')
 const [message,refresh]=feedback[locale]
 async function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault()
  if(pending.current)return
  const form=event.currentTarget
  const data=new FormData(form)
  pending.current=true
  setPhase('pending')
  try{
   await action(data)
   form.reset()
   pending.current=false
   setPhase('idle')
  }catch{
   // Keep the typed reason, and don't repeat an unconfirmed request.
   setPhase('uncertain')
  }
 }
 return <form action={action} onSubmit={submit} className={className} aria-busy={phase==='pending'}>
  <fieldset disabled={phase!=='idle'} className="contents">{children}</fieldset>
  {phase==='uncertain'&&<div role="alert" className="col-span-full text-sm">
   {message}{' '}<button type="button" className="underline" onClick={()=>window.location.reload()}>{refresh}</button>
  </div>}
 </form>
}
