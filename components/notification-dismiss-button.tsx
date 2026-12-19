"use client"

import {type RefObject,useEffect,useRef,useState} from "react"
import {useFormStatus} from "react-dom"
import {PendingSubmitButton} from "@/components/ui/pending-submit-button"
import {NotificationWriteForm} from "@/components/notification-write-form"

const confirmation={nl:["Verwijderen bevestigen","Annuleren"],fr:["Confirmer la suppression","Annuler"],en:["Confirm removal","Cancel"],de:["Entfernen bestätigen","Abbrechen"]} as const

const labels={
 nl:{all:"Alle meldingen verwijderen",one:"Verwijderen",askAll:"Al je meldingen van alle pagina’s uit je inbox verwijderen?",askOne:"Deze melding uit je inbox verwijderen?",busy:"Verwerken…"},
 fr:{all:"Supprimer toutes les notifications",one:"Supprimer",askAll:"Retirer toutes vos notifications de la boîte de réception, sur toutes les pages ?",askOne:"Retirer cette notification de la boîte de réception ?",busy:"Traitement…"},
 en:{all:"Remove all notifications",one:"Remove",askAll:"Remove your notifications from all pages of your inbox?",askOne:"Remove this notification from your inbox?",busy:"Processing…"},
 de:{all:"Alle Mitteilungen entfernen",one:"Entfernen",askAll:"Alle Mitteilungen auf allen Seiten aus deinem Posteingang entfernen?",askOne:"Diese Mitteilung aus dem Posteingang entfernen?",busy:"Wird verarbeitet…"},
} as const

export function NotificationDismissButton({action,locale,id}:{action:(form:FormData)=>void|Promise<void>;locale:keyof typeof labels;id?:string}){
 const t=labels[locale]
 const [armed,setArmed]=useState(false)
 const trigger=useRef<HTMLButtonElement>(null)
 const cancel=useRef<HTMLButtonElement>(null)
 const moveFocus=useRef(false)
 useEffect(()=>{
  if(!moveFocus.current)return
  moveFocus.current=false
  const target=armed?cancel:trigger
  target.current?.focus()
 },[armed])
 function openConfirmation(){
  moveFocus.current=true
  setArmed(true)
 }
 function cancelConfirmation(){
  moveFocus.current=true
  setArmed(false)
 }
 if(!armed)return <button type="button" ref={trigger} className="rounded-lg border px-3 py-2 text-sm text-red-400" onClick={openConfirmation}>{id?t.one:t.all}</button>
 return <NotificationWriteForm action={action} locale={locale} className="flex flex-wrap gap-2" label={id?t.askOne:t.askAll}>
  <span className="basis-full text-sm">{id?t.askOne:t.askAll}</span>
  <input type="hidden" name="notification_action" value={id?"dismiss_one":"dismiss_all"}/>
  <input type="hidden" name="confirm" value="yes"/>
  {id&&<input type="hidden" name="notification_id" value={id}/>}
  <NotificationDismissControls locale={locale} cancel={cancel} onCancel={cancelConfirmation}/>
 </NotificationWriteForm>
}

function NotificationDismissControls({locale,cancel,onCancel}:{locale:keyof typeof labels;cancel:RefObject<HTMLButtonElement|null>;onCancel:()=>void}){
 const {pending}=useFormStatus()
 return <div className="contents" onKeyDown={event=>{
  if(event.key!=="Escape"||event.nativeEvent.isComposing)return
  event.preventDefault()
  if(!pending)onCancel()
 }}>
  <PendingSubmitButton pendingLabel={labels[locale].busy} className="rounded-lg border px-3 py-2 text-sm text-red-400">
   {confirmation[locale][0]}
  </PendingSubmitButton>
  <button ref={cancel} type="button" disabled={pending} className="rounded-lg border px-3 py-2 text-sm disabled:opacity-50" onClick={onCancel}>{confirmation[locale][1]}</button>
 </div>
}
