"use client"

import {withRequestDeadline} from '@/lib/request-deadline'
import Image from "next/image"
import { useEffect, useRef, useState } from "react"
import { humanizeAppError } from "@/lib/client-error-message"
import type {FacebookEventInfo} from '@/lib/facebook-event'
import {facebookPreviewCopy,observeFacebookPreview} from '@/lib/events/facebook-preview'
import {operationalClock} from '@/lib/events/operational-clock'
import type {SupportedUiLocale} from '@/lib/locale-preferences'

export function FacebookEventField({locale='nl'}:{locale?:SupportedUiLocale}){
 const copy=facebookPreviewCopy[locale]
 const displayDate=(value:string|null)=>value?operationalClock(value,locale):copy.unknown
 const [url,setUrl]=useState("")
 const [event,setEvent]=useState<FacebookEventInfo|null>(null)
 const [message,setMessage]=useState("")
 const [busy,setBusy]=useState(false)
 const request=useRef<AbortController|null>(null)
 useEffect(()=>()=>{request.current?.abort();request.current=null},[])
 function changeUrl(value:string){
  request.current?.abort()
  request.current=null
  setBusy(false)
  setUrl(value)
  setEvent(null)
  setMessage("")
 }
 async function importEvent(){
  const value=url.trim()
  if(!value||request.current)return
  const controller=new AbortController()
  request.current=controller
  setMessage("");setEvent(null);setBusy(true)
  try{
   const {response,payload}=await withRequestDeadline(10000,async signal=>{
    const response=await fetch("/api/facebook-event?url="+encodeURIComponent(value),{signal,cache:"no-store",headers:{Accept:"application/json"}})
    const payload=await response.json().catch(()=>null) as {error?:unknown}|null
    return {response,payload}
   },controller.signal)
   if(request.current!==controller||controller.signal.aborted)return
   const preview=response.ok?observeFacebookPreview(payload):null
   if(!preview){setMessage(copy.failed);return}
   setEvent(preview)
   const missing=[!preview.name,!preview.address&&!preview.venue,!preview.startAt,!preview.endAt]
    .flatMap((absent,i)=>absent?[copy.fields[i]]:[])
   setMessage(missing.length?copy.missing+missing.join(", ")+".":copy.complete)
  }catch(error){
   if(request.current===controller&&!controller.signal.aborted)setMessage(locale==='nl'?humanizeAppError(error):copy.failed)
  }finally{
   if(request.current===controller){request.current=null;setBusy(false)}
  }
 }
 return <section data-no-translate className="space-y-3 rounded-xl border border-blue-500/30 bg-blue-500/5 p-3"><div><p className="font-bold">{copy.title}</p><p className="text-xs text-muted-foreground">{copy.help}</p></div><div className="flex flex-col gap-2 sm:flex-row"><input name="facebook_event_url" aria-label={copy.link} type="url" inputMode="url" value={url} onChange={event=>changeUrl(event.target.value)} onKeyDown={event=>{if(event.key!=="Enter"||event.nativeEvent.isComposing)return;event.preventDefault();if(event.currentTarget.reportValidity())void importEvent()}} placeholder="https://www.facebook.com/events/..." className="min-w-0 flex-1 rounded-lg border bg-background p-3"/><button type="button" disabled={busy||!url.trim()} onClick={()=>void importEvent()} className="rounded-lg border px-4 py-3 font-bold disabled:opacity-50">{busy?copy.loading:copy.load}</button></div>{message&&<p role="status" className="text-sm">{message}</p>}{event&&<div className="grid gap-3 rounded-lg border bg-background p-3 text-sm sm:grid-cols-[7rem_1fr]">{event.imageUrl&&<div className="relative h-24 w-28 overflow-hidden rounded-lg border bg-muted sm:row-span-4"><Image src={event.imageUrl} alt={copy.photo} fill sizes="112px" unoptimized className="object-cover"/></div>}<p><span className="text-muted-foreground">{copy.labels[0]}:</span> {event.name||copy.unknown}</p><p><span className="text-muted-foreground">{copy.labels[1]}:</span> {event.address||event.venue||copy.unknown}</p><p><span className="text-muted-foreground">{copy.labels[2]}:</span> {displayDate(event.startAt)}</p><p><span className="text-muted-foreground">{copy.labels[3]}:</span> {displayDate(event.endAt)}</p></div>}</section>
}
