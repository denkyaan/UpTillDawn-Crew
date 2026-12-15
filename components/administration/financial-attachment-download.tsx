"use client"

import {useEffect,useRef,useState,type MouseEvent} from "react"
import {withRequestDeadline} from "@/lib/request-deadline"
import {financialAttachmentSignedLink} from "@/lib/administration/financial-attachment-download"
import type {SupportedUiLocale} from "@/lib/locale-preferences"

const failure={
 nl:"De bijlage kon niet worden gedownload. Probeer opnieuw.",
 fr:"Impossible de télécharger la pièce jointe. Réessayez.",
 en:"The attachment could not be downloaded. Try again.",
 de:"Der Anhang konnte nicht heruntergeladen werden. Versuche es erneut.",
}

export function FinancialAttachmentDownload({id,name,locale}:{id:string;name:string;locale:SupportedUiLocale}){
 const href="/api/administration/finance/attachments/"+encodeURIComponent(id)
 const inFlight=useRef<AbortController|null>(null)
 const [state,setState]=useState<"idle"|"pending"|"failed">("idle")
 useEffect(()=>()=>{inFlight.current?.abort()},[])
 async function download(event:MouseEvent<HTMLAnchorElement>){
  if(event.button!==0||event.metaKey||event.ctrlKey||event.altKey||event.shiftKey)return
  event.preventDefault()
  if(inFlight.current)return
  const stop=new AbortController()
  inFlight.current=stop
  setState("pending")
  try{
   const link=await withRequestDeadline(8500,async signal=>{
    const response=await fetch(href+"?download=prepare",{signal,redirect:"error",cache:"no-store"})
    if(!response.ok)throw Error("Attachment unavailable")
    const json:unknown=await response.json()
    const link=financialAttachmentSignedLink(json&&typeof json==="object"&&"href" in json?json.href:null)
    if(!link)throw Error("Attachment link unavailable")
    return link
   },stop.signal)
   if(stop.signal.aborted)return
   const target=document.createElement("a")
   target.href=link.href
   target.referrerPolicy="no-referrer"
   // Storage returns Content-Disposition for the existing download filename.
   target.click()
   setState("idle")
  }catch{if(!stop.signal.aborted)setState("failed")}
  finally{if(inFlight.current===stop)inFlight.current=null}
 }
 return <>
  <a href={href} onClick={download} aria-busy={state==="pending"} className="inline-flex min-h-11 items-center break-all font-medium text-violet-700 underline underline-offset-2 dark:text-violet-300">{name}</a>
  {state==="failed"&&<span role="alert" className="ml-2">{failure[locale]}</span>}
 </>
}
