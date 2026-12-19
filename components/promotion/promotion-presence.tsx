"use client"

import {useEffect} from "react"
import {browserPromotionPresenceEnvironment,watchPromotionPresence} from "@/lib/promotion-presence"
import {createClient} from "@/lib/supabase/crew-client"

// Mounted only in the signed Promotion layout, never once per directory group.
export function PromotionPresence({userId}:{userId:string}){
 useEffect(()=>{
  if(!userId)return
  const db=createClient()
  return watchPromotionPresence(browserPromotionPresenceEnvironment(),async signal=>{
   await db.rpc("upt_promotion_presence_ping").retry(false).abortSignal(signal)
  })
 },[userId])
 return null
}
