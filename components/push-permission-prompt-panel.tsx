"use client"

import {BellRing} from "lucide-react"
import type {ReactElement} from "react"

export default function PushPermissionPromptPanel({busy,failed,enable,dismiss}:{
  busy:boolean;failed:boolean;enable:()=>void;dismiss:()=>void
}):ReactElement|null{
  return <aside className="fixed inset-x-3 bottom-20 z-[70] rounded-2xl border border-violet-500/40 bg-card p-4 shadow-2xl md:bottom-4 md:left-auto md:max-w-sm" aria-live="polite">
    <div className="flex gap-3">
      <BellRing className="mt-1 h-5 w-5 shrink-0 text-violet-400"/>
      <div className="min-w-0 flex-1">
        <p className="font-black">Pushmeldingen inschakelen?</p>
        <p className="mt-1 text-sm text-muted-foreground">Ontvang meldingen van Up Till Dawn ook wanneer de app niet open staat.</p>
        {failed&&<p className="mt-2 text-xs text-red-400">Activeren is niet gelukt. Probeer opnieuw.</p>}
        <div className="mt-3 flex gap-2">
          <button type="button" disabled={busy} onClick={enable} className="rounded-lg bg-violet-600 px-3 py-2 text-sm font-bold disabled:opacity-50">{busy?"ACTIVEREN…":"TOESTAAN"}</button>
          <button type="button" onClick={dismiss} className="rounded-lg border px-3 py-2 text-sm">Later</button>
        </div>
      </div>
    </div>
  </aside>
}
