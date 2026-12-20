'use client'

import {createContext,useContext,useRef,useState,type FormEvent,type ReactNode} from 'react'
import type {SupportedUiLocale} from '@/lib/locale-preferences'
import {shiftPlanUnknown} from '@/lib/crew/shift-plan-copy'
import {withRequestDeadline} from '../../lib/request-deadline'

const feedback={
 nl:['Aanvraag niet bevestigd. Controleer je diensten.','Status vernieuwen'],
 fr:['Demande non confirmée. Vérifiez vos services.','Actualiser le statut'],
 en:['Request unconfirmed. Check your shifts.','Refresh status'],
 de:['Anfrage nicht bestätigt. Prüfe deine Schichten.','Status aktualisieren'],
} as const

const capacity={
 nl:'Het maximum aantal medewerkers voor deze werkplek is bereikt.',
 fr:'Le nombre maximum de personnes pour ce poste est atteint.',
 en:'This station has reached its maximum staffing level.',
 de:'Die maximale Besetzung für diesen Arbeitsplatz ist erreicht.',
} as const

const confirmed={
 nl:'Wijziging bevestigd.',
 fr:'Modification confirmée.',
 en:'Change confirmed.',
 de:'Änderung bestätigt.',
} as const

const DecisionScope=createContext<{locked:boolean;acquire:()=>boolean;release:()=>void}|null>(null)

export function ShiftDecisionScope({children}:{children:ReactNode}){
 const busy=useRef(false)
 const [locked,setLocked]=useState(false)
 const acquire=()=>{
  if(busy.current)return false
  busy.current=true;setLocked(true);return true
 }
 const release=()=>{busy.current=false;setLocked(false)}
 return <DecisionScope.Provider value={{locked,acquire,release}}>{children}</DecisionScope.Provider>
}

export function ShiftRequestForm({action,children,className,locale,planning=false}:{
 action:(data:FormData)=>Promise<void>
 children:ReactNode
 className?:string
 locale:SupportedUiLocale
 planning?:boolean
}){
 const scope=useContext(DecisionScope)
 const pending=useRef(false)
 const [phase,setPhase]=useState<'idle'|'pending'|'uncertain'|'capacity'|'confirmed'>('idle')
 const [message,refresh]=feedback[locale]
 async function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault()
  if(pending.current||scope&&!scope.acquire())return
  const form=event.currentTarget
  const data=new FormData(form)
  pending.current=true
  setPhase('pending')
  try{
   // Bridge actions cannot be cancelled by this form. A late reply must not
   // clear the draft or unlock a potentially committed decision.
   await withRequestDeadline(20000,()=>action(data))
   form.reset()
   if(scope){setPhase('confirmed');return}
   pending.current=false
   setPhase('idle')
  }catch(error){
   if(scope&&error instanceof Error&&(error.cause==='workplace_capacity_exceeded'||
    error.message==='Maximumbezetting van deze werkplek wordt overschreden.')){
    pending.current=false;scope.release();setPhase('capacity');return
   }
   // Keep the typed reason, and don't repeat an unconfirmed request.
   setPhase('uncertain')
  }
 }
 return <form action={action} onSubmit={submit} className={className} aria-busy={phase==='pending'}>
  <fieldset disabled={phase==='pending'||phase==='uncertain'||scope?.locked} className="contents">{children}</fieldset>
  {phase==='capacity'&&<p role="alert" className="col-span-full text-sm">{capacity[locale]}</p>}
  {phase==='confirmed'&&<div role="status" className="col-span-full text-sm">
   {confirmed[locale]}{' '}<button type="button" className="underline" onClick={()=>window.location.reload()}>{refresh}</button>
  </div>}
  {phase==='uncertain'&&<div role="alert" className="col-span-full text-sm">
   {planning?shiftPlanUnknown[locale]:message}{' '}<button type="button" className="underline" onClick={()=>window.location.reload()}>{refresh}</button>
  </div>}
 </form>
}
