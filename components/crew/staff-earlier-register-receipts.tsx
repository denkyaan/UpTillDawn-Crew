'use client'

import {useCallback,useEffect,useRef,useState} from 'react'
import {earlierRegisterAttempts,scanEarlierRegisterReceipts,inspectEarlierRegisterReply,type EarlierRegisterScope,type RegisterCheckoutTransport,type RegisterStation} from '../../lib/venue/register-checkout-intent'
import {StaffBarReceiptDetails,StaffMerchReceiptDetails} from './staff-register-receipt-details'
import {voucherHandout,type VoucherLocale} from '../../lib/venue/voucher-handout'

const copy={
 nl:['Bonnetje van je vorige kassa','Controleer de vorige afrekening zonder die opnieuw uit te voeren.','Bonnetje controleren','Geboekt','Afgesloten zonder verkoop','Niet bevestigd. Reken deze bestelling niet opnieuw af.','Geboekte cash'],
 en:['Receipt from your previous register','Check the earlier checkout without running it again.','Check receipt','Recorded','Closed without a sale','Not confirmed. Do not check out this order again.','Recorded cash'],
 fr:['Reçu de votre caisse précédente','Vérifiez l’encaissement précédent sans le répéter.','Vérifier le reçu','Enregistré','Clôturé sans vente','Non confirmé. N’encaissez pas à nouveau cette commande.','Espèces enregistrées'],
 de:['Beleg deiner vorherigen Kasse','Prüfe den vorherigen Vorgang, ohne erneut abzurechnen.','Beleg prüfen','Gebucht','Ohne Verkauf abgeschlossen','Nicht bestätigt. Rechne diese Bestellung nicht erneut ab.','Gebuchtes Bargeld'],
} as const
const recovery={
 nl:['Eerdere bonnetjes konden niet volledig worden gelezen. Reken een onbevestigde bestelling niet opnieuw af.','Bonnetjes opnieuw laden'],
 fr:['Impossible de lire tous les anciens reçus. N’encaissez pas à nouveau une commande non confirmée.','Recharger les reçus'],
 en:['Earlier receipts could not all be read. Do not check out an unconfirmed order again.','Reload receipts'],
 de:['Nicht alle früheren Belege konnten geladen werden. Rechne eine unbestätigte Bestellung nicht erneut ab.','Belege erneut laden'],
} as const
const locales={nl:'nl-BE',fr:'fr-BE',en:'en-GB',de:'de-DE'} as const
type ReadReceipt=RegisterCheckoutTransport['receipt']
type Attempts=ReturnType<typeof earlierRegisterAttempts>

export function StaffEarlierRegisterReceipts({actorId,scope,locale,receipt,names}:{
 actorId:string;scope:EarlierRegisterScope;locale:VoucherLocale;receipt:ReadReceipt;names:Record<RegisterStation,string>
}){
 const [scan,setScan]=useState<{actorId:string;scope:EarlierRegisterScope;attempts:Attempts;incomplete:boolean}|null>(null)
 const read=useCallback(()=>{
  try{setScan({actorId,scope,...scanEarlierRegisterReceipts(actorId,scope,window.localStorage)})}
  catch{setScan({actorId,scope,attempts:[],incomplete:true})}
 },[actorId,scope])
 useEffect(()=>{
  let mounted=true
  queueMicrotask(()=>{if(mounted)read()})
  window.addEventListener('storage',read)
  window.addEventListener('focus',read)
  return ()=>{mounted=false;window.removeEventListener('storage',read);window.removeEventListener('focus',read)}
 },[read])
 const current=scan?.actorId===actorId&&scan.scope===scope?scan:null
 if(!current||(!current.incomplete&&current.attempts.length===0))return null
 const [title,help]=copy[locale]
 const [warning,retry]=recovery[locale]
 return <>
  {current.incomplete&&<div className="space-y-2 rounded-xl border p-4" data-no-translate>
   <p role="alert">{warning}</p>
   <button type="button" className="rounded border px-3 py-1" onClick={read}>{retry}</button>
  </div>}
  {current.attempts.length>0&&<details className="rounded-xl border p-4" data-staff-earlier-register data-no-translate>
   <summary className="cursor-pointer font-semibold">{title}</summary>
   <p className="my-2 text-sm text-muted-foreground">{help}</p>
   <ul className="space-y-2">{current.attempts.map(attempt=><li key={JSON.stringify(attempt)}>
    <EarlierReceipt {...{actorId,scope,locale,receipt,attempt}} name={names[attempt.reference.station]}/>
   </li>)}</ul>
  </details>}
 </>
}
function EarlierReceipt({actorId,scope,locale,receipt,attempt,name}:{
 actorId:string;scope:EarlierRegisterScope;locale:VoucherLocale;receipt:ReadReceipt;attempt:Attempts[number];name:string
}){
 const [,,label,recorded,closed,unverified,cash]=copy[locale]
 const [state,setState]=useState<ReturnType<typeof inspectEarlierRegisterReply>|'checking'|null>(null)
 const active=useRef<AbortController|null>(null)
 useEffect(()=>()=>{active.current?.abort();active.current=null},[])
 async function check(){
  if(active.current)return
  const controller=new AbortController()
  active.current=controller
  let timer:ReturnType<typeof setTimeout>|undefined
  setState('checking')
  const current=()=>active.current===controller
  try{
   // Another tab may already have cleared or replaced this pointer.
   const readCurrent=()=>earlierRegisterAttempts(actorId,scope,localStorage).find(({reference})=>
    Object.keys(attempt.reference).every(k=>reference[k as keyof typeof reference]===attempt.reference[k as keyof typeof reference]))
   const pinned=readCurrent()
   const reply=pinned?await Promise.race([receipt(pinned.reference,controller.signal),new Promise<null>(resolve=>{
    timer=setTimeout(()=>{resolve(null);controller.abort()},8000)
   })]):null
   // Storage changes before the event reaches this tab; bind the result to
   // the latest stored receipt rather than the snapshot sent with the read.
   if(current()){
    const latest=reply&&readCurrent()
    setState(reply&&latest?inspectEarlierRegisterReply(latest,reply):{status:'unverified'})
   }
  }catch{if(current())setState({status:'unverified'})}
  finally{clearTimeout(timer);controller.abort();if(current())active.current=null}
 }
 const euro=(n:number)=>new Intl.NumberFormat(locales[locale],{style:'currency',currency:'EUR'}).format(n/100)
 return <div className="space-y-2 rounded-md border p-3" aria-busy={state==='checking'}>
  <button type="button" className="rounded border px-3 py-1" disabled={state==='checking'} onClick={()=>void check()}>{label}: {name}</button>
  {state&&state!=='checking'&&<div role="status" data-staff-earlier-result={state.status}>
   {state.status==='confirmed'?<>
    <p>{recorded}: <output>{state.receiptId}</output></p>
    {state.tokenSummary&&<p>{cash}: {euro(state.tokenSummary.cashCents)} · {voucherHandout(locale,state.tokenSummary.vouchers,state.tokenSummary.vouchersPerStrip)}</p>}
    {state.barSummary&&<StaffBarReceiptDetails locale={locale} receipt={state.barSummary}/>}
    {state.merchSummary&&<StaffMerchReceiptDetails locale={locale} receipt={state.merchSummary}/>}
   </>:state.status==='closed-unbooked'?closed:unverified}
  </div>}
 </div>
}
