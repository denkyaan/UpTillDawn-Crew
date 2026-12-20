import {withRequestDeadline} from "./request-deadline.ts"
import {postgresJsonTimestamp} from "./postgres-json-timestamp.ts"

export const PROMOTION_PRESENCE_INTERVAL_MS=60_000

type PresenceEnvironment={
 document:Pick<Document,"visibilityState"|"addEventListener"|"removeEventListener">
 window:Pick<Window,"setInterval"|"clearInterval"|"addEventListener"|"removeEventListener">
 online:()=>boolean
 now:()=>number
}

// Shared by the portal writer and the directory reader. Ticks stay bounded
// across visibility changes, and requests cannot pile up on a slow network.
export function watchPromotionPresence(
 env:PresenceEnvironment,
 request:(signal:AbortSignal)=>Promise<void>,
 onClock?:(now:number)=>void,
){
 let active=true
 let pending:AbortController|null=null
 let lastStart=Number.NEGATIVE_INFINITY
 const tick=(reconnected=false)=>{
  if(!active||env.document.visibilityState!=="visible")return
  const now=env.now()
  onClock?.(now)
  if(!env.online()||pending||(!reconnected&&now-lastStart<PROMOTION_PRESENCE_INTERVAL_MS))return
  lastStart=now
  const controller=new AbortController()
  pending=controller
  void withRequestDeadline(7_500,request,controller.signal).catch(()=>{/* the next tick retries; callers keep the last valid snapshot */}).finally(()=>{
   if(pending===controller)pending=null
  })
 }
 const refresh=()=>tick()
 const reconnect=()=>tick(true)
 const timer=env.window.setInterval(refresh,PROMOTION_PRESENCE_INTERVAL_MS)
 env.document.addEventListener("visibilitychange",refresh)
 env.window.addEventListener("online",reconnect)
 refresh()
 return()=>{
  active=false
  pending?.abort()
  env.window.clearInterval(timer)
  env.document.removeEventListener("visibilitychange",refresh)
  env.window.removeEventListener("online",reconnect)
 }
}

export function browserPromotionPresenceEnvironment():PresenceEnvironment{
 return {document,window,online:()=>navigator.onLine,now:Date.now}
}

export function promotionPresenceMinutes(lastSeen:string|undefined,clock:number):number|null{
 if(!lastSeen||!clock)return null
 const time=postgresJsonTimestamp(lastSeen)
 return time?Math.max(0,Math.floor((clock-time.instant)/60_000)):null
}

/** A corrupt directory response must not erase the last confirmed presence. */
export function promotionPresenceSnapshot(data:unknown):Record<string,string>|null{
 if(!Array.isArray(data))return null
 const rows:Record<string,string>={}
 for(const value of data){
  if(!value||typeof value!=="object"||Array.isArray(value))return null
  const {user_id,last_seen_at}=value as {user_id?:unknown;last_seen_at?:unknown}
  if(typeof user_id!=="string"||!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(user_id)||
   typeof last_seen_at!=="string"||!postgresJsonTimestamp(last_seen_at))return null
  const id=user_id.toLowerCase()
  if(Object.hasOwn(rows,id))return null
  rows[id]=last_seen_at
 }
 return rows
}
