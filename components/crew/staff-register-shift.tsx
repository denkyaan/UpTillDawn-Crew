'use client'

import {useEffect,useRef,useState} from 'react'
import {withRequestDeadline} from '../../lib/request-deadline'
import {StaffBarCheckout} from './staff-bar-checkout'
import {StaffMerchCheckout} from './staff-merch-checkout'
import {StaffTokenCheckout} from './staff-token-checkout'
import {formatRegisterEuroCents,readStaffRegisterShift,type StaffRegisterShift} from '../../lib/venue/staff-register-shift'
import type {CheckoutScope,RegisterCheckoutTransport} from '../../lib/venue/register-checkout-intent'

const copy={
 nl:['Totaal huidige kassashift','Wordt gecontroleerd…','Shifttotaal niet beschikbaar.','Shifttotaal opnieuw laden','Geboekte cash','Vóór afronding','Uitgegeven bonnen','Aangenomen bonnen','Op basis van kassabonnen, niet van een fysieke telling.'],
 fr:['Total de la caisse pour le service en cours','Vérification…','Total du service indisponible.','Recharger le total du service','Espèces enregistrées','Avant arrondi','Bons émis','Bons encaissés','Selon les reçus de caisse, sans comptage physique.'],
 en:['Current register shift total','Checking…','Shift total unavailable.','Reload shift total','Recorded cash','Before rounding','Vouchers issued','Vouchers accepted','Based on register receipts, not on a physical count.'],
 de:['Summe der aktuellen Kassenschicht','Wird geprüft…','Schichtsumme nicht verfügbar.','Schichtsumme neu laden','Gebuchtes Bargeld','Vor Rundung','Ausgegebene Bons','Angenommene Bons','Aus Kassenbelegen, ohne physische Zählung.'],
} as const
const refreshIntervalMs=30_000
const minimumRefreshGapMs=1_500
const locales={nl:'nl-BE',fr:'fr-BE',en:'en-GB',de:'de-DE'} as const
type ReadShift=(scope:CheckoutScope,signal:AbortSignal)=>Promise<unknown>

type StationProps={actorId:string;scope:CheckoutScope;locale:keyof typeof copy;
 loadCatalogue:ReadShift;transport:RegisterCheckoutTransport}
export function StaffRegisterStation({actorId,scope,locale,loadCatalogue,transport}:StationProps){
 const common={actorId,locale,loadCatalogue,transport}
 if(scope.station==='bar')return <StaffBarCheckout {...common} scope={{...scope,station:scope.station}}/>
 if(scope.station==='tokens')return <StaffTokenCheckout {...common} scope={{...scope,station:scope.station}}/>
 return <StaffMerchCheckout {...common} scope={{...scope,station:scope.station}}/>
}
export function StaffRegisterShiftPanel({actorId,scope,locale,loadCatalogue,load,transport}:StationProps&{load:ReadShift}){
 const [{report,loading},setReport]=useState<{report:StaffRegisterShift|null;loading:boolean}>({report:null,loading:true})
 const active=useRef<AbortController|null>(null)
 const mounted=useRef(false)
 const lastStarted=useRef(-Infinity)
 const [title,checking,unavailable,recheck,cash,before,issued,accepted,note]=copy[locale]
 const euro=(n:number)=>formatRegisterEuroCents(n,locales[locale])
 const vouchers=(n:number)=>new Intl.NumberFormat(locales[locale]).format(n/2)
 async function refresh(){
  if(!mounted.current)return
  active.current?.abort()
  const controller=new AbortController()
  active.current=controller
  lastStarted.current=Date.now()
  // Keep the last confirmed figures visible while a recheck is pending.
  // An unsuccessful read still clears them rather than implying confirmation.
  setReport(previous=>({...previous,loading:true}))
  try{
   const raw=await withRequestDeadline(8000,signal=>load(scope,signal),controller.signal)
   if(!controller.signal.aborted)setReport({report:readStaffRegisterShift(scope,raw),loading:false})
  }catch{if(!controller.signal.aborted)setReport({report:null,loading:false})}
  finally{if(active.current===controller)active.current=null}
 }
 useEffect(()=>{
  mounted.current=true
  let live=true
  queueMicrotask(()=>{if(live)void refresh()})
  function refreshVisible(){
   if(live&&document.visibilityState==='visible'&&navigator.onLine!==false&&!active.current&&
      Date.now()-lastStarted.current>=minimumRefreshGapMs)void refresh()
  }
  window.addEventListener('focus',refreshVisible)
  window.addEventListener('online',refreshVisible)
  document.addEventListener('visibilitychange',refreshVisible)
  const interval=setInterval(refreshVisible,refreshIntervalMs)
  return ()=>{
   live=false;mounted.current=false;active.current?.abort()
   window.removeEventListener('focus',refreshVisible)
   window.removeEventListener('online',refreshVisible)
   document.removeEventListener('visibilitychange',refreshVisible)
   clearInterval(interval)
  }
 // Parent keys this panel on the verified station and work-session ID.
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[])
 const operation:RegisterCheckoutTransport={
  ...transport,
  async checkout(...args){
   // Refresh independently; never replay a checkout on a failed or lost response.
   try{return await transport.checkout(...args)}finally{void refresh()}
  },
  async receipt(...args){
   const value=await transport.receipt(...args)
   if(value&&typeof value==='object'&&'status' in value&&value.status==='found')void refresh()
   return value
  },
 }
 return <>
  <section className="space-y-2 rounded-xl border p-3" aria-label={title} aria-busy={loading} data-no-translate
   data-staff-shift-total={loading?'loading':report?'verified':'unavailable'}>
   <h3 className="font-bold">{title}</h3>
   {loading?<p role="status">{checking}</p>:!report?<p role="status">{unavailable}</p>:null}
   {report&&<>
    <dl className="grid grid-cols-2 gap-2">
     {scope.station!=='bar'&&<div><dt>{cash}</dt><dd data-staff-shift-cash>{euro(report.totals.bookedCashCents)}</dd></div>}
     {scope.station==='merch'&&<div><dt>{before}</dt><dd data-staff-shift-before>{euro(report.totals.originalCashSalesCents)}</dd></div>}
     {scope.station==='tokens'&&<div><dt>{issued}</dt><dd data-staff-shift-vouchers>{vouchers(report.totals.issuedHalfUnits)}</dd></div>}
     {scope.station==='bar'&&<div><dt>{accepted}</dt><dd data-staff-shift-vouchers>{vouchers(report.totals.redeemedHalfUnits)}</dd></div>}
    </dl>
    <p className="text-sm text-muted-foreground">{note}</p>
   </>}
   {/* Keep the retry focused during a read; aria-disabled still permits focus. */}
   <button className="rounded border px-3 py-1 aria-disabled:opacity-50" type="button" aria-disabled={loading}
    onClick={()=>{if(!loading&&!active.current)void refresh()}}>{recheck}</button>
  </section>
  <StaffRegisterStation actorId={actorId} scope={scope} locale={locale} loadCatalogue={loadCatalogue} transport={operation}/>
 </>
}
