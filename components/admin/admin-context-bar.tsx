"use client"

import { useEffect, useMemo, useState } from "react"
import { X } from "lucide-react"
import { useAdminSelection } from "@/lib/admin-selection-context"
import { createClient } from "@/lib/supabase/crew-client"
import { requestQueryOnce, withRequestDeadline } from "@/lib/request-deadline"
import type { SupportedUiLocale } from "@/lib/locale-preferences"

const copy={
 nl:['Context','Event','Werkplek','Persoon','geselecteerd','Shift geselecteerd','Context wissen'],
 fr:['Contexte','Événement','Poste','Personne','sélectionné','Service sélectionné','Effacer le contexte'],
 en:['Context','Event','Workplace','Person','selected','Shift selected','Clear context'],
 de:['Kontext','Veranstaltung','Arbeitsplatz','Person','ausgewählt','Schicht ausgewählt','Kontext löschen'],
} as const
type Names={event?:string;workplace?:string;user?:string}
type NameReply={data:{name?:unknown;full_name?:unknown}|null;error:unknown}

export function AdminContextBar({locale='nl'}:{locale?:SupportedUiLocale}={}){
  const {selection:{eventId,workplaceId,userId,shiftId},clearSelection}=useAdminSelection()
  const s=useMemo(()=>createClient(),[])
  const scope=[eventId,workplaceId,userId].join(':')
  const [labels,setLabels]=useState<{scope:string;names:Names}>()
  const names=labels?.scope===scope?labels.names:{}
  const [context,event,workplace,person,selected,shift,clear]=copy[locale]

  useEffect(()=>{
    const controller=new AbortController()
    async function read(key:keyof Names,query:(signal:AbortSignal)=>PromiseLike<NameReply>){
      try{
        const {data,error}=await withRequestDeadline(3500,query,controller.signal)
        const value=key==='user'?data?.full_name:data?.name
        if(error||typeof value!=='string'||!value.trim()||controller.signal.aborted)return
        setLabels(previous=>({scope,names:{...(previous?.scope===scope?previous.names:{}),[key]:value}}))
      }catch{/* This label is optional; the selection remains usable. */}
    }
    // A missing label must not hold or overwrite labels confirmed independently.
    if(eventId)void read('event',signal=>requestQueryOnce(s.from('events').select('name').eq('id',eventId).maybeSingle(),signal))
    if(workplaceId)void read('workplace',signal=>requestQueryOnce(s.from('workplaces').select('name').eq('id',workplaceId).maybeSingle(),signal))
    if(userId)void read('user',signal=>requestQueryOnce(s.rpc('upt_visible_operational_profiles',undefined,{get:true}).select('full_name').eq('id',userId).maybeSingle(),signal))
    return()=>controller.abort()
  },[s,scope,eventId,workplaceId,userId])

  if(!eventId&&!workplaceId&&!userId&&!shiftId)return null

  return <div data-no-translate className="border-b bg-card/70 px-3 py-1.5 text-xs backdrop-blur">
    <div className="mx-auto flex max-w-7xl min-w-0 items-center gap-2">
      <span className="shrink-0 font-bold uppercase tracking-wider text-violet-400">{context}</span>
      <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto whitespace-nowrap">
        {eventId&&<span className="shrink-0 rounded-full border px-2 py-1">{event}: {names.event||selected}</span>}
        {workplaceId&&<span className="shrink-0 rounded-full border px-2 py-1">{workplace}: {names.workplace||selected}</span>}
        {userId&&<span className="shrink-0 rounded-full border px-2 py-1">{person}: {names.user||selected}</span>}
        {shiftId&&!eventId&&!workplaceId&&<span className="shrink-0 rounded-full border px-2 py-1">{shift}</span>}
      </div>
      <button type="button" onClick={clearSelection} className="shrink-0 rounded-lg p-1.5 hover:bg-muted" aria-label={clear} title={clear}><X className="h-4 w-4"/></button>
    </div>
  </div>
}
