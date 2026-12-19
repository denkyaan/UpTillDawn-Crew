'use client'

import {useRef,useState} from 'react'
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

export function SalesPriceListFiles({event,workplace,initial,locale,openLabel,removeLabel}:{
 event:string;workplace:string;initial:PriceListFiles;locale:keyof typeof copy;openLabel:string;removeLabel:string
}){
 const recovery=usePriceListRecovery()
 const [reloaded,setReloaded]=useState<{base:PriceListFiles;result:PriceListFiles}|null>(null)
 const [busy,setBusy]=useState(false)
 const active=useRef(false)
 const snapshot=reloaded?.base===initial?reloaded.result:initial
 const [listError,fileError,reload]=copy[locale]
 // The temporary link may also expire while this page stays open.
 const canReload=!snapshot.complete||snapshot.files.length>0||Boolean(recovery&&recovery.latest>recovery.checked)
 async function refresh(){
  if(active.current)return
  active.current=true
  setBusy(true)
  const version=recovery?.beginCheck()
  let result:PriceListFiles
  try{result=await readPriceListFiles(createClient(),event,[workplace])}
  catch{result=unavailablePriceListFiles}
  finally{active.current=false;setBusy(false)}
  setReloaded({base:initial,result})
  if(result.complete&&version!==undefined)recovery?.finishCheck(version)
 }
 return <div className="space-y-2" data-price-list-files aria-busy={busy}>
  {!snapshot.complete&&<p role="status" className="text-sm text-amber-600">{listError}</p>}
  {snapshot.files.map(doc=><div key={doc.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-2 text-sm">
   <span className="min-w-0 break-all">{doc.name}</span>
   <div className="flex flex-wrap items-center gap-1">
    {doc.url?<a href={doc.url} target="_blank" rel="noreferrer" className="rounded border px-2 py-1 font-bold">{openLabel}</a>
     :<span className="text-amber-600">{fileError}</span>}
    <form action={archiveEventDocument}><input type="hidden" name="document_id" value={doc.id}/><button className="rounded border px-2 py-1 font-bold">{removeLabel}</button></form>
   </div>
  </div>)}
  {canReload&&<button type="button" className="text-sm underline" disabled={busy} onClick={refresh}>{reload}</button>}
 </div>
}
