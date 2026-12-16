'use client'

import {useRef,useState,type FormEvent,type ReactNode} from 'react'
import {createPriceListDocument,createPriceListTextEntry} from '@/lib/actions/uptilldawn'
import type {SupportedUiLocale} from '@/lib/locale-preferences'

const unconfirmed={
 nl:'Opslaan van het document is niet bevestigd. Controleer de prijslijsten voordat je opnieuw opslaat.',
 en:'Document saving could not be confirmed. Check the price lists before saving again.',
 fr:'L’enregistrement du document n’est pas confirmé. Vérifiez les listes de prix avant de réessayer.',
 de:'Das Speichern des Dokuments ist nicht bestätigt. Prüfe die Preislisten, bevor du es erneut versuchst.',
} as const

export function PriceListSaveForm({file=false,locale,children}:{file?:boolean;locale:SupportedUiLocale;children:ReactNode}){
 const save=file?createPriceListDocument:createPriceListTextEntry
 const active=useRef(false)
 const [busy,setBusy]=useState(false)
 const [failed,setFailed]=useState(false)
 async function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault()
  if(active.current)return
  const form=event.currentTarget
  const payload=new FormData(form)
  active.current=true
  setBusy(true)
  setFailed(false)
  try{await save(payload);form.reset()}
  catch{setFailed(true)}
  finally{active.current=false;setBusy(false)}
 }
 return <form action={save} onSubmit={submit} className="grid gap-2" aria-busy={busy}>
  <fieldset disabled={busy} className="contents">{children}</fieldset>
  {failed&&<p role="alert" data-no-translate className="text-sm text-amber-600">{unconfirmed[locale]}</p>}
 </form>
}
