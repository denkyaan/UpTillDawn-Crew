'use client'

import {useActionState,useState} from 'react'
import type {EventLifecycleActionState} from '@/lib/actions/events'
import {eventArchiveCopy,eventArchiveError} from '@/lib/events/event-archive-copy'
import type {SupportedUiLocale} from '@/lib/locale-preferences'
import {withRequestDeadline} from '@/lib/request-deadline'

const initial:EventLifecycleActionState={error:null}
export function useEventLifecycleSubmit(
 locale:SupportedUiLocale, operation:'archive'|'restore',
 submit:(previous:EventLifecycleActionState,data:FormData)=>Promise<EventLifecycleActionState>,
){
 const unknown:EventLifecycleActionState={error:eventArchiveCopy(locale)('unconfirmed'),unconfirmed:true}
 const [reason,setReason]=useState('')
 const [state,action,pending]=useActionState(async(previous:EventLifecycleActionState,data:FormData)=>{
  if(previous.unconfirmed)return previous
  try{
   const result=await withRequestDeadline(11_000,()=>submit(previous,data))
   if(!result||result.unconfirmed)return unknown
   if(result.error===null)return {error:null}
   return typeof result.error==='string'?{error:eventArchiveError(locale,operation,result.error)}:unknown
  }catch{return unknown}
 },initial)
 return {state,action,pending,reason,setReason,locked:pending||state.unconfirmed===true}
}
