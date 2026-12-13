'use client'

import {useEffect,useRef,useState} from 'react'
import {signedWorkMedia} from '@/lib/crew/signed-work-media'
import type {SupportedUiLocale} from '@/lib/locale-preferences'
import {createClient} from '@/lib/supabase/crew-client'

const words={
 nl:{unavailable:'Bijlage niet beschikbaar.',retry:'Bijlage opnieuw laden',loading:'Bijlage laden…',photo:'Foto bij instructie',video:'Video bij instructie',open:'Document openen'},
 en:{unavailable:'Attachment unavailable.',retry:'Reload attachment',loading:'Loading attachment…',photo:'Instruction photo',video:'Instruction video',open:'Open document'},
 fr:{unavailable:'Pièce jointe indisponible.',retry:'Recharger la pièce jointe',loading:'Chargement de la pièce jointe…',photo:'Photo de l’instruction',video:'Vidéo de l’instruction',open:'Ouvrir le document'},
 de:{unavailable:'Anhang nicht verfügbar.',retry:'Anhang neu laden',loading:'Anhang wird geladen…',photo:'Foto zur Anweisung',video:'Video zur Anweisung',open:'Dokument öffnen'},
} satisfies Record<SupportedUiLocale,Record<string,string>>

type MediaLink={url:string;expiresAt:number}
const documentTypes:Record<string,string>={
 'application/pdf':'PDF','application/vnd.openxmlformats-officedocument.wordprocessingml.document':'DOCX',
 'application/vnd.openxmlformats-officedocument.presentationml.presentation':'PPTX',
 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':'XLSX','text/csv':'CSV','text/plain':'TXT',
}

export function BriefingAttachmentCard({path,mime,locale,initial}:{path:string;mime:string;locale:SupportedUiLocale;initial:MediaLink|null}){
 const copy=words[locale]
 const [link,setLink]=useState(initial)
 const [loading,setLoading]=useState(false)
 const pending=useRef(false)
 useEffect(()=>{
  if(!link)return
  const timer=setTimeout(()=>setLink(current=>current===link?null:current),Math.max(0,link.expiresAt-Date.now()))
  return ()=>clearTimeout(timer)
 },[link])
 async function reload(){
  if(!path||pending.current)return
  pending.current=true
  setLoading(true)
  try{
   const startedAt=Date.now()
   const urls=await signedWorkMedia([path],async(_paths,seconds)=>{
    const {data,error}=await createClient().storage.from('work-media').createSignedUrl(path,seconds)
    return {data:data?[{path,signedUrl:data.signedUrl}]:null,error}
   },5000)
   const url=urls.get(path)
   if(url)setLink({url,expiresAt:startedAt+295000})
  }finally{
   pending.current=false
   setLoading(false)
  }
 }
 if(!link)return <div data-no-translate className="space-y-2 rounded-xl border p-3 text-sm">
  <p role="status">{loading?copy.loading:copy.unavailable}</p>
  {path&&<button type="button" disabled={loading} onClick={reload} className="rounded-lg border px-3 py-2">{copy.retry}</button>}
 </div>
 const fail=()=>setLink(current=>current===link?null:current)
 if(mime.startsWith('video/'))return <video data-no-translate src={link.url} aria-label={copy.video} onError={fail} controls playsInline className="h-48 w-full rounded-xl border bg-black object-contain"/>
 if(mime.startsWith('image/'))return <a data-no-translate href={link.url} target="_blank" rel="noreferrer" className="overflow-hidden rounded-xl border bg-black/10">
  {/* eslint-disable-next-line @next/next/no-img-element */}
  <img src={link.url} alt={copy.photo} onError={fail} className="h-36 w-full object-cover"/>
 </a>
 const type=documentTypes[mime]
 return <a data-no-translate href={link.url} target="_blank" rel="noreferrer" className="flex min-h-28 flex-col justify-between rounded-xl border bg-card p-4 hover:bg-muted">
  {type&&<span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">{type}</span>}
  <span className="font-bold">{copy.open}</span>
 </a>
}
