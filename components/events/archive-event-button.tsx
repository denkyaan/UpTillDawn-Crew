"use client"

import { eventArchiveCopy } from "@/lib/events/event-archive-copy"
import type { SupportedUiLocale } from "@/lib/locale-preferences"
import { useRef } from "react"
import { archiveEventWithState } from "@/lib/actions/events"
import {useEventLifecycleSubmit} from "./use-event-lifecycle-submit"


export function ArchiveEventButton({eventId,eventName,eventStatus,locale}:{eventId:string;eventName:string;eventStatus:string;locale:SupportedUiLocale}){
  const copy=eventArchiveCopy(locale)
  const dialog=useRef<HTMLDialogElement>(null)
  const {state,action:formAction,pending,reason,setReason,locked}=useEventLifecycleSubmit(locale,"archive",archiveEventWithState)
  const forced=eventStatus!=="closed"
  return <>
    <button type="button" onClick={()=>dialog.current?.showModal()} className="rounded-lg border border-red-500/50 px-3 py-2 font-bold text-red-300">{copy("archive")}</button>
    <dialog ref={dialog} className="w-[min(92vw,34rem)] rounded-2xl border bg-background p-0 text-foreground shadow-2xl backdrop:bg-black/70">
      <form action={formAction} className="space-y-4 p-5">
        <input type="hidden" name="event_id" value={eventId}/>
        {forced&&<input type="hidden" name="force" value="on"/>}
        <div className="space-y-2">
          <h2 className="text-xl font-black">{copy("archiveTitle")}</h2>
          <p className="text-sm text-muted-foreground">{copy("archiveHint")}</p>
          <p className="rounded-xl border p-3 font-semibold">{eventName}</p>
        </div>
        {forced&&<div className="space-y-2 rounded-xl border border-amber-500/40 p-3">
          <p className="text-sm font-bold text-amber-500">{copy("notClosed")}</p>
          <p className="text-xs text-muted-foreground">{copy("forceHint")}</p>
          <textarea name="reason" value={reason} onChange={event=>setReason(event.currentTarget.value)} disabled={locked} required minLength={5} maxLength={1000} aria-label={copy("forceReason")} placeholder={copy("forceReason")} className="min-h-24 w-full rounded-xl border bg-background p-3"/>
        </div>}
        {state.error&&<p role="alert" className="rounded-xl border border-red-500/40 p-3 text-sm text-red-400">{state.error}</p>}
        {state.unconfirmed&&<button type="button" onClick={()=>window.location.reload()} className="rounded-xl border px-4 py-3 font-bold">{copy("refresh")}</button>}
        <div className="flex justify-end gap-2">
          <button type="button" disabled={pending} onClick={()=>dialog.current?.close()} className="rounded-xl border px-4 py-3 font-bold">{copy("cancel")}</button>
          <button disabled={locked} className="rounded-xl bg-red-700 px-4 py-3 font-black text-white disabled:opacity-50">{copy(pending?'archiving':'archive').toLocaleUpperCase(locale)}</button>
        </div>
      </form>
    </dialog>
  </>
}
