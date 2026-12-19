'use client'

import {createContext,useContext,useRef,useState,type FormEvent,type ReactNode} from 'react'
import {createPriceListDocument,createPriceListTextEntry} from '@/lib/actions/uptilldawn'
import type {SupportedUiLocale} from '@/lib/locale-preferences'

const unconfirmed={
 nl:'Opslaan van het document is niet bevestigd. Controleer de prijslijsten voordat je opnieuw opslaat.',
 en:'Document saving could not be confirmed. Check the price lists before saving again.',
 fr:'L’enregistrement du document n’est pas confirmé. Vérifiez les listes de prix avant de réessayer.',
 de:'Das Speichern des Dokuments ist nicht bestätigt. Prüfe die Preislisten, bevor du es erneut versuchst.',
} as const

const PriceListRecovery=createContext<{
 latest:number;checked:number;markUnconfirmed:()=>number;beginCheck:()=>number;finishCheck:(version:number)=>void
}|null>(null)

export function PriceListRecoveryScope({children}:{children:ReactNode}){
 const revision=useRef(0)
 const [latest,setLatest]=useState(0)
 const [checked,setChecked]=useState(0)
 return <PriceListRecovery.Provider value={{
  latest,checked,
  markUnconfirmed(){const version=++revision.current;setLatest(version);return version},
  beginCheck(){return revision.current},
  finishCheck(version){if(version===revision.current)setChecked(version)},
 }}>{children}</PriceListRecovery.Provider>
}

export function usePriceListRecovery(){return useContext(PriceListRecovery)}

export function PriceListSaveForm({file=false,locale,children}:{file?:boolean;locale:SupportedUiLocale;children:ReactNode}){
 const save=file?createPriceListDocument:createPriceListTextEntry
 const active=useRef(false)
 const recovery=usePriceListRecovery()
 const blockUntil=useRef(0)
 const [busy,setBusy]=useState(false)
 const [failed,setFailed]=useState(false)
 const isBlocked=()=>blockUntil.current>(recovery?.checked??0)
 const blocked=isBlocked()
 async function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault()
  if(active.current||isBlocked())return
  const form=event.currentTarget
  const payload=new FormData(form)
  active.current=true
  setBusy(true)
  setFailed(false)
  try{await save(payload);form.reset()}
  catch{blockUntil.current=recovery?.markUnconfirmed()??1;setFailed(true)}
  finally{active.current=false;setBusy(false)}
 }
 return <form action={save} onSubmit={submit} className="grid gap-2" aria-busy={busy}>
  <fieldset disabled={busy||blocked} className="contents">{children}</fieldset>
  {failed&&<p role="alert" data-no-translate className="text-sm text-amber-600">{unconfirmed[locale]}</p>}
 </form>
}
