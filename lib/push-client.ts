"use client"

import { activeUiLocale } from "@/lib/locale-preferences"
import {isInstalledPwa} from "./pwa-install-prompt.ts"
export {isInstalledPwa}
import {pushRuntime,pushStep,pushTimeout} from "./push-request-deadline"
import {confirmedPushUnreadCount,validPushSubscriptionId} from "./push-security.ts"

export type PushState="unsupported"|"needs_install"|"default"|"denied"|"granted"|"error"

type PushConfig={publicKey:string;unreadCount:number|null}
const pushRegistration=(signal:AbortSignal)=>pushStep(signal,()=>navigator.serviceWorker.ready)
const pushPreferenceCache="uptilldawn-push-preference-v1"
const pushPausedPath="/__local_push_paused"
let pausedInMemory=false
let enrollmentRevision=0
async function pushPaused(){
  return pausedInMemory||(typeof caches!=="undefined"&&Boolean(await caches.match(pushPausedPath,{cacheName:pushPreferenceCache})))
}
async function setPushPaused(value:boolean){
  if(typeof caches==="undefined")throw Error("Push device preference unavailable")
  const cache=await caches.open(pushPreferenceCache)
  if(value)await cache.put(pushPausedPath,new Response("1"))
  else await cache.delete(pushPausedPath)
  pausedInMemory=false
}


function base64UrlToUint8Array(value:string){
  const padding="=".repeat((4-(value.length%4))%4)
  const base64=(value+padding).replace(/-/g,"+").replace(/_/g,"/")
  const raw=window.atob(base64)
  const output=new Uint8Array(raw.length)
  for(let i=0;i<raw.length;i++)output[i]=raw.charCodeAt(i)
  return output
}

function isIosDevice(){
  if(typeof navigator==="undefined")return false
  return /iphone|ipad|ipod/i.test(navigator.userAgent)
}

function hasPushInstallationBase(){
  return typeof window!=="undefined"&&typeof navigator!=="undefined"&&"serviceWorker" in navigator
}
function needsPushInstallation(){
  // iOS can expose service workers in the browser while reserving push and
  // notification objects for the app launched from its Home Screen icon.
  return hasPushInstallationBase()&&isIosDevice()&&!isInstalledPwa()
}
export function supportsWebPush(){
  return hasPushInstallationBase()&&"PushManager" in window&&"Notification" in window
}

async function fetchPushConfig(signal:AbortSignal):Promise<PushConfig>{
  const response=await fetch("/api/push/config",{credentials:"include",cache:"no-store",signal})
  if(!response.ok)throw new Error("Push-configuratie kon niet worden geladen.")
  return response.json() as Promise<PushConfig>
}

function unpackPushKey(publicKey:unknown){
  if(typeof publicKey!=="string"||!/^[-_A-Za-z0-9]{87}=?$/.test(publicKey))throw Error("Invalid push configuration")
  const bytes=base64UrlToUint8Array(publicKey)
  // Validate the Web Push API's wire format before touching an existing subscription.
  if(bytes[0]!==4)throw Error("Invalid push configuration")
  return bytes
}

function sameApplicationServerKey(subscription:PushSubscription,expected:Uint8Array){
  const current=subscription.options.applicationServerKey
  if(!current)return false
  const actual=new Uint8Array(current)
  if(actual.length!==expected.length)return false
  return actual.every((value,index)=>value===expected[index])
}

async function saveSubscription(subscription:PushSubscription,signal:AbortSignal){
  const json=subscription.toJSON()
  const p256dh=json.keys?.p256dh
  const auth=json.keys?.auth
  if(!json.endpoint||!p256dh||!auth)throw new Error("Ongeldige push-subscriptie.")
  const response=await fetch("/api/push/subscription",{
    method:"POST",
    signal,
    credentials:"include",
    headers:{"content-type":"application/json"},
    body:JSON.stringify({endpoint:json.endpoint,keys:{p256dh,auth},locale:activeUiLocale()}),
  })
  const receipt=response.ok?await response.json().catch(()=>null):null
  if(receipt?.ok!==true||!validPushSubscriptionId(receipt.id))throw new Error("Push-subscriptie kon niet worden opgeslagen.")
}

async function removeServerSubscription(endpoint:string,signal:AbortSignal){
  try{
    const response=await fetch("/api/push/subscription",{
      method:"DELETE",
      signal,
      credentials:"include",
      headers:{"content-type":"application/json"},
      body:JSON.stringify({endpoint}),
    })
    return response.ok
  }catch{
    return false
  }
}

async function detach(manager:PushManager,subscription:PushSubscription,signal:AbortSignal){
  // Start device removal even if the server deletion cannot answer. A false
  // browser receipt can mean it is already removed, but only a fresh read can
  // distinguish that from an active subscription or a replacement in another tab.
  const [unsubscribed]=await Promise.all([
    pushStep(signal,()=>subscription.unsubscribe()),
    pushStep(signal,()=>removeServerSubscription(subscription.endpoint,signal)),
  ])
  if(unsubscribed!==true&&await pushStep(signal,()=>manager.getSubscription())){
    throw Error("Push device detach could not be confirmed")
  }
}

export async function syncAppBadgeCount(unreadCount:number|null){
  const count=confirmedPushUnreadCount(unreadCount)
  if(count===null)return
  const badgeNavigator=navigator as Navigator&{
    setAppBadge?:(count?:number)=>Promise<void>
    clearAppBadge?:()=>Promise<void>
  }
  try{
    if(count===0&&badgeNavigator.clearAppBadge)await badgeNavigator.clearAppBadge()
    else await badgeNavigator.setAppBadge?.(count)
  }catch{}
}

export async function getPushState():Promise<PushState>{
  if(needsPushInstallation())return "needs_install"
  if(!supportsWebPush())return "unsupported"
  if(Notification.permission==="denied")return "denied"
  if(Notification.permission==="default")return "default"
  try{
    return await pushRuntime<PushState>(async signal=>{
      if(await pushStep(signal,pushPaused))return "default"
      const registration=await pushRegistration(signal)
      return await pushStep(signal,()=>registration.pushManager.getSubscription())?"granted":"default"
    })
  }catch{return "error"}
}

export async function enablePushNotifications({requestPermission=true}:{requestPermission?:boolean}={}):Promise<PushState>{
  if(needsPushInstallation())return "needs_install"
  if(!supportsWebPush())return "unsupported"

  const revision=enrollmentRevision
  try{
    let permission=Notification.permission
    if(permission==="default"&&requestPermission){
      // Start while the browser still grants click activation. A missing native
      // receipt must not keep the button busy or start enrollment later.
      const nativeDecision=Notification.requestPermission()
      permission=await pushRuntime(()=>nativeDecision,45_000)
    }
    if(permission==="denied")return "denied"
    if(permission!=="granted")return "default"
    const inactiveState=():PushState=>Notification.permission==="denied"?"denied":"default"
    const permissionChanged=()=>Notification.permission!=="granted"
    if(revision!==enrollmentRevision||permissionChanged())return inactiveState()

    return await pushRuntime<PushState>(async signal=>{
      const wasPaused=await pushStep(signal,pushPaused)
      const interrupted=async()=>{
        const paused=!requestPermission&&await pushPaused()
        return paused||revision!==enrollmentRevision||permissionChanged()
      }
      if(wasPaused&&!requestPermission)return "default"
      const [registration,config]=await Promise.all([
        pushRegistration(signal),
        pushStep(signal,()=>fetchPushConfig(signal)),
      ])
      if(await pushStep(signal,interrupted))return inactiveState()
      const key=unpackPushKey(config?.publicKey)
      let subscription=await pushStep(signal,()=>registration.pushManager.getSubscription())
      if(await pushStep(signal,interrupted))return inactiveState()
      if(subscription&&!sameApplicationServerKey(subscription,key)){
        await detach(registration.pushManager,subscription,signal)
        subscription=null
      }
      if(await pushStep(signal,interrupted))return inactiveState()
      if(!subscription){
        subscription=await pushStep(signal,async()=>{
          const created=await registration.pushManager.subscribe({
            userVisibleOnly:true,applicationServerKey:key,
          })
          if(await interrupted()){
            await created.unsubscribe()
            return null
          }
          return created
        })
      }
      if(!subscription||await pushStep(signal,interrupted))return inactiveState()
      const current=subscription
      await pushStep(signal,()=>saveSubscription(current,signal))
      if(await pushStep(signal,interrupted))return inactiveState()
      if(wasPaused&&requestPermission)await pushStep(signal,()=>setPushPaused(false))
      if(await pushStep(signal,interrupted))return inactiveState()
      await pushStep(signal,()=>syncAppBadgeCount(config.unreadCount))
      return "granted"
    })
  }catch{
    console.error("[Push] enable failed")
    return "error"
  }
}

// Only the settings button persists a device opt-out. Logout just detaches.
export async function pausePushNotifications():Promise<PushState>{
  if(!supportsWebPush())return "unsupported"
  enrollmentRevision++
  pausedInMemory=true
  let stored=false
  try{
    await pushRuntime(signal=>pushStep(signal,()=>setPushPaused(true)))
    stored=true
  }catch{}
  const state=await disablePushNotifications()
  return stored?state:"error"
}

export async function clearLocalPushSubscription():Promise<void>{
  await disablePushNotifications()
}

export async function disablePushNotifications(timeout=pushTimeout):Promise<PushState>{
  if(!supportsWebPush())return "unsupported"
  // Sign-out and device detach invalidate work already awaiting browser consent or enrollment.
  enrollmentRevision++
  try{
    return await pushRuntime<PushState>(async signal=>{
      const registration=await pushRegistration(signal)
      const subscription=await pushStep(signal,()=>registration.pushManager.getSubscription())
      if(subscription)await detach(registration.pushManager,subscription,signal)
      await pushStep(signal,()=>syncAppBadgeCount(0))
      return Notification.permission==="denied"?"denied":"default"
    },timeout)
  }catch{
    console.error("[Push] disable failed")
    return "error"
  }
}

export async function refreshPushBadge(){
  if(!supportsWebPush()||Notification.permission!=="granted")return
  const revision=enrollmentRevision
  try{
    await pushRuntime(async signal=>{
      if(await pushStep(signal,pushPaused))return
      const config=await pushStep(signal,()=>fetchPushConfig(signal))
      if(revision!==enrollmentRevision||await pushStep(signal,pushPaused))return
      await pushStep(signal,async()=>{
        if(revision===enrollmentRevision&&Notification.permission==="granted")await syncAppBadgeCount(config.unreadCount)
      })
    })
  }catch{}
}
