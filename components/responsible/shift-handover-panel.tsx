"use client"

import Link from "next/link"
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react"
import { acceptShiftHandover, saveShiftHandover } from "@/lib/actions/uptilldawn"
import { handoverCanBeAccepted, type HandoverStatus } from "@/lib/shift-handover"
import {handoverSaveCopy} from "@/lib/operations/handover-save-receipt"
import type {SupportedUiLocale} from "@/lib/locale-preferences"
import type { Json } from "@/types/crew-database"

export type HandoverScope={
  eventId:string
  eventName:string
  workplaceId:string
  workplaceName:string
  candidatesUnavailable?:boolean
}

export type HandoverCandidate={
  eventId:string
  workplaceId:string
  userId:string
  fullName:string
}

export type HandoverView={
  id:string
  eventId:string
  workplaceId:string
  outgoingResponsibleId:string
  outgoingName:string
  incomingResponsibleId:string|null
  incomingName:string|null
  status:HandoverStatus
  openTaskIds:string[]
  openIncidentIds:string[]
  equipmentNotes:string|null
  notes:string|null
  createdAt:string
  updatedAt:string
  readyAt:string|null
  acceptedAt:string|null
  inventorySnapshot:Json|null
}

function inventoryMetric(snapshot:Json|null,key:string){
  if(!snapshot||typeof snapshot!=="object"||Array.isArray(snapshot))return 0
  const value=snapshot[key]
  return typeof value==="number"&&Number.isFinite(value)?value:0
}

function inventoryCapturedAt(snapshot:Json|null){
  if(!snapshot||typeof snapshot!=="object"||Array.isArray(snapshot))return null
  const value=snapshot.captured_at
  return typeof value==="string"?value:null
}

function InventorySnapshot({snapshot}:{snapshot:Json|null}){
  if(!snapshot)return null
  const items=inventoryMetric(snapshot,"item_count")
  const issued=inventoryMetric(snapshot,"issued_quantity")
  const damaged=inventoryMetric(snapshot,"damaged_quantity")
  const missing=inventoryMetric(snapshot,"missing_quantity")
  const low=inventoryMetric(snapshot,"low_stock_count")
  const captured=inventoryCapturedAt(snapshot)
  if(!items&&!issued&&!damaged&&!missing&&!low)return null
  return <div className="rounded-lg border p-3 text-sm">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="font-semibold">Materiaalstatus bij klaarzetten</p>
      {captured&&<span className="text-xs text-muted-foreground">{new Date(captured).toLocaleString("nl-BE")}</span>}
    </div>
    <p className="mt-1 text-muted-foreground">{issued} uitgegeven · {damaged} beschadigd · {missing} vermist · {low} lage/lege voorraad</p>
    <Link href="/workplaces" className="mt-2 inline-block font-semibold underline">ACTUEEL MATERIAAL BEKIJKEN</Link>
  </div>
}

function canAccept(row:HandoverView){
  return handoverCanBeAccepted({
    id:row.id,
    eventId:row.eventId,
    workplaceId:row.workplaceId,
    outgoingResponsibleId:row.outgoingResponsibleId,
    incomingResponsibleId:row.incomingResponsibleId,
    status:row.status,
    openTaskIds:row.openTaskIds,
    openIncidentIds:row.openIncidentIds,
    equipmentNotes:row.equipmentNotes,
    notes:row.notes,
    createdAt:Date.parse(row.createdAt),
    acceptedAt:row.acceptedAt?Date.parse(row.acceptedAt):null,
  })
}

function HandoverActionForm({children,action,locale,className}:{
 children:ReactNode;action:(fd:FormData)=>Promise<void>;locale:SupportedUiLocale;className?:string
}){
 const active=useRef(false)
 const [busy,setBusy]=useState(false)
 const [unconfirmed,setUnconfirmed]=useState(false)

 async function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault()
  if(active.current)return
  const submitter=(event.nativeEvent as SubmitEvent).submitter
  const payload=new FormData(event.currentTarget,submitter??undefined)
  active.current=true
  setBusy(true)
  setUnconfirmed(false)
  try{await action(payload)}
  catch{setUnconfirmed(true)}
  finally{active.current=false;setBusy(false)}
 }

 return <form action={action} onSubmit={submit} aria-busy={busy} className={className}>
  <fieldset disabled={busy} className="contents">{children}</fieldset>
  {unconfirmed&&<p role="alert" data-no-translate className="mt-2 text-sm text-amber-600">{handoverSaveCopy[locale]}</p>}
 </form>
}

export function ShiftHandoverPanel({
  userId,
  scopes,
  candidates,
  handovers,
  focusHandoverId,
  locale="nl",
}:{
  userId:string
  scopes:HandoverScope[]
  candidates:HandoverCandidate[]
  handovers:HandoverView[]
  focusHandoverId?:string
  locale?:SupportedUiLocale
}){
  const incomingReady=handovers.filter(row=>row.incomingResponsibleId===userId&&row.status==="ready")
  const accepted=handovers.filter(row=>row.status==="accepted").slice(0,3)
  const focusAnchor=incomingReady.some(row=>row.id===focusHandoverId)?`handover-${focusHandoverId}`:null
  useEffect(()=>{
    if(!focusAnchor)return
    const article=document.getElementById(focusAnchor)
    article?.focus({preventScroll:true})
    article?.scrollIntoView({block:"start"})
  },[focusAnchor])

  return <section className="space-y-4 rounded-2xl border p-4">
    <div>
      <h2 className="text-xl font-bold">Shift overdracht</h2>
      <p className="text-sm text-muted-foreground">Leg open werk en aandachtspunten vast voor de volgende verantwoordelijke.</p>
    </div>

    {incomingReady.length>0&&<div className="space-y-3">
      <h3 className="text-sm font-black uppercase tracking-wide text-violet-300">Te accepteren</h3>
      {incomingReady.map(row=>{
        const scope=scopes.find(item=>item.eventId===row.eventId&&item.workplaceId===row.workplaceId)
        return <article key={row.id} id={`handover-${row.id}`} tabIndex={-1} className="scroll-mt-24 space-y-3 rounded-xl border border-violet-500/40 bg-violet-500/5 p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="font-bold">{scope?.eventName||"Evenement"} · {scope?.workplaceName||"Werkplek"}</p>
              <p className="text-sm text-muted-foreground">Van {row.outgoingName||"Verantwoordelijke"} · {row.openTaskIds.length} open taken · {row.openIncidentIds.length} open incidenten</p>
            </div>
            <span className="rounded-full border px-3 py-1 text-xs font-bold">KLAAR</span>
          </div>
          <InventorySnapshot snapshot={row.inventorySnapshot}/>
          {row.equipmentNotes&&<div><p className="text-xs font-bold uppercase text-muted-foreground">Materiaalnotities</p><p className="whitespace-pre-wrap text-sm">{row.equipmentNotes}</p></div>}
          {row.notes&&<div><p className="text-xs font-bold uppercase text-muted-foreground">Notities</p><p className="whitespace-pre-wrap text-sm">{row.notes}</p></div>}
          <div className="flex flex-wrap gap-2 text-sm">
            {row.openTaskIds.length>0&&<Link href="/tasks" className="rounded-lg border px-3 py-2">OPEN TAKEN BEKIJKEN</Link>}
            {row.openIncidentIds.length>0&&<Link href="/incidents" className="rounded-lg border px-3 py-2">OPEN INCIDENTEN BEKIJKEN</Link>}
          </div>
          {canAccept(row)&&<HandoverActionForm action={acceptShiftHandover} locale={locale}>
            <input type="hidden" name="handover_id" value={row.id}/>
            <button className="w-full rounded-lg bg-violet-600 p-3 font-bold text-white">OVERDRACHT ACCEPTEREN</button>
          </HandoverActionForm>}
        </article>
      })}
    </div>}

    {scopes.map(scope=>{
      const current=handovers.find(row=>
        row.eventId===scope.eventId
        &&row.workplaceId===scope.workplaceId
        &&row.outgoingResponsibleId===userId
        &&row.status!=="accepted"
      )
      const options=candidates.filter(item=>item.eventId===scope.eventId&&item.workplaceId===scope.workplaceId)
      return <details key={scope.eventId+":"+scope.workplaceId} className="rounded-xl border p-3" open={Boolean(current)}>
        <summary data-assigned-workplace-id={scope.workplaceId} className="cursor-pointer font-semibold">{scope.eventName} · {scope.workplaceName}{current?" · "+(current.status==="ready"?"klaar":"concept"):""}</summary>
        <HandoverActionForm action={saveShiftHandover} locale={locale} className="mt-3">
         <fieldset disabled={scope.candidatesUnavailable} className="grid gap-3">
          <input type="hidden" name="event_id" value={scope.eventId}/>
          <input type="hidden" name="workplace_id" value={scope.workplaceId}/>
          <label className="grid gap-1 text-sm">
            Inkomende verantwoordelijke
            <select name="incoming_user_id" required defaultValue={current?.incomingResponsibleId||""} className="rounded-lg border bg-background p-3">
              <option value="">Nog niet gekozen</option>
              {scope.candidatesUnavailable&&current?.incomingResponsibleId&&<option value={current.incomingResponsibleId}>{current.incomingName||"Verantwoordelijke"}</option>}
              {options.map(option=><option key={option.userId} value={option.userId}>{option.fullName}</option>)}
            </select>
          </label>
          <label className="grid gap-1 text-sm">
            Materiaal / apparatuur
            <textarea name="equipment_notes" maxLength={2000} defaultValue={current?.equipmentNotes||""} placeholder="Status, tekorten, defecten, sleutels…" className="min-h-20 rounded-lg border bg-background p-3"/>
          </label>
          <label className="grid gap-1 text-sm">
            Overige overdrachtsnotities
            <textarea name="notes" maxLength={4000} defaultValue={current?.notes||""} placeholder="Belangrijke context voor de volgende verantwoordelijke…" className="min-h-24 rounded-lg border bg-background p-3"/>
          </label>
          {current?.status==="ready"&&<>
            <p className="rounded-lg border border-amber-500/40 bg-amber-500/5 p-3 text-sm">Snapshot: {current.openTaskIds.length} open taken · {current.openIncidentIds.length} open incidenten. Opnieuw klaarzetten vernieuwt de snapshot.</p>
            <InventorySnapshot snapshot={current.inventorySnapshot}/>
          </>}
          {!scope.candidatesUnavailable&&!options.length&&<p className="text-sm text-muted-foreground">Er is momenteel geen andere verantwoordelijke aan deze werkplek gekoppeld. Een concept kan wel worden opgeslagen.</p>}
          <div className="grid gap-2 sm:grid-cols-2">
            <button name="mark_ready" value="false" formNoValidate className="rounded-lg border p-3 font-bold">CONCEPT OPSLAAN</button>
            <button name="mark_ready" value="true" disabled={!options.length} className="rounded-lg bg-violet-600 p-3 font-bold text-white disabled:opacity-50">KLAAR VOOR OVERDRACHT</button>
          </div>
         </fieldset>
        </HandoverActionForm>
      </details>
    })}

    {accepted.length>0&&<details className="rounded-xl border p-3">
      <summary className="cursor-pointer font-semibold">Recent geaccepteerd</summary>
      <div className="mt-3 space-y-2">
        {accepted.map(row=><div key={row.id} className="rounded-lg border p-3 text-sm">
          <p className="font-semibold">{row.outgoingName||"Verantwoordelijke"} → {row.incomingName||"Verantwoordelijke"}</p>
          <p className="text-muted-foreground">{row.openTaskIds.length} taken · {row.openIncidentIds.length} incidenten · geaccepteerd {row.acceptedAt?new Date(row.acceptedAt).toLocaleString("nl-BE"):""}</p>
        </div>)}
      </div>
    </details>}
  </section>
}
