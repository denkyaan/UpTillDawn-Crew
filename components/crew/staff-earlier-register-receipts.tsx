'use client'

import {useEffect,useRef,useState} from 'react'
import {earlierRegisterAttempts,inspectEarlierRegisterReply,type CheckoutScope,type RegisterCheckoutTransport,type RegisterStation} from '../../lib/venue/register-checkout-intent'
import {voucherHandout,type VoucherLocale} from '../../lib/venue/voucher-handout'

const copy={
 nl:['Bonnetje van je vorige kassa','Controleer de vorige afrekening zonder die opnieuw uit te voeren.','Bonnetje controleren','Geboekt','Afgesloten zonder verkoop','Niet bevestigd. Reken deze bestelling niet opnieuw af.','Bonnen','Geboekte cash'],
 en:['Receipt from your previous register','Check the earlier checkout without running it again.','Check receipt','Recorded','Closed without a sale','Not confirmed. Do not check out this order again.','Vouchers','Recorded cash'],
 fr:['Reçu de votre caisse précédente','Vérifiez l’encaissement précédent sans le répéter.','Vérifier le reçu','Enregistré','Clôturé sans vente','Non confirmé. N’encaissez pas à nouveau cette commande.','Bons','Espèces enregistrées'],
 de:['Beleg deiner vorherigen Kasse','Prüfe den vorherigen Vorgang, ohne erneut abzurechnen.','Beleg prüfen','Gebucht','Ohne Verkauf abgeschlossen','Nicht bestätigt. Rechne diese Bestellung nicht erneut ab.','Bons','Gebuchtes Bargeld'],
} as const
const locales={nl:'nl-BE',fr:'fr-BE',en:'en-GB',de:'de-DE'} as const
type ReadReceipt=RegisterCheckoutTransport['receipt']
type Attempts=ReturnType<typeof earlierRegisterAttempts>

export function StaffEarlierRegisterReceipts({actorId,scope,locale,receipt,names}:{
 actorId:string;scope:CheckoutScope;locale:VoucherLocale;receipt:ReadReceipt;names:Record<RegisterStation,string>
}){
 const [attempts,setAttempts]=useState<Attempts>([])
 useEffect(()=>{
  let mounted=true
  function read(){
   if(!mounted)return
   try{setAttempts(earlierRegisterAttempts(actorId,scope,localStorage))}
   catch{setAttempts([])}
  }
  queueMicrotask(read)
  window.addEventListener('storage',read)
  return ()=>{mounted=false;window.removeEventListener('storage',read)}
 },[actorId,scope])
 const [title,help]=copy[locale]
 if(attempts.length===0)return null
 return <details className="rounded-xl border p-4" data-staff-earlier-register data-no-translate>
  <summary className="cursor-pointer font-semibold">{title}</summary>
  <p className="my-2 text-sm text-muted-foreground">{help}</p>
  <ul className="space-y-2">{attempts.map(attempt=><li key={attempt.reference.requestId+':'+attempt.reference.workplaceId}>
   <EarlierReceipt {...{actorId,scope,locale,receipt,attempt}} name={names[attempt.reference.station]}/>
  </li>)}</ul>
 </details>
}
function EarlierReceipt({actorId,scope,locale,receipt,attempt,name}:{
 actorId:string;scope:CheckoutScope;locale:VoucherLocale;receipt:ReadReceipt;attempt:Attempts[number];name:string
}){
 const [,,label,recorded,closed,unverified,vouchers,cash]=copy[locale]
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
   const pinned=earlierRegisterAttempts(actorId,scope,localStorage).find(({reference})=>
    Object.keys(attempt.reference).every(k=>reference[k as keyof typeof reference]===attempt.reference[k as keyof typeof reference]))
   const reply=pinned?await Promise.race([receipt(pinned.reference,controller.signal),new Promise<null>(resolve=>{
    timer=setTimeout(()=>{resolve(null);controller.abort()},8000)
   })]):null
   if(current())setState(reply&&pinned?inspectEarlierRegisterReply(pinned,reply):{status:'unverified'})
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
    {state.barSummary&&<p>{vouchers}: {new Intl.NumberFormat(locales[locale]).format(state.barSummary.receivedHalfUnits/2)}</p>}
    {state.merchSummary&&<p>{cash}: {euro(state.merchSummary.cashCents)}</p>}
    {(state.barSummary||state.merchSummary)&&<ul>{(state.barSummary?.lines??state.merchSummary?.lines)?.map(line=><li key={line.tileId}>{line.quantity}× {line.label}</li>)}</ul>}
   </>:state.status==='closed-unbooked'?closed:unverified}
  </div>}
 </div>
}
