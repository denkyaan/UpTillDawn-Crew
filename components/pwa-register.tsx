"use client"

import { useEffect } from "react"
import { useRouter } from "next/navigation"
import { clearLocalPushSubscription,enablePushNotifications,refreshPushBadge,supportsWebPush } from "@/lib/push-client"
import { queued,queuedUploads,synchronize } from "@/lib/crew-queue"
import { useAuth } from "@/lib/providers"

type PeriodicSyncManagerLike={
  getTags:()=>Promise<string[]>
  register:(tag:string,options:{minInterval:number})=>Promise<void>
}

export function PwaRegister(){
  const router=useRouter()
  const {user,profile,loading}=useAuth()
  const canUsePush=!loading&&Boolean(user&&profile?.approved)

  useEffect(()=>{
    const {serviceWorker}=navigator
    if(serviceWorker&&!loading&&!canUsePush)void clearLocalPushSubscription()

    let disposed=false
    let reloading=false
    let updateReloadPending=false
    let activationRuntimeBusy=false
    let reloadRuntimeBusy=false
    let activationRequested=false
    let waitingWorker:ServiceWorker|null=null
    let activeController=serviceWorker?.controller
    let lastFreshAt=0
    let freshnessRun:Promise<void>|null=null

    const hasPendingCrewData=async()=>{
      if(!user?.id)return false
      const [ops,uploads]=await Promise.all([queued(user.id),queuedUploads(user.id)])
      return ops.length>0||uploads.length>0
    }

    const safelyActivateUpdate=async()=>{
      if(disposed||activationRequested||activationRuntimeBusy||reloadRuntimeBusy||!waitingWorker||!navigator.onLine)return
      activationRuntimeBusy=true
      try{
        if(user?.id)await synchronize(user.id).catch(()=>{})
        if(await hasPendingCrewData())return
        if(disposed||!navigator.onLine||reloadRuntimeBusy)return
        waitingWorker.postMessage({type:"UPT_ACTIVATE_UPDATE"})
        activationRequested=true
      }catch{}finally{activationRuntimeBusy=false}
    }

    const safelyReloadForUpdate=async()=>{
      if(disposed||reloading||reloadRuntimeBusy||!navigator.onLine||document.visibilityState!=="visible")return
      reloadRuntimeBusy=true
      try{
        if(freshnessRun)await freshnessRun.catch(()=>{})
        if(disposed||reloading)return
        if(user?.id&&navigator.onLine)await synchronize(user.id).catch(()=>{})
        if(await hasPendingCrewData())return
        if(disposed||!navigator.onLine||document.visibilityState!=="visible")return
        reloading=true
        window.location.reload()
      }catch{}finally{reloadRuntimeBusy=false}
    }

    const keepFresh=async({force=false}:{force?:boolean}={})=>{
      if(disposed||reloading||!navigator.onLine)return
      if(updateReloadPending)return safelyReloadForUpdate()
      const now=Date.now()
      if(!force&&now-lastFreshAt<60_000)return
      if(freshnessRun)return freshnessRun
      freshnessRun=(async()=>{
        // Replaying crew work must not depend on registering or updating a worker.
        if(user?.id)await synchronize(user.id).catch(()=>{})
        if(disposed||reloading||updateReloadPending||!navigator.onLine)return
        if(serviceWorker&&canUsePush&&supportsWebPush()&&Notification.permission==="granted"){
          try{
            await enablePushNotifications({requestPermission:false})
            await refreshPushBadge()
          }catch{}
        }
        if(disposed||reloading||updateReloadPending)return
        router.refresh()
        lastFreshAt=Date.now()
        // Do not block subsequent sync, reconnect or reload on serviceWorker.ready.
        void serviceWorker?.getRegistration()
          .then(registration=>registration?.update()).catch(()=>{})
      })().finally(()=>{freshnessRun=null})
      return freshnessRun
    }

    const setup=async()=>{
      if(!serviceWorker)return
      try{
        const registration=await serviceWorker.register("/sw.js",{updateViaCache:"none"})
        if(!registration||disposed)return
        const watchWaitingWorker=()=>{
          if(registration.waiting){
            waitingWorker=registration.waiting
            void safelyActivateUpdate()
          }
        }
        registration.addEventListener("updatefound",()=>{
          const installing=registration.installing
          if(!installing)return
          installing.addEventListener("statechange",()=>{
            if(installing.state==="installed"&&serviceWorker?.controller)watchWaitingWorker()
          })
        })
        watchWaitingWorker()
        await registration.update()
        watchWaitingWorker()

        const periodicSync=(registration as ServiceWorkerRegistration&{periodicSync?:PeriodicSyncManagerLike}).periodicSync
        if(periodicSync){
          try{
            const tags=await periodicSync.getTags()
            if(!tags.includes("uptilldawn-app-refresh")){
              await periodicSync.register("uptilldawn-app-refresh",{minInterval:60*60*1000})
            }
          }catch{}
        }

        if(!disposed&&canUsePush&&supportsWebPush()&&Notification.permission==="granted"){
          await enablePushNotifications({requestPermission:false})
          await refreshPushBadge()
        }
      }catch(error){
        console.error("[PWA] service worker registration failed",error)
      }
    }

    const onMessage=(event:MessageEvent)=>{
      if(event.data?.type==="UPT_PUSH_REFRESH"&&!reloading&&!updateReloadPending){
        router.refresh()
        void refreshPushBadge()
      }
    }
    const onFocus=()=>void keepFresh()
    const onOnline=()=>{void safelyActivateUpdate();void keepFresh({force:true})}
    const onVisibility=()=>{if(document.visibilityState==="visible")void keepFresh()}
    const onPageShow=(event:PageTransitionEvent)=>{
      if(event.persisted)void keepFresh({force:true})
    }
    const onControllerChange=()=>{
      const previousController=activeController
      activeController=serviceWorker?.controller
      // The first install claims this page without changing its application
      // version. Reload only for a replacement, so an open form is preserved.
      if(!previousController||!activeController||previousController===activeController)return
      updateReloadPending=true
      void safelyReloadForUpdate()
    }
    const onQueueChange=()=>{
      // Synchronize emits this event in its own finally block. Do not replay again from that callback.
      if(activationRuntimeBusy||reloadRuntimeBusy)return
      if(waitingWorker&&!activationRequested)void safelyActivateUpdate()
      if(updateReloadPending)void safelyReloadForUpdate()
    }

    serviceWorker?.addEventListener("message",onMessage)
    serviceWorker?.addEventListener("controllerchange",onControllerChange)
    window.addEventListener("focus",onFocus)
    window.addEventListener("online",onOnline)
    window.addEventListener("crew-queue-change",onQueueChange)
    document.addEventListener("visibilitychange",onVisibility)
    window.addEventListener("pageshow",onPageShow)
    void setup()
    const freshnessTimer=window.setInterval(()=>{
      if(document.visibilityState==="visible"&&navigator.onLine)void keepFresh()
    },15*60*1000)

    return()=>{
      disposed=true
      serviceWorker?.removeEventListener("message",onMessage)
      serviceWorker?.removeEventListener("controllerchange",onControllerChange)
      window.removeEventListener("focus",onFocus)
      window.removeEventListener("online",onOnline)
      window.removeEventListener("crew-queue-change",onQueueChange)
      document.removeEventListener("visibilitychange",onVisibility)
      window.removeEventListener("pageshow",onPageShow)
      window.clearInterval(freshnessTimer)
    }
  },[canUsePush,loading,router,user?.id])

  return null
}
