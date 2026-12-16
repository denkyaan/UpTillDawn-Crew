'use client'

import {useActionState,useState} from 'react'
import type {EventLifecycleActionState} from '@/lib/actions/events'
import {withRequestDeadline} from '@/lib/request-deadline'

const initial:EventLifecycleActionState={error:null}
const unknown:EventLifecycleActionState={
 error:'De opslag kon niet worden bevestigd. Controleer het evenementenoverzicht voordat je opnieuw opslaat.',
 unconfirmed:true,
}

export function useEventLifecycleSubmit(
 submit:(previous:EventLifecycleActionState,data:FormData)=>Promise<EventLifecycleActionState>,
){
 const [reason,setReason]=useState('')
 const [state,action,pending]=useActionState(async(previous:EventLifecycleActionState,data:FormData)=>{
  if(previous.unconfirmed)return previous
  try{
   const result=await withRequestDeadline(11_000,()=>submit(previous,data))
   return result&&('error' in result)&&(result.error===null||typeof result.error==='string')?result:unknown
  }catch{return unknown}
 },initial)
 return {state,action,pending,reason,setReason,locked:pending||state.unconfirmed===true}
}
