"use client"

import {withRequestDeadline} from '@/lib/request-deadline'
import Image from "next/image"
import { useEffect, useRef, useState } from "react"
import { humanizeAppError } from "@/lib/client-error-message"
type ImportedEvent={sourceUrl:string;name:string|null;venue:string|null;address:string|null;startAt:string|null;endAt:string|null;imageUrl:string|null}
function displayDate(value:string|null){if(!value)return "Niet gevonden";const date=new Date(value);return Number.isNaN(date.getTime())?"Niet gevonden":date.toLocaleString("nl-BE")}
export function FacebookEventField(){
 const [url,setUrl]=useState("")
 const [event,setEvent]=useState<ImportedEvent|null>(null)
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
    const payload=await response.json().catch(()=>null) as {event?:ImportedEvent;error?:string}|null
    return {response,payload}
   },controller.signal)
   if(request.current!==controller||controller.signal.aborted)return
   if(!response.ok||!payload?.event){setMessage(humanizeAppError(payload?.error||"Facebook-evenement kon niet worden geïmporteerd."));return}
   setEvent(payload.event)
   const missing=[!payload.event.name&&"naam",!payload.event.address&&!payload.event.venue&&"adres",!payload.event.startAt&&"startuur",!payload.event.endAt&&"einduur"].filter(Boolean)
   setMessage(missing.length?"Import gelukt. Vul ontbrekend in: "+missing.join(", ")+".":"Import gelukt. Naam, adres, uren en beschikbare evenementfoto worden automatisch gebruikt.")
  }catch(error){
   if(request.current===controller&&!controller.signal.aborted)setMessage(humanizeAppError(error))
  }finally{
   if(request.current===controller){request.current=null;setBusy(false)}
  }
 }
 return <section className="space-y-3 rounded-xl border border-blue-500/30 bg-blue-500/5 p-3"><div><p className="font-bold">Facebook-evenement importeren</p><p className="text-xs text-muted-foreground">Alleen openbare Facebook-evenementen kunnen automatisch worden uitgelezen. Handmatige velden blijven als fallback beschikbaar.</p></div><div className="flex flex-col gap-2 sm:flex-row"><input name="facebook_event_url" type="url" inputMode="url" value={url} onChange={event=>changeUrl(event.target.value)} onKeyDown={event=>{if(event.key!=="Enter"||event.nativeEvent.isComposing)return;event.preventDefault();if(event.currentTarget.reportValidity())void importEvent()}} placeholder="https://www.facebook.com/events/..." className="min-w-0 flex-1 rounded-lg border bg-background p-3"/><button type="button" disabled={busy||!url.trim()} onClick={()=>void importEvent()} className="rounded-lg border px-4 py-3 font-bold disabled:opacity-50">{busy?"IMPORTEREN…":"IMPORTEREN"}</button></div>{message&&<p role="status" className="text-sm">{message}</p>}{event&&<div className="grid gap-3 rounded-lg border bg-background p-3 text-sm sm:grid-cols-[7rem_1fr]">{event.imageUrl&&<div className="relative h-24 w-28 overflow-hidden rounded-lg border bg-muted sm:row-span-4"><Image src={event.imageUrl} alt="Facebook evenementfoto" fill sizes="112px" unoptimized className="object-cover"/></div>}<p><span className="text-muted-foreground">Naam:</span> {event.name||"Niet gevonden"}</p><p><span className="text-muted-foreground">Locatie:</span> {event.address||event.venue||"Niet gevonden"}</p><p><span className="text-muted-foreground">Start:</span> {displayDate(event.startAt)}</p><p><span className="text-muted-foreground">Einde:</span> {displayDate(event.endAt)}</p></div>}</section>
}
