"use client"

import {useEffect,useRef,useState} from "react"
import {withRequestDeadline} from "@/lib/request-deadline"
import {comparePromotionImages} from "@/lib/promotion-image-similarity.mjs"

type Locale="nl"|"fr"|"en"|"de"
const copy={
 nl:{button:"Beelden vergelijken",busy:"Vergelijking bezig…",result:"Visuele overeenkomst",warning:"Alleen een controlesignaal; geen bewijs van publicatie en nooit een automatische strike.",error:"Vergelijking niet mogelijk. Vernieuw de pagina als de tijdelijke links verlopen zijn."},
 fr:{button:"Comparer les images",busy:"Comparaison en cours…",result:"Similarité visuelle",warning:"Simple indice de contrôle, sans preuve de publication ni sanction automatique.",error:"Comparaison impossible. Actualisez la page si les liens ont expiré."},
 en:{button:"Compare images",busy:"Comparing…",result:"Visual similarity",warning:"Review signal only; not proof of publication and never an automatic strike.",error:"Comparison unavailable. Refresh if temporary links have expired."},
 de:{button:"Bilder vergleichen",busy:"Vergleich läuft…",result:"Visuelle Ähnlichkeit",warning:"Nur ein Prüfsignal; kein Veröffentlichungsnachweis und niemals eine automatische Verwarnung.",error:"Vergleich nicht möglich. Bei abgelaufenen Links die Seite neu laden."}
} as const

const partialCopy={
 nl:"Niet alle referentiebeelden waren beschikbaar.",
 fr:"Certaines images de référence étaient indisponibles.",
 en:"Some reference images were unavailable.",
 de:"Einige Referenzbilder waren nicht verfügbar.",
} as const

async function pixels(url:string,signal:AbortSignal){
 const response=await fetch(url,{credentials:"omit",cache:"no-store",signal})
 if(!response.ok)throw new Error("Image unavailable")
 const blob=await response.blob()
 if(blob.size>10*1024*1024||!blob.type.startsWith("image/"))throw new Error("Invalid image")
 if(signal.aborted)throw signal.reason
 const bitmap=await createImageBitmap(blob)
 try{
  if(signal.aborted)throw signal.reason
  // File size alone does not constrain decoded image memory. Reject oversized
  // dimensions before drawing to canvas on resource-constrained devices.
  if(bitmap.width<1||bitmap.height<1||bitmap.width>12000||bitmap.height>12000||bitmap.width*bitmap.height>32_000_000)
   throw new Error("Image dimensions exceed safe limits")
  const factor=Math.min(1,512/Math.max(bitmap.width,bitmap.height))
  const width=Math.max(1,Math.round(bitmap.width*factor))
  const height=Math.max(1,Math.round(bitmap.height*factor))
  const canvas=document.createElement("canvas")
  canvas.width=width;canvas.height=height
  try{
   const ctx=canvas.getContext("2d",{willReadFrequently:true})
   if(!ctx)throw new Error("Canvas unavailable")
   ctx.drawImage(bitmap,0,0,width,height)
   const data=ctx.getImageData(0,0,width,height).data
   return {width,height,data}
  }finally{
   // Release canvas backing memory even if drawing or pixel reading fails.
   canvas.width=0;canvas.height=0
  }
 }finally{bitmap.close()}
}
export function PromotionVisualReview({evidenceUrl,referenceUrls,locale}:{evidenceUrl:string;referenceUrls:string[];locale:Locale}){
 const [score,setScore]=useState<number|null>(null)
 const [partial,setPartial]=useState(false)
 const [busy,setBusy]=useState(false)
 const [error,setError]=useState(false)
 const t=copy[locale]
 const active=useRef<AbortController|null>(null)
 async function compare(){
  active.current?.abort()
  const controller=new AbortController()
  active.current=controller
  setBusy(true);setError(false);setScore(null);setPartial(false)
  const isCurrent=()=>active.current===controller
  try{
   const result=await withRequestDeadline(12_000,async batch=>{
    const read=(url:string)=>withRequestDeadline(3500,signal=>pixels(url,signal),batch)
    const evidence=await read(evidenceUrl)
    let highest=0,compared=0
    // A reference that stalls cannot hold up an available one. A stopped
    // comparison also cannot start more reads or show a result for old media.
    for(const url of referenceUrls.slice(0,10)){
     if(batch.aborted)throw batch.reason
     try{
      const reference=await read(url)
      highest=Math.max(highest,comparePromotionImages(reference,evidence))
      compared++
     }catch{if(batch.aborted)throw batch.reason}
    }
    if(compared===0)throw new Error("No reference images available")
    return {highest,partial:compared<Math.min(referenceUrls.length,10)}
   },controller.signal)
   if(isCurrent()){setScore(result.highest);setPartial(result.partial)}
  }catch{if(isCurrent())setError(true)}
  finally{if(isCurrent()){active.current=null;setBusy(false)}}
 }
 useEffect(()=>{
  let start=true
  queueMicrotask(()=>{if(start)void compare()})
  return ()=>{start=false;active.current?.abort();active.current=null}
  // Re-run only when the signed URLs change; the callback is intentionally
  // scoped to the current render so it uses the matching evidence/reference set.
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[evidenceUrl,referenceUrls])
 return <div className="mt-2 space-y-1">
  <button type="button" onClick={compare} disabled={busy} className="rounded border border-violet-500 px-2 py-1 text-xs disabled:opacity-50">{busy?t.busy:t.button}</button>
  {score!==null&&<p>{t.result}: {Math.round(score*100)}%</p>}
  {score!==null&&partial&&<p role="status" className="text-xs text-muted-foreground">{partialCopy[locale]}</p>}
  {error&&<p role="alert" className="text-red-500">{t.error}</p>}
  <p className="text-xs text-amber-600">{t.warning}</p>
 </div>
}
