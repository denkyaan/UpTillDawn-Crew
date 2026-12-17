"use client"

import {eventArchiveCopy,eventArchiveStatus} from '@/lib/events/event-archive-copy'
import {operationalClock} from '@/lib/events/operational-clock'
import type {SupportedUiLocale} from '@/lib/locale-preferences'
import Link from "next/link"
import { useMemo, useRef, useState } from "react"
import {eventCommandPath,type EventCommandWorkspace} from "@/lib/events/event-command-navigation"
import { restoreEventWithState } from "@/lib/actions/events"
import {useEventLifecycleSubmit} from "./use-event-lifecycle-submit"

export type ArchivedEventSummary={
  id:string;name:string;venue:string|null;address:string|null;startAt:string;endAt:string;
  archivedAt:string|null;archivedByName:string|null;archiveReason:string|null;preArchiveStatus:string|null
}

function RestoreButton({event,locale}:{event:ArchivedEventSummary;locale:SupportedUiLocale}){
  const copy=eventArchiveCopy(locale)
  const dialog=useRef<HTMLDialogElement>(null)
  const {state,action:formAction,pending,reason,setReason,locked}=useEventLifecycleSubmit(locale,"restore",restoreEventWithState)
  return <>
    <button type="button" onClick={()=>dialog.current?.showModal()} className="rounded-xl border px-3 py-2 text-sm font-bold">{copy("restore")}</button>
    <dialog ref={dialog} className="w-[min(92vw,32rem)] rounded-2xl border bg-background p-0 text-foreground shadow-2xl backdrop:bg-black/70">
      <form action={formAction} className="space-y-4 p-5">
        <input type="hidden" name="event_id" value={event.id}/>
        <div className="space-y-2">
          <h2 className="text-xl font-black">{copy("restoreTitle")}</h2>
          <p className="text-sm text-muted-foreground">{copy("restoreHint")}</p>
          <p className="rounded-xl border p-3 font-semibold">{event.name}</p>
        </div>
        <textarea name="reason" value={reason} onChange={event=>setReason(event.currentTarget.value)} disabled={locked} maxLength={1000} aria-label={copy("restoreNote")} placeholder={copy("restoreNote")} className="min-h-20 w-full rounded-xl border bg-background p-3"/>
        {state.error&&<p role="alert" className="rounded-xl border border-red-500/40 p-3 text-sm text-red-400">{state.error}</p>}
        {state.unconfirmed&&<button type="button" onClick={()=>window.location.reload()} className="rounded-xl border px-4 py-3 font-bold">{copy("refresh")}</button>}
        <div className="flex justify-end gap-2">
          <button type="button" disabled={pending} onClick={()=>dialog.current?.close()} className="rounded-xl border px-4 py-3 font-bold">{copy("cancel")}</button>
          <button disabled={locked} className="rounded-xl bg-violet-600 px-4 py-3 font-black text-white disabled:opacity-50">{copy(pending?'restoring':'restore').toLocaleUpperCase(locale)}</button>
        </div>
      </form>
    </dialog>
  </>
}

export function ArchiveCenter({events,locale,workspace="crew",focusedEventId}:{events:ArchivedEventSummary[];locale:SupportedUiLocale;workspace?:EventCommandWorkspace;focusedEventId?:string}){
  const copy=eventArchiveCopy(locale)
  const [query,setQuery]=useState("")
  const filtered=useMemo(()=>{
    const needle=query.trim().toLocaleLowerCase()
    if(!needle)return events
    const searchDate=(value:string)=>[operationalClock(value,locale),new Date(value).toLocaleDateString("nl-BE",{timeZone:"Europe/Brussels"})]
    return events.filter(event=>[event.name,event.venue||"",event.address||"",...searchDate(event.startAt),...(event.archivedAt?searchDate(event.archivedAt):[])].join(" ").toLocaleLowerCase().includes(needle))
  },[events,locale,query])
  return <section className="space-y-4 rounded-2xl border p-4">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div><p className="text-xs font-black uppercase tracking-[.2em] text-violet-400">{copy("tag")}</p><h2 className="text-xl font-black">{copy("title")}</h2><p className="text-sm text-muted-foreground">{copy("intro")}</p></div>
      <span className="rounded-full border px-3 py-1 text-xs font-bold">{events.length} · {copy("archived")}</span>
    </div>
    <input type="search" value={query} onChange={event=>setQuery(event.target.value)} aria-label={copy("search")} placeholder={copy("search")} className="w-full rounded-xl border bg-background p-3"/>
    {!filtered.length?<p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">{copy("empty")}</p>:<div className="grid gap-3">
      {filtered.map(event=><article key={event.id} data-archived-event-id={event.id} className={event.id===focusedEventId?"rounded-xl border border-violet-500/70 p-4":"rounded-xl border p-4"}>
        <div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="text-lg font-black">{event.name}</h3><p className="text-sm text-muted-foreground">{operationalClock(event.startAt,locale)} → {operationalClock(event.endAt,locale)}</p>{(event.venue||event.address)&&<p className="text-sm text-muted-foreground">{event.venue||event.address}</p>}</div><span className="rounded-full border px-3 py-1 text-xs font-black">{copy("archived")}</span></div>
        <div className="mt-3 grid gap-2 text-sm md:grid-cols-2"><p><b>{copy("archivedAt")}:</b> {event.archivedAt?operationalClock(event.archivedAt,locale):copy("unknown")}</p><p><b>{copy("by")}:</b> {event.archivedByName||copy("unknown")}</p><p><b>{copy("previous")}:</b> {eventArchiveStatus(locale,event.preArchiveStatus)}</p>{event.archiveReason&&<p><b>{copy("reason")}:</b> {event.archiveReason}</p>}</div>
        <div className="mt-4 flex flex-wrap gap-2"><Link prefetch={false} href={eventCommandPath(workspace,event.id)} className="rounded-xl border px-3 py-2 text-sm font-bold">{copy("history")}</Link><RestoreButton event={event} locale={locale}/></div>
      </article>)}
    </div>}
  </section>
}
