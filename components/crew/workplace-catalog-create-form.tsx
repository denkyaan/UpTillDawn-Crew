'use client'

import {useRef,useState,type FormEvent,type ReactNode} from 'react'
import {createCatalogItem,createCatalogWorkplace} from '@/lib/actions/workplace-catalog'
import {workplaceCatalogUnconfirmedCopy} from '@/lib/events/workplace-catalog-creation-copy'
import type {SupportedUiLocale} from '@/lib/locale-preferences'

export function WorkplaceCatalogCreateForm({children,locale,material=false}:{
 children:ReactNode;locale:SupportedUiLocale;material?:boolean
}){
 const save=material?createCatalogItem:createCatalogWorkplace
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
 return <form action={save} onSubmit={submit} data-catalog-create={!material||undefined}
  data-catalog-create-material={material||undefined} className="mt-3 grid gap-3" aria-busy={busy}>
  <fieldset disabled={busy} className="contents">{children}</fieldset>
  {failed&&<p role="alert" data-no-translate className="text-sm text-amber-600">{workplaceCatalogUnconfirmedCopy[locale]}</p>}
 </form>
}
