'use client'

import {useRef,useState,type FormEvent,type ReactNode} from 'react'
import {withRequestDeadline} from '@/lib/request-deadline'
import type {SupportedUiLocale} from '@/lib/locale-preferences'

const copy={
 nl:['De wijziging is niet bevestigd. Controleer de materiaalstatus vóór je opnieuw probeert.','Materiaalstatus controleren'],
 fr:['La modification n’est pas confirmée. Vérifiez le statut du matériel avant de réessayer.','Vérifier le statut du matériel'],
 en:['The change was not confirmed. Check the equipment status before trying again.','Check equipment status'],
 de:['Die Änderung wurde nicht bestätigt. Prüfe den Materialstatus vor einem neuen Versuch.','Materialstatus prüfen'],
} as const

const checklistCopy={
 nl:['Heropenen is niet bevestigd. Controleer de checklist vóór je opnieuw probeert.','Checkliststatus controleren'],
 fr:['La réouverture n’est pas confirmée. Vérifiez la checklist avant de réessayer.','Vérifier le statut de la checklist'],
 en:['Reopening was not confirmed. Check the checklist before trying again.','Check checklist status'],
 de:['Das Wiederöffnen ist nicht bestätigt. Prüfe die Checkliste vor einem neuen Versuch.','Checklistenstatus prüfen'],
} as const

export function StaffStatusWriteForm({action,onSaved,onCheck,locale,children,className,kind='equipment'}:{
 action:(form:FormData)=>Promise<unknown>;onSaved:()=>void;onCheck:()=>void
 locale:SupportedUiLocale;children:ReactNode;className?:string;kind?:'equipment'|'checklist'
}){
 const started=useRef(false)
 const checked=useRef(false)
 const [state,setState]=useState<'ready'|'saving'|'unconfirmed'>('ready')
 const [notice,check]=(kind==='checklist'?checklistCopy:copy)[locale]
 async function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault()
  if(started.current)return
  const fd=new FormData(event.currentTarget,(event.nativeEvent as SubmitEvent).submitter)
  // Interruptions may occur after the server committed. Keep this form
  // locked until its signed status is reread, not just until fetch settles.
  started.current=true
  setState('saving')
  try{await withRequestDeadline(kind==='checklist'?22_000:15_000,()=>action(fd))}
  catch{setState('unconfirmed');return}
  onSaved()
 }
 return <form method="post" className={className} onSubmit={submit} aria-busy={state==='saving'}>
  <fieldset className="contents" disabled={state!=='ready'}>{children}</fieldset>
  {state==='unconfirmed'&&<div data-staff-material-write-unconfirmed={kind==='equipment'||undefined} data-no-translate className="space-y-2">
   <p role="alert">{notice}</p>
   <button type="button" className="underline" onClick={()=>{if(!checked.current){checked.current=true;onCheck()}}}>{check}</button>
  </div>}
 </form>
}
