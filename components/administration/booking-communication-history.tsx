'use client'

import Link from 'next/link'
import {useEffect,useState} from 'react'
import {createClient} from '@/lib/supabase/crew-client'
import {withRequestDeadline} from '@/lib/request-deadline'
import {bookingCommunicationMaxPage,bookingCommunicationPageLink,bookingCommunicationPageSize,readBookingCommunicationPage} from '@/lib/administration/booking-communication-pages'
import type {SupportedUiLocale} from '@/lib/locale-preferences'

const copy={
 nl:['Communicatiegeschiedenis kon niet worden geladen.','Geschiedenis opnieuw laden','Oudere berichten','Nieuwere berichten','Geschiedenis laden…','Nog geen communicatie geregistreerd.','Communicatiegeschiedenis'],
 fr:['Impossible de charger l’historique des communications.','Recharger l’historique','Messages plus anciens','Messages plus récents','Chargement de l’historique…','Aucune communication enregistrée.','Historique des communications'],
 en:['Communication history could not be loaded.','Reload history','Older messages','Newer messages','Loading history…','No communication recorded yet.','Communication history'],
 de:['Der Kommunikationsverlauf konnte nicht geladen werden.','Verlauf neu laden','Ältere Nachrichten','Neuere Nachrichten','Verlauf wird geladen…','Noch keine Kommunikation erfasst.','Kommunikationsverlauf'],
} as const
const locales={nl:'nl-BE',fr:'fr-BE',en:'en-GB',de:'de-DE'} as const
export function BookingCommunicationHistory({id,locale,page,root,legacy,kinds}:{
 id:string;locale:SupportedUiLocale;page:number;root:string;legacy:string[];kinds:Record<string,string>
}){
 const [rows,setRows]=useState<ReturnType<typeof readBookingCommunicationPage>>(null)
 const [unavailable,setUnavailable]=useState(false)
 const [attempt,setAttempt]=useState(0)
 const [warn,retry,older,newer,loading,empty,title]=copy[locale]
 const offset=(page-1)*bookingCommunicationPageSize
 const links=(p:number)=>bookingCommunicationPageLink(root,p)
 useEffect(()=>{
  const controller=new AbortController()
  const db=createClient()
  void withRequestDeadline(7500,signal=>db.from('admin_artist_booking_communications')
   .select('id,booking_id,kind,details,actor_id,created_at').eq('booking_id',id)
   .order('created_at',{ascending:false}).order('id',{ascending:false})
   .range(offset,offset+bookingCommunicationPageSize).retry(false).abortSignal(signal),controller.signal)
   .then(({data,error})=>{
    if(controller.signal.aborted)return
    const confirmed=error?null:readBookingCommunicationPage(data,id)
    if(!confirmed){setUnavailable(true);return}
    setRows(confirmed)
   },()=>{if(!controller.signal.aborted)setUnavailable(true)})
  return ()=>controller.abort()
 },[attempt,id,offset])
 const formatter=new Intl.DateTimeFormat(locales[locale],{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Brussels'})
 const current=rows?.slice(0,bookingCommunicationPageSize)??[]
 const onFirst=page===1
 const showEntries=Boolean(current.length||onFirst&&legacy.length)
 return <section id="booking-communication" className="space-y-2" data-booking-communication-history data-no-translate aria-label={title}>
  {unavailable?<div role="alert" className="text-sm">
   <p>{warn}</p>
   <button type="button" className="mt-1 text-violet-400 underline" onClick={()=>{setRows(null);setUnavailable(false);setAttempt(version=>version+1)}}>{retry}</button>
  </div>:rows===null?<p role="status" className="text-sm">{loading}</p>:!showEntries&&<p className="text-sm text-muted-foreground">{empty}</p>}
  {showEntries&&<ol className="max-h-64 space-y-2 overflow-auto rounded-lg border p-3 text-xs">
   {current.map(entry=><li key={entry.id} className="whitespace-pre-wrap break-words border-b pb-2">
    {Number.isFinite(Date.parse(entry.created_at))?<time dateTime={entry.created_at}>{formatter.format(new Date(entry.created_at))}</time>:'—'} · {kinds[entry.kind]??'—'} · {entry.actor_id}: <span>{entry.details}</span>
   </li>)}
   {onFirst&&legacy.slice().reverse().map((entry,index)=><li key={index} className="whitespace-pre-wrap break-words border-b pb-2 last:border-0">{entry}</li>)}
  </ol>}
  {(!onFirst||rows&&rows.length>bookingCommunicationPageSize)&&<nav aria-label={title} className="flex flex-wrap gap-2 text-sm text-violet-400">
   {!onFirst&&<Link prefetch={false} href={links(page-1)} className="rounded border px-3 py-2">{newer}</Link>}
   {rows&&rows.length>bookingCommunicationPageSize&&page<bookingCommunicationMaxPage&&<Link prefetch={false} href={links(page+1)} className="rounded border px-3 py-2">{older}</Link>}
  </nav>}
 </section>
}
