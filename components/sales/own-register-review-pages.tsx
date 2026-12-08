'use client'

import {useRef,useState} from 'react'
import {createClient} from '@/lib/supabase/crew-client'
import {correctionReasons,parseOwnRegisterReviewPage,type Correction} from '@/lib/sales/own-register-admin-report'

const copy={
 nl:['Oudere kassameldingen','Vorige pagina','Oudere meldingen niet bevestigd. Probeer dezelfde pagina opnieuw.','Geen oudere meldingen.','Oudere meldingen laden…'],
 en:['Older register cases','Previous page','Older cases could not be confirmed. Try the same page again.','No older cases.','Loading older cases…'],
 fr:['Signalements de caisse antérieurs','Page précédente','Signalements antérieurs non confirmés. Réessayez la même page.','Aucun signalement antérieur.','Chargement des signalements antérieurs…'],
 de:['Ältere Kassenmeldungen','Vorherige Seite','Ältere Meldungen nicht bestätigt. Lade dieselbe Seite erneut.','Keine älteren Meldungen.','Ältere Meldungen werden geladen…'],
} as const

type Labels={stations:Record<Correction['station'],string>;reasons:readonly string[];recorded:string;reference:string;view:string}
export function OwnRegisterCaseList({cases,locale,eventId,salesBase,labels}:{cases:Correction[];locale:keyof typeof copy;eventId:string;salesBase:string;labels:Labels}){
 const when=new Intl.DateTimeFormat(locale,{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Brussels'})
 return <ul className="space-y-2" data-own-correction-cases>
  {cases.map(entry=><li key={entry.caseId} className="space-y-1 rounded border p-2" data-own-correction-case>
   <p className="font-bold">{labels.stations[entry.station]} · {labels.reasons[correctionReasons.indexOf(entry.reason)]}</p>
   <p>{labels.recorded}: <time dateTime={entry.requestedAt}>{when.format(Date.parse(entry.requestedAt))}</time></p>
   <p>{labels.reference}: <code className="break-all">{entry.receiptId}</code></p>
   <a className="underline" href={salesBase+'?'+new URLSearchParams({event:eventId,workplace:entry.workplaceId,registerReport:'1',receipt:entry.receiptId})+'#own-register-receipt'}>{labels.view}</a>
  </li>)}
 </ul>
}

export function OwnRegisterReviewPages({locale,eventId,workplaceId,salesBase,latest,labels}:{
 locale:keyof typeof copy;eventId:string;workplaceId:string|null;salesBase:string;latest:Correction[];labels:Labels;
}){
 const t=copy[locale]
 const [page,setPage]=useState<{rows:Correction[];hasOlder:boolean}|null>(null)
 const [anchors,setAnchors]=useState<Correction[]>([])
 const [error,setError]=useState<'older'|'previous'|null>(null)
 const [pending,setPending]=useState(false)
 const busy=useRef(false)
 async function load(direction:'older'|'previous'){
  if(busy.current)return
  if(direction==='previous'&&anchors.length===1){setPage(null);setAnchors([]);setError(null);return}
  const anchor=(direction==='older'?(page?.rows??latest).at(-1):anchors.at(-2))
  if(!anchor)return
  busy.current=true;setPending(true);setError(null)
  const controller=new AbortController()
  let timer:ReturnType<typeof setTimeout>|undefined
  try{
   const task=createClient().rpc('upt_own_register_admin_review_page',{
    p_event:eventId,p_after_case:anchor.caseId,...(workplaceId?{p_workplace:workplaceId}:{}),
   }).abortSignal(controller.signal)
   const result=await Promise.race([task,new Promise<null>(resolve=>{timer=setTimeout(()=>{resolve(null);controller.abort()},8000)})])
   const checked=result&&!result.error?parseOwnRegisterReviewPage(result.data,eventId,workplaceId,anchor):null
   if(!checked||checked.rows.some(row=>latest.some(recent=>recent.caseId===row.caseId||recent.receiptId===row.receiptId))){
    setError(direction);return
   }
   setPage(checked);setAnchors(direction==='older'?[...anchors,anchor]:anchors.slice(0,-1))
  }catch{setError(direction)}
  finally{clearTimeout(timer);busy.current=false;setPending(false)}
 }
 return <div className="space-y-2" aria-busy={pending} data-own-correction-older>
  {page&&(page.rows.length?
   <OwnRegisterCaseList cases={page.rows} locale={locale} eventId={eventId} salesBase={salesBase} labels={labels}/>:<p>{t[3]}</p>)}
  <div className="flex flex-wrap gap-3">
   {page&&<button type="button" className="rounded border p-2" disabled={pending||error==='older'} onClick={()=>void load('previous')}>{t[1]}</button>}
   {(!page||page.hasOlder)&&<button type="button" className="rounded border p-2" disabled={pending||error==='previous'} onClick={()=>void load('older')}>{t[0]}</button>}
  </div>
  {pending&&<p role="status">{t[4]}</p>}
  {error&&<p role="status" data-own-correction-older-error>{t[2]}</p>}
 </div>
}
