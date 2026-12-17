"use client"

import {lazy,Suspense,useCallback,useEffect,useState} from "react"
import type {InstallMessage} from "./first-use-install-dialog"
import {createClient} from "@/lib/supabase/crew-client"
import {useAuth} from "@/lib/providers"
import {isInstalledPwa} from "@/lib/push-client"
import {
  LANGUAGE_APPLIED_EVENT,
  parseUiLocale,
  type SupportedUiLocale,
} from "@/lib/locale-preferences"
import {
  PWA_INSTALL_PROMPT_EVENT,
  readPwaInstallPrompt,
  dismissPwaInstallPrompt,
  clearQueuedPwaInstallPrompt,
} from "@/lib/pwa-install-prompt"

type InstallPromptEvent=Event&{
  prompt:()=>Promise<void>
  userChoice:Promise<{outcome:"accepted"|"dismissed";platform:string}>
}

const MESSAGE={accepted:"accepted",ios:"iosNotice",manual:"fallback"} as const
const DISMISS_MS=7*24*60*60*1000
// Capture the browser install event immediately; load the optional dialog only
// once needed. A failed optional chunk must not prevent use of the application.
const InstallPromptDialog=lazy(()=>import("./first-use-install-dialog").catch(()=>({default:()=>null})))

function isIos(){
  if(typeof navigator==="undefined")return false
  return /iphone|ipad|ipod/i.test(navigator.userAgent)
}

export function FirstUseInstallPrompt(){
  const {user,loading}=useAuth()
  const [deferred,setDeferred]=useState<InstallPromptEvent|null>(null)
  const [visible,setVisible]=useState(false)
  const [busy,setBusy]=useState(false)
  const [message,setMessage]=useState<InstallMessage>("")
  // Deterministic SSR/client first render; device locale is applied after mount.
  const [locale,setLocale]=useState<SupportedUiLocale>("nl")

  useEffect(()=>{
    const onLanguage=(event:Event)=>{
      const next=parseUiLocale((event as CustomEvent<string>).detail)
      if(next)setLocale(next)
    }
    const handler=(event:Event)=>{
      event.preventDefault()
      setDeferred(event as InstallPromptEvent)
    }
    window.addEventListener(LANGUAGE_APPLIED_EVENT,onLanguage)
    window.addEventListener("beforeinstallprompt",handler)
    return()=>{
      window.removeEventListener(LANGUAGE_APPLIED_EVENT,onLanguage)
      window.removeEventListener("beforeinstallprompt",handler)
    }
  },[])

  useEffect(()=>{
    const evaluate=()=>{
      if(isInstalledPwa()){
        setVisible(false)
        clearQueuedPwaInstallPrompt()
        return
      }
      const {pending:localPending,dismissedAt}=readPwaInstallPrompt()
      const accountPending=!loading&&user?.user_metadata?.pwa_install_prompt_pending===true
      const allowed=!dismissedAt||Date.now()-dismissedAt>DISMISS_MS
      setVisible(Boolean((localPending||accountPending)&&allowed))
    }
    const timer=window.setTimeout(evaluate,0)
    window.addEventListener(PWA_INSTALL_PROMPT_EVENT,evaluate)
    return()=>{
      window.clearTimeout(timer)
      window.removeEventListener(PWA_INSTALL_PROMPT_EVENT,evaluate)
    }
  },[loading,user])

  const finish=useCallback(()=>{
    setVisible(false)
    setMessage("")
    clearQueuedPwaInstallPrompt(true)
    if(user)void createClient().auth.updateUser({data:{pwa_install_prompt_pending:false}}).catch(()=>{})
  },[user])

  useEffect(()=>{
    window.addEventListener("appinstalled",finish)
    return()=>window.removeEventListener("appinstalled",finish)
  },[finish])

  if(!visible)return null

  async function confirm(){
    setBusy(true)
    setMessage("")
    try{
      if(isInstalledPwa()){
        finish()
        return
      }
      if(deferred){
        const prompt=deferred
        setDeferred(null)
        let choice:Awaited<InstallPromptEvent["userChoice"]>|null=null
        try{
          await prompt.prompt()
          choice=await prompt.userChoice
        }catch{/* A stale or refused native prompt must fall back to manual installation. */}
        if(choice){
          if(choice.outcome==="accepted"){
            setMessage(MESSAGE.accepted)
            window.setTimeout(finish,1200)
          }else{
            dismissPwaInstallPrompt()
            setVisible(false)
          }
          return
        }
      }
      setMessage(isIos()?MESSAGE.ios:MESSAGE.manual)
    }finally{
      setBusy(false)
    }
  }

  function dismiss(){
    dismissPwaInstallPrompt()
    setVisible(false)
    if(user)void createClient().auth.updateUser({data:{pwa_install_prompt_pending:false}}).catch(()=>{})
  }

  return <Suspense fallback={null}>
    <InstallPromptDialog locale={locale} message={message} busy={busy} confirm={()=>void confirm()} dismiss={dismiss}/>
  </Suspense>
}
