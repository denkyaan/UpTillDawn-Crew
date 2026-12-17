"use client"

import {useLayoutEffect,useRef,useState} from 'react'
import {resolvePrivateChatRequest,type LoadPrivateChat} from '@/lib/private-chat-request'

type Callbacks={start:()=>void;opened:(channel:string)=>void;failed:()=>void}

export function usePrivateChatOpening(scope:string){
 const active=useRef<AbortController|null>(null)
 const [attempt,setAttempt]=useState({scope,pending:false})
 // Clear the previous selection's UI state as soon as the scope changes.
 if(attempt.scope!==scope)setAttempt({scope,pending:false})
 useLayoutEffect(()=>()=>{active.current?.abort();active.current=null},[scope])
 async function open(load:LoadPrivateChat,{start,opened,failed}:Callbacks){
  if(active.current)return
  const controller=new AbortController()
  active.current=controller
  setAttempt({scope,pending:true})
  try{
   start()
   const channel=await resolvePrivateChatRequest(load,controller.signal)
   if(active.current===controller)opened(channel)
  }catch{if(active.current===controller)failed()}
  finally{if(active.current===controller){active.current=null;setAttempt({scope,pending:false})}}
 }
 function cancel(){
  active.current?.abort()
  active.current=null
  setAttempt({scope,pending:false})
 }
 return {open,cancel,pending:attempt.scope===scope&&attempt.pending}
}
