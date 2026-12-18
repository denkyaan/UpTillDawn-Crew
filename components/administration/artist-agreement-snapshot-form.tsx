'use client'

import {useRef,useState,type FormEvent,type ReactNode} from 'react'
import type {SupportedUiLocale} from '@/lib/locale-preferences'

const copy={
 nl:['Opslaan niet bevestigd. Controleer eerst of de conceptversie in de lijst staat.','Contractversies herladen'],
 fr:['Enregistrement non confirmé. Vérifiez d’abord si le projet figure dans la liste.','Recharger les versions du contrat'],
 en:['Save not confirmed. First check whether the draft version appears in the list.','Reload agreement versions'],
 de:['Speichern nicht bestätigt. Prüfe zuerst, ob der Entwurf in der Liste steht.','Vertragsversionen neu laden'],
} as const

export function ArtistAgreementSnapshotForm({action,locale,reloadHref,children}:{
 action:(form:FormData)=>Promise<void>;locale:SupportedUiLocale;reloadHref:string;children:ReactNode
}){
 const busy=useRef(false)
 const unconfirmed=useRef(false)
 const [state,setState]=useState<'ready'|'busy'|'unconfirmed'>('ready')
 async function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault()
  if(busy.current||unconfirmed.current)return
  const payload=new FormData(event.currentTarget)
  busy.current=true
  setState('busy')
  try{await action(payload);setState('ready')}
  catch{unconfirmed.current=true;setState('unconfirmed')}
  finally{busy.current=false}
 }
 return <form action={action} onSubmit={submit} aria-busy={state==='busy'}>
  <fieldset className="contents" disabled={state!=='ready'}>{children}</fieldset>
  {state==='unconfirmed'&&<div data-no-translate className="mt-2 text-sm text-amber-600">
   <p role="alert">{copy[locale][0]}</p>
   <a className="font-semibold underline" href={reloadHref}>{copy[locale][1]}</a>
  </div>}
 </form>
}
