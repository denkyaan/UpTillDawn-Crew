'use client'

import {useRef,useState,type FormEvent} from 'react'
import {usePriceListRecovery} from '@/components/sales/price-list-save-form'
import {archiveEventDocument} from '@/lib/actions/uptilldawn'
import {createClient} from '@/lib/supabase/crew-client'
import {readPriceListFiles,unavailablePriceListFiles,type PriceListFiles} from '@/lib/sales/price-list-files'

const copy={
 nl:['Prijslijsten konden niet volledig worden geladen.','Bestand tijdelijk niet beschikbaar.','Prijslijsten opnieuw laden'],
 en:['Price lists could not be loaded in full.','File temporarily unavailable.','Reload price lists'],
 fr:['Impossible de charger toutes les listes de prix.','Fichier temporairement indisponible.','Recharger les listes de prix'],
 de:['Preislisten konnten nicht vollständig geladen werden.','Datei vorübergehend nicht verfügbar.','Preislisten neu laden'],
} as const

const archiveUnknown={
 nl:'Verwijderen is niet bevestigd. Laad de prijslijsten opnieuw voordat je het nog eens probeert.',
 en:'Removal could not be confirmed. Reload the price lists before trying again.',
 fr:'La suppression n’est pas confirmée. Rechargez les listes de prix avant de réessayer.',
 de:'Das Entfernen wurde nicht bestätigt. Lade die Preislisten neu, bevor du es erneut versuchst.',
} as const

export function SalesPriceListFiles({event,workplace,initial,locale,openLabel,removeLabel}:{
 event:string;workplace:string;initial:PriceListFiles;locale:keyof typeof copy;openLabel:string;removeLabel:string
}){
 const recovery=usePriceListRecovery()
 const [reloaded,setReloaded]=useState<{base:PriceListFiles;result:PriceListFiles}|null>(null)
 const [busy,setBusy]=useState(false)
 const active=useRef(false)
 const archiveLock=useRef<'idle'|'pending'|'unknown'>('idle')
 const [archiveState,setArchiveState]=useState<'idle'|'pending'|'unknown'>('idle')
 const snapshot=reloaded?.base===initial?reloaded.result:initial
 const [listError,fileError,reload]=copy[locale]
 // The temporary link may also expire while this page stays open.
 const canReload=archiveState==='unknown'||!snapshot.complete||snapshot.files.length>0||Boolean(recovery&&recovery.latest>recovery.checked)
 async function refresh(){
  if(active.current||archiveLock.current==='pending')return
  active.current=true
  setBusy(true)
  const version=recovery?.beginCheck()
  let result:PriceListFiles
  try{result=await readPriceListFiles(createClient(),event,[workplace])}
  catch{result=unavailablePriceListFiles}
  finally{active.current=false;setBusy(false)}
  setReloaded({base:initial,result:!result.complete&&archiveLock.current==='unknown'?{...snapshot,complete:false}:result})
  if(result.complete){
   if(archiveLock.current==='unknown'){archiveLock.current='idle';setArchiveState('idle')}
   if(version!==undefined)recovery?.finishCheck(version)
  }
 }
 async function archive(event:FormEvent<HTMLFormElement>,id:string){
  event.preventDefault()
  if(active.current||archiveLock.current!=='idle')return
  const payload=new FormData(event.currentTarget)
  archiveLock.current='pending';setArchiveState('pending')
  try{
   await archiveEventDocument(payload)
   setReloaded({base:initial,result:{...snapshot,files:snapshot.files.filter(doc=>doc.id!==id)}})
   archiveLock.current='idle';setArchiveState('idle')
  }catch{archiveLock.current='unknown';setArchiveState('unknown')}
 }
 return <div className="space-y-2" data-price-list-files aria-busy={busy||archiveState==='pending'}>
  {!snapshot.complete&&<p role="status" className="text-sm text-amber-600">{listError}</p>}
  {archiveState==='unknown'&&<p role="alert" data-no-translate className="text-sm text-amber-600">{archiveUnknown[locale]}</p>}
  {snapshot.files.map(doc=><div key={doc.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-2 text-sm">
   <span className="min-w-0 break-all">{doc.name}</span>
   <div className="flex flex-wrap items-center gap-1">
    {doc.url?<a href={doc.url} target="_blank" rel="noreferrer" className="rounded border px-2 py-1 font-bold">{openLabel}</a>
     :<span className="text-amber-600">{fileError}</span>}
    <form action={archiveEventDocument} onSubmit={event=>void archive(event,doc.id)}><input type="hidden" name="document_id" value={doc.id}/><button disabled={busy||archiveState!=='idle'} className="rounded border px-2 py-1 font-bold disabled:opacity-50">{removeLabel}</button></form>
   </div>
  </div>)}
  {canReload&&<button type="button" className="text-sm underline" disabled={busy||archiveState==='pending'} onClick={refresh}>{reload}</button>}
 </div>
}
