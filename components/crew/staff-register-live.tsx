'use client'

import {useEffect,useRef,useState} from 'react'
import {StaffWorkplaceRegister} from './staff-workplace-register'
import {StaffEarlierRegisterReceipts} from './staff-earlier-register-receipts'
import {readCurrentOperatorRegister} from '../../lib/venue/current-operator-register'
import {GOD_ENVIRONMENTS} from '../../lib/god-mode-environments'
import type {CheckoutScope,RegisterCheckoutTransport} from '../../lib/venue/register-checkout-intent'
import type {VoucherLocale} from '../../lib/venue/voucher-handout'

const names={
 nl:{tokens:'Tokens',bar:'Drank',merch:'Merch'},
 en:{tokens:'Tokens',bar:'Drinks',merch:'Merch'},
 fr:{tokens:'Jetons',bar:'Boissons',merch:'Merch'},
 de:{tokens:'Wertmarken',bar:'Getränke',merch:'Merch'},
} as const
const rehearsalNotice={
 nl:'Proefkassa op Main. Gebruik alleen testbestellingen. Ontvang geen echt geld.',
 en:'Main test register. Use test orders only. Do not collect real money.',
 fr:'Caisse de test sur Main. Utilisez uniquement des commandes fictives. N’encaissez pas d’argent réel.',
 de:'Testkasse auf Main. Verwende nur Testbestellungen. Nimm kein echtes Geld an.',
} as const
const discoveryCopy={
 nl:['De proefkassa kon niet worden gecontroleerd. Je bestelling blijft ongewijzigd.','Proefkassa opnieuw controleren'],
 en:['The test register could not be verified. Your order has not changed.','Check test register again'],
 fr:['La caisse de test n’a pas pu être vérifiée. Votre commande reste inchangée.','Revérifier la caisse de test'],
 de:['Die Testkasse konnte nicht geprüft werden. Deine Bestellung bleibt unverändert.','Testkasse erneut prüfen'],
} as const
const prefix='/api/crew/register/'
const supportsRegister=()=>typeof window!=='undefined'&&
 window.location.origin===GOD_ENVIRONMENTS.main.origin

async function request(path:string,signal:AbortSignal,body?:unknown){
 if(!supportsRegister())throw new Error('Staff register unavailable')
 const response=await fetch(prefix+path,{signal,credentials:'same-origin',cache:'no-store',redirect:'error',
  ...(body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})})
 if(path==='active-register'&&[401,403,404].includes(response.status))return null
 if(!response.ok||response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')
  throw new Error('Staff register unavailable')
 return response.json()
}
const discover=(signal:AbortSignal)=>request('active-register',signal)
const shiftSummary=(scope:CheckoutScope,signal:AbortSignal)=>request('shift-summary?'+new URLSearchParams(scope),signal)
const catalogue=(scope:CheckoutScope,signal:AbortSignal)=>request('catalogue?'+new URLSearchParams(scope),signal)
const transport:RegisterCheckoutTransport={
 checkout:(intent,signal)=>request('checkout',signal,intent),
 receipt:(ref,signal)=>request('receipt?'+new URLSearchParams(ref),signal),
 closeUnbooked:(ref,tenderClear,signal)=>request('close-unbooked',signal,{ref,tenderClear}),
}
type Card=Pick<CheckoutScope,'eventId'|'workplaceId'>
type Props={actorId:string;cards:Card[];locale:VoucherLocale}

function matchCard(cards:Card[],data:unknown){
 for(const card of cards){
  const found=readCurrentOperatorRegister(card,data)
  if(found.status==='ready')return found.scope
 }
 return null
}
const scopeKey=({eventId,workplaceId,workSessionId,station}:CheckoutScope)=>
 [eventId,workplaceId,workSessionId,station].join(':')

/** No tab is shown until the ordinary signed API verifies an active register
 * belonging to a card this employee can currently see. No fixture fallbacks. */
export default function StaffRegisterLive(props:Props){
 const key=props.cards.map(card=>card.eventId+':'+card.workplaceId).sort().join(',')
 return <Entry key={props.actorId+':'+key} {...props}/>
}
function Entry({actorId,cards,locale}:Props){
 const host=useRef<HTMLDivElement>(null)
 const [scope,setScope]=useState<CheckoutScope|null>(null)
 const [opened,setOpened]=useState(false)
 const [discoveryUnavailable,setDiscoveryUnavailable]=useState(false)
 const retryDiscovery=useRef<(()=>void)|null>(null)
 const [unavailable,retryLabel]=discoveryCopy[locale]
 useEffect(()=>{
  if(!supportsRegister())return
  const marker=host.current
  const shell=marker?.closest('[data-app-shell-ready="true"]')
  const container=marker?.closest('[data-workplace-context-ready]')
  if(!shell||!container)return
  let active:AbortController|null=null
  let mounted=true
  function confirm(fromRetry=false){
   if(!mounted)return
   if(container?.getAttribute('data-workplace-context-ready')!=='true'){
    active?.abort();active=null
    setScope(null);setOpened(false);setDiscoveryUnavailable(false)
    return
   }
   if(active)return
   const controller=new AbortController()
   active=controller
   if(fromRetry)setDiscoveryUnavailable(false)
   const current=()=>mounted&&active===controller
   const timer=setTimeout(()=>controller.abort(),8000)
   void discover(controller.signal).then(result=>{
    if(!current()||controller.signal.aborted)return
    if(cards.length>0&&cards.every(card=>readCurrentOperatorRegister(card,result).status==='unavailable'))
     throw new Error('Unconfirmed register')
    setDiscoveryUnavailable(false);setScope(matchCard(cards,result))
   }).catch(()=>{
    if(!current())return
    setScope(null);setOpened(false);setDiscoveryUnavailable(true)
   }).finally(()=>{
    clearTimeout(timer)
    if(current())active=null
   })
  }
  retryDiscovery.current=()=>confirm(true)
  const observer=new MutationObserver(()=>confirm())
  observer.observe(container,{attributes:true,attributeFilter:['data-workplace-context-ready']})
  queueMicrotask(()=>{if(host.current===marker)confirm()})
  return ()=>{mounted=false;observer.disconnect();active?.abort();retryDiscovery.current=null}
 // The entry is remounted only when the signed actor/card list changes.
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[])
 const verifyOpening=async(signal:AbortSignal)=>{
  if(!scope)return null
  const raw=await discover(signal)
  const current=readCurrentOperatorRegister(scope,raw)
  if(current.status==='unavailable')throw new Error('Unconfirmed register')
  if(current.status!=='ready')return raw
  // A transfer between showing the tab and opening it must not enter the
  // previously advertised station or silently enter the replacement.
  return scopeKey(current.scope)===scopeKey(scope)?current.scope:null
 }
 const recheckHost=()=>{
  // The inner register has not opened. Retire the stale advertised scope;
  // even a new verified shift requires selecting its own tab explicitly.
  setOpened(false);setScope(null);retryDiscovery.current?.()
 }
 return <div ref={host} hidden={!scope&&!discoveryUnavailable}>
  {discoveryUnavailable&&<div data-staff-app-register-discovery-error className="space-y-2 rounded-xl border p-4">
   <p role="status">{unavailable}</p>
   <button type="button" className="rounded-md border px-3 py-2" onClick={()=>retryDiscovery.current?.()}>{retryLabel}</button>
  </div>}
  {scope&&<StaffEarlierRegisterReceipts key={scopeKey(scope)} {...{actorId,scope,locale}} receipt={transport.receipt} names={names[locale]}/>}
  {scope&&<section aria-label={names[locale][scope.station]} data-staff-app-register={scope.station}
  className="space-y-3 rounded-xl border p-4">
  <p data-staff-rehearsal-notice className="text-sm font-semibold">{rehearsalNotice[locale]}</p>
  <button type="button" aria-expanded={opened} onClick={()=>setOpened(value=>!value)}
   className="rounded-md border px-3 py-2 font-semibold">{names[locale][scope.station]}</button>
  {opened&&<StaffWorkplaceRegister actorId={actorId} eventId={scope.eventId} workplaceId={scope.workplaceId}
   locale={locale} discover={verifyOpening} recheckHost={recheckHost} loadCatalogue={catalogue} loadShift={shiftSummary} transport={transport}/>}
 </section>}</div>
}
