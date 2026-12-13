'use client'

import {useEffect,useId,useRef,useState} from 'react'
import {activeUiLocale,LANGUAGE_APPLIED_EVENT,type SupportedUiLocale} from '@/lib/locale-preferences'
import {CREW_ATTACHMENT_BATCH_LIMIT} from '@/lib/crew-briefing-template'

const copy={
 nl:['Foto’s of video’s','Per keer maximaal {limit} bijlagen samen: het document, de ingesloten afbeeldingen en de gekozen foto’s en video’s. Foto’s maximaal 10 MB, video’s maximaal 50 MB.','Te veel bijlagen. Verwijder er minstens {extra} voor je opslaat.'],
 fr:['Photos ou vidéos','Maximum {limit} pièces jointes par enregistrement, document, images intégrées, photos et vidéos compris. Photos : 10 Mo max. Vidéos : 50 Mo max.','Trop de pièces jointes. Retirez-en au moins {extra} avant d’enregistrer.'],
 en:['Photos or videos','Up to {limit} attachments per save, including the document, embedded images and selected photos or videos. Photos: up to 10 MB. Videos: up to 50 MB.','Too many attachments. Remove at least {extra} before saving.'],
 de:['Fotos oder Videos','Höchstens {limit} Anhänge pro Speichervorgang: Dokument, eingebettete Bilder sowie ausgewählte Fotos und Videos zählen mit. Fotos: höchstens 10 MB. Videos: höchstens 50 MB.','Zu viele Anhänge. Entferne vor dem Speichern mindestens {extra}.'],
} as const

export function BriefingMediaInput(){
 const input=useRef<HTMLInputElement>(null)
 const helpId=useId(),errorId=useId()
 const [locale,setLocale]=useState<SupportedUiLocale>('nl')
 const [attachmentCount,setAttachmentCount]=useState(0)
 const [label,help,error]=copy[locale]
 const extra=Math.max(0,attachmentCount-CREW_ATTACHMENT_BATCH_LIMIT)
 useEffect(()=>{
  const control=input.current,form=control?.form
  if(!control||!form)return
  let active=true
  function sync(){
   if(!active)return
   const current=activeUiLocale()
   const count=Array.from(form!.querySelectorAll<HTMLInputElement>(
    'input[type=file][name=photos],input[type=file][name=briefing_document]'
   )).reduce((sum,field)=>sum+Array.from(field.files??[]).filter(file=>file.size>0).length,0)
   const excess=count-CREW_ATTACHMENT_BATCH_LIMIT
   control!.setCustomValidity(excess>0?copy[current][2].replace('{extra}',String(excess)):'')
   setLocale(current)
   setAttachmentCount(count)
  }
  const changed=(event:Event)=>{
   if(event.target instanceof HTMLInputElement&&event.target.type==='file')sync()
  }
  const reset=()=>queueMicrotask(sync)
  form.addEventListener('change',changed)
  form.addEventListener('reset',reset)
  window.addEventListener(LANGUAGE_APPLIED_EVENT,sync)
  sync()
  return ()=>{
   active=false
   form.removeEventListener('change',changed)
   form.removeEventListener('reset',reset)
   window.removeEventListener(LANGUAGE_APPLIED_EVENT,sync)
  }
 },[])
 return <div data-no-translate className="space-y-1">
  <label className="grid gap-1 text-sm">{label}
   <input ref={input} name="photos" type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime" multiple
    aria-invalid={extra>0} aria-describedby={extra>0?helpId+' '+errorId:helpId} className="rounded-lg border bg-background p-2"/>
  </label>
  <p id={helpId} className="text-xs text-muted-foreground">{help.replace('{limit}',String(CREW_ATTACHMENT_BATCH_LIMIT))}</p>
  {extra>0&&<p id={errorId} role="alert" className="text-sm text-red-400">{error.replace('{extra}',String(extra))}</p>}
 </div>
}
