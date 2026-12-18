"use client"

import { useEffect,useState } from "react"
import { useSearchParams } from "next/navigation"
import { BellRing } from "lucide-react"
import { enablePushNotifications,getPushState,isInstalledPwa,type PushState } from "@/lib/push-client"
import { useAuth } from "@/lib/providers"

const WEEK=7*24*60*60*1000
const dismissKey="upt-push-prompt-dismissed"
let dismissedOnThisPage=0

function dismissedAt(){
  try{
    const stored=Number(window.localStorage.getItem(dismissKey))
    return Number.isFinite(stored)?Math.max(stored,dismissedOnThisPage):dismissedOnThisPage
  }catch{return dismissedOnThisPage}
}

export function PushPermissionPrompt(){
  const {user,profile,loading}=useAuth()
  const searchParams=useSearchParams()
  const inTraining=searchParams.get("tour")==="1"
  const canPrompt=!loading&&Boolean(user&&profile?.approved)
  const [visible,setVisible]=useState(false)
  const [busy,setBusy]=useState(false)
  const [state,setState]=useState<PushState>("default")

  useEffect(()=>{
    let cancelled=false
    if(!canPrompt||inTraining)return()=>{cancelled=true}
    void (async()=>{
      if(!isInstalledPwa())return
      let current=await getPushState()
      // Permission may already be granted while the local/server subscription
      // needs a silent refresh (for example after a service-worker/VAPID update).
      // Repair that state without showing the permission prompt again.
      if(current==="default"&&typeof Notification!=="undefined"&&Notification.permission==="granted"){
        current=await enablePushNotifications({requestPermission:false})
      }
      if(cancelled)return
      setState(current)
      const dismissed=dismissedAt()
      const permissionNeedsConsent=typeof Notification!=="undefined"&&Notification.permission==="default"
      setVisible(current==="default"&&permissionNeedsConsent&&(!dismissed||Date.now()-dismissed>WEEK))
    })()
    return()=>{cancelled=true}
  },[canPrompt,inTraining])

  if(!canPrompt||inTraining||!visible)return null

  const enable=async()=>{
    setBusy(true)
    const next=await enablePushNotifications({requestPermission:true})
    setState(next)
    setBusy(false)
    if(next==="granted"||next==="denied")setVisible(false)
  }

  const later=()=>{
    dismissedOnThisPage=Date.now()
    // Keep Later usable in this view even if the device refuses storage.
    try{window.localStorage.setItem(dismissKey,String(dismissedOnThisPage))}catch{}
    setVisible(false)
  }

  return <aside className="fixed inset-x-3 bottom-20 z-[70] rounded-2xl border border-violet-500/40 bg-card p-4 shadow-2xl md:bottom-4 md:left-auto md:max-w-sm" aria-live="polite">
    <div className="flex gap-3">
      <BellRing className="mt-1 h-5 w-5 shrink-0 text-violet-400"/>
      <div className="min-w-0 flex-1">
        <p className="font-black">Pushmeldingen inschakelen?</p>
        <p className="mt-1 text-sm text-muted-foreground">Ontvang meldingen van Up Till Dawn ook wanneer de app niet open staat.</p>
        {state==="error"&&<p className="mt-2 text-xs text-red-400">Activeren is niet gelukt. Probeer opnieuw.</p>}
        <div className="mt-3 flex gap-2">
          <button type="button" disabled={busy} onClick={()=>void enable()} className="rounded-lg bg-violet-600 px-3 py-2 text-sm font-bold disabled:opacity-50">{busy?"ACTIVEREN…":"TOESTAAN"}</button>
          <button type="button" onClick={later} className="rounded-lg border px-3 py-2 text-sm">Later</button>
        </div>
      </div>
    </div>
  </aside>
}
