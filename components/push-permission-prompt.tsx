"use client"

import { lazy,Suspense,useEffect,useState } from "react"
import { useSearchParams } from "next/navigation"
import { enablePushNotifications,getPushState,isInstalledPwa,type PushState } from "@/lib/push-client"
import { useAuth } from "@/lib/providers"

const WEEK=7*24*60*60*1000
const dismissKey="upt-push-prompt-dismissed"
let dismissedOnThisPage=0
const PromptPanel=lazy(()=>import("./push-permission-prompt-panel").catch(()=>({default:()=>null})))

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

  return <Suspense fallback={null}>
    <PromptPanel busy={busy} failed={state==="error"} enable={()=>void enable()} dismiss={later}/>
  </Suspense>
}
