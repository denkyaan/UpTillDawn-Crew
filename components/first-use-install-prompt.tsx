"use client"

import {lazy,Suspense,useCallback,useEffect,useRef,useState,useSyncExternalStore} from "react"
import type {InstallMessage} from "./first-use-install-dialog"
import {createClient} from "@/lib/supabase/crew-client"
import {useAuth} from "@/lib/providers"
import {withRequestDeadline} from "@/lib/request-deadline"
import {
  LANGUAGE_APPLIED_EVENT,
  activeUiLocale,
  type SupportedUiLocale,
} from "@/lib/locale-preferences"
import {
  PWA_INSTALL_PROMPT_EVENT,
  PWA_INSTALL_PROMPT_PENDING_KEY,
  isInstalledPwa,
  isPwaInstallStorageChange,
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

function subscribeToUiLocale(notify:()=>void){
  window.addEventListener(LANGUAGE_APPLIED_EVENT,notify)
  return ()=>window.removeEventListener(LANGUAGE_APPLIED_EVENT,notify)
}
const serverUiLocale=():SupportedUiLocale=>"nl"

export function FirstUseInstallPrompt(){
  const {user,loading}=useAuth()
  const [deferred,setDeferred]=useState<InstallPromptEvent|null>(null)
  const [visible,setVisible]=useState(false)
  const accountKey=user?.id??""
  const [busyFor,setBusyFor]=useState<string|null>(null)
  const busy=busyFor===accountKey
  const [message,setMessage]=useState<InstallMessage>("")
  const attempt=useRef<AbortController|null>(null)
  const finishTimer=useRef<number|null>(null)
  const completedFor=useRef<string|null>(null)
  const cancelAttempt=useCallback(()=>{
    attempt.current?.abort()
    attempt.current=null
    if(finishTimer.current!==null)window.clearTimeout(finishTimer.current)
    finishTimer.current=null
  },[])
  useEffect(()=>()=>{
    // A native dialog may still resolve after sign-out. Release the old
    // account's busy state now so signing back in can start manual recovery.
    cancelAttempt()
    setBusyFor(null)
    setMessage("")
  },[cancelAttempt,accountKey])

  // Read the current language even if the app applied it before this mounted.
  const locale=useSyncExternalStore(subscribeToUiLocale,activeUiLocale,serverUiLocale)

  useEffect(()=>{
    const handler=(event:Event)=>{
      event.preventDefault()
      setDeferred(event as InstallPromptEvent)
    }
    window.addEventListener("beforeinstallprompt",handler)
    return()=>{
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
    const refreshVisiblePage=()=>{if(document.visibilityState==="visible")evaluate()}
    const requestInstall=()=>{
      completedFor.current=null
      evaluate()
    }
    const refreshFromPeer=(event:StorageEvent)=>{
      if(!isPwaInstallStorageChange(event.key))return
      if(event.key===PWA_INSTALL_PROMPT_PENDING_KEY&&event.newValue==="1")completedFor.current=null
      evaluate()
    }
    const timer=window.setTimeout(evaluate,0)
    window.addEventListener("storage",refreshFromPeer)
    document.addEventListener("visibilitychange",refreshVisiblePage)
    window.addEventListener("focus",refreshVisiblePage)
    window.addEventListener(PWA_INSTALL_PROMPT_EVENT,requestInstall)
    return()=>{
      window.clearTimeout(timer)
      window.removeEventListener("storage",refreshFromPeer)
      document.removeEventListener("visibilitychange",refreshVisiblePage)
      window.removeEventListener(PWA_INSTALL_PROMPT_EVENT,requestInstall)
      window.removeEventListener("focus",refreshVisiblePage)
    }
  },[loading,user])

  const finish=useCallback(()=>{
    // The fallback timer and the browser can both report the same installation.
    // Once settled, only an explicit new request may reopen it for this account.
    if(completedFor.current===accountKey)return
    completedFor.current=accountKey
    cancelAttempt()
    setBusyFor(null)
    setVisible(false)
    setMessage("")
    // The browser tab can stay open outside standalone mode after installation.
    // Remember completion locally while the account update is pending or unavailable.
    dismissPwaInstallPrompt()
    if(user)void createClient().auth.updateUser({data:{pwa_install_prompt_pending:false}}).catch(()=>{})
  },[accountKey,cancelAttempt,user])

  useEffect(()=>{
    window.addEventListener("appinstalled",finish)
    return()=>window.removeEventListener("appinstalled",finish)
  },[finish])

  if(!visible)return null

  async function confirm(){
    if(attempt.current||finishTimer.current!==null)return
    const controller=new AbortController()
    attempt.current=controller
    setBusyFor(accountKey)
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
          // Start the native dialog during the click, not after an async task.
          const opened=prompt.prompt()
          choice=await withRequestDeadline(30_000,async signal=>{
            await opened
            signal.throwIfAborted()
            return prompt.userChoice
          },controller.signal)
        }catch{/* A stale or refused native prompt must fall back to manual installation. */}
        if(controller.signal.aborted)return
        if(choice?.outcome==="accepted"||choice?.outcome==="dismissed"){
          if(choice.outcome==="accepted"){
            setMessage(MESSAGE.accepted)
            finishTimer.current=window.setTimeout(finish,1200)
          }else{
            dismissPwaInstallPrompt()
            setVisible(false)
          }
          return
        }
      }
      setMessage(isIos()?MESSAGE.ios:MESSAGE.manual)
    }finally{
      if(attempt.current===controller){
        attempt.current=null
        setBusyFor(null)
      }
    }
  }

  return <Suspense fallback={null}>
    <InstallPromptDialog locale={locale} message={message} busy={busy} confirm={()=>void confirm()} dismiss={finish}/>
  </Suspense>
}
