"use client"

import {useLayoutEffect,useRef,useState} from 'react'
import {resolvePrivateChatRequest,type LoadPrivateChat} from '@/lib/private-chat-request'

type Callbacks={start:()=>void;opened:(channel:string)=>void;failed:()=>void}

export function usePrivateChatOpening(scope:string){
 const active=useRef<AbortController|null>(null)
 const [pendingScope,setPendingScope]=useState<string|null>(null)
 // Reset the previous request and its busy indicator in the same commit
 // that changes the selected person or portal, including A → B → A.
 useLayoutEffect(()=>{
  setPendingScope(previous=>previous===scope?previous:null)
  return ()=>{active.current?.abort();active.current=null}
 },[scope])
 async function open(load:LoadPrivateChat,{start,opened,failed}:Callbacks){
  if(active.current)return
  const controller=new AbortController()
  active.current=controller
  setPendingScope(scope)
  try{
   start()
   const channel=await resolvePrivateChatRequest(load,controller.signal)
   if(active.current===controller)opened(channel)
  }catch{if(active.current===controller)failed()}
  finally{if(active.current===controller){active.current=null;setPendingScope(null)}}
 }
 function cancel(){
  active.current?.abort()
  active.current=null
  setPendingScope(null)
 }
 return {open,cancel,pending:pendingScope===scope}
}
