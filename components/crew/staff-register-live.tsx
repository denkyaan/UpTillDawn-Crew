'use client'

import {useCallback,useEffect,useId,useMemo,useRef,useState} from 'react'
import {StaffRegisterTenderGuard} from './staff-register-tender-guard'
import {StaffWorkplaceRegister} from './staff-workplace-register'
import {StaffEarlierRegisterTender} from './staff-earlier-register-tender'
import {StaffEarlierRegisterReceipts} from './staff-earlier-register-receipts'
import {readCurrentOperatorRegister} from '../../lib/venue/current-operator-register'
import {GOD_ENVIRONMENTS} from '../../lib/god-mode-environments'
import {withRequestDeadline} from '../../lib/request-deadline'
import {scanEarlierUnsubmittedTenders,type CheckoutScope,type RegisterCheckoutTransport} from '../../lib/venue/register-checkout-intent'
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
const tenderPending={
 nl:'Rond de afrekening af of geef het ontvangen geld of de bonnetjes eerst terug. De kassastap blijft open.',
 en:'Finish checkout or return the cash or vouchers first. The checkout stays open.',
 fr:'Terminez l’encaissement ou rendez d’abord les espèces ou les bons. La caisse reste ouverte.',
 de:'Schließe den Verkauf ab oder gib zuerst das Bargeld oder die Bons zurück. Die Kasse bleibt geöffnet.',
} as const
const discoveryCopy={
 nl:['De proefkassa kon niet worden gecontroleerd. Je bestelling blijft ongewijzigd.','Proefkassa opnieuw controleren'],
 en:['The test register could not be verified. Your order has not changed.','Check test register again'],
 fr:['La caisse de test n’a pas pu être vérifiée. Votre commande reste inchangée.','Revérifier la caisse de test'],
 de:['Die Testkasse konnte nicht geprüft werden. Deine Bestellung bleibt unverändert.','Testkasse erneut prüfen'],
} as const
const ordinaryDiscoveryCopy={
 nl:['De kassa kon niet worden gecontroleerd. Je bestelling blijft ongewijzigd.','Kassa opnieuw controleren'],
 en:['The register could not be verified. Your order has not changed.','Check register again'],
 fr:['La caisse n’a pas pu être vérifiée. Votre commande reste inchangée.','Revérifier la caisse'],
 de:['Die Kasse konnte nicht geprüft werden. Deine Bestellung bleibt unverändert.','Kasse erneut prüfen'],
} as const
const priorTenderUnavailable={
 nl:'De vorige ontvangststap kon niet worden gecontroleerd. Neem nog niets aan.',
 en:'The previous tender step could not be checked. Do not accept payment yet.',
 fr:'Impossible de vérifier l’encaissement précédent. N’acceptez aucun paiement pour le moment.',
 de:'Die vorige Entgegennahme konnte nicht geprüft werden. Nimm noch keine Zahlung an.',
} as const
const prefix='/api/crew/register/'
const registerNotAuthorized=Symbol('register-not-authorized')
const foregroundRefreshMs=30_000
const coalesceRefreshMs=1500
type RegisterEnvironment=keyof typeof GOD_ENVIRONMENTS
function registerClient(environment:RegisterEnvironment){
 const supportsRegister=()=>typeof window!=='undefined'&&window.location.origin===GOD_ENVIRONMENTS[environment].origin
 async function request(path:string,signal:AbortSignal,body?:unknown){
  if(!supportsRegister())throw new Error('Staff register unavailable')
  const response=await fetch(prefix+path,{signal,credentials:'same-origin',cache:'no-store',redirect:'error',
   ...(body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})})
  if(path==='active-register'&&[401,403,404].includes(response.status))return registerNotAuthorized
  if(!response.ok||response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')
   throw new Error('Staff register unavailable')
  return response.json()
 }
 const transport:RegisterCheckoutTransport={
  closePreviousUnbooked:true,
  checkout:(intent,signal)=>request('checkout',signal,intent),
  receipt:(ref,signal)=>request('receipt?'+new URLSearchParams(ref),signal),
  closeUnbooked:(ref,tenderClear,signal)=>request('close-unbooked',signal,{ref,tenderClear}),
 }
 return {supportsRegister,transport,discover:(signal:AbortSignal)=>request('active-register',signal),
  shiftSummary:(scope:CheckoutScope,signal:AbortSignal)=>request('shift-summary?'+new URLSearchParams(scope),signal),
  catalogue:(scope:CheckoutScope,signal:AbortSignal)=>request('catalogue?'+new URLSearchParams(scope),signal),
 }
}
type Card=Pick<CheckoutScope,'eventId'|'workplaceId'>
type Props={actorId:string;cards:Card[];locale:VoucherLocale;ordinary?:boolean;environment?:RegisterEnvironment}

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
 return <Entry key={(props.environment??'main')+':'+props.actorId+':'+key} {...props}/>
}
function Entry({actorId,cards,locale,ordinary=false,environment='main'}:Props){
 const {supportsRegister,transport,discover,shiftSummary,catalogue}=useMemo(()=>registerClient(environment),[environment])
 const host=useRef<HTMLDivElement>(null)
 const [scope,setScope]=useState<CheckoutScope|null>(null)
 const [endedReceipts,setEndedReceipts]=useState(false)
 const receiptScope=useMemo(()=>({active:scope,eventIds:scope?[scope.eventId]:cards.map(card=>card.eventId)}),[scope,cards])
 const [prior,setPrior]=useState<({scope:typeof receiptScope}&ReturnType<typeof scanEarlierUnsubmittedTenders>)|null>(null)
 const refreshPrior=useCallback(()=>{
  try{
   const scan=scanEarlierUnsubmittedTenders(actorId,receiptScope,window.localStorage)
   setPrior({scope:receiptScope,...scan})
   return !scan.incomplete&&scan.items.length===0
  }catch{setPrior({scope:receiptScope,items:[],incomplete:true});return false}
 },[actorId,receiptScope])
 useEffect(()=>{
  if(!scope&&!endedReceipts)return
  let live=true
  queueMicrotask(()=>{if(live)refreshPrior()})
  window.addEventListener('storage',refreshPrior)
  window.addEventListener('focus',refreshPrior)
  return ()=>{live=false;window.removeEventListener('storage',refreshPrior);window.removeEventListener('focus',refreshPrior)}
 },[scope,endedReceipts,refreshPrior])
 const priorCheck=prior?.scope===receiptScope?prior:null
 const blockNewTender=Boolean(priorCheck&&(priorCheck.incomplete||priorCheck.items.length>0))
 const [opened,updateOpened]=useState(false)
 const tenderHelp=useId()
 const priorTenderHelp=useId()
 const incompleteTenderHelp=useId()
 const [tenderGuard,setTenderGuard]=useState(false)
 useEffect(()=>{
  if(!tenderGuard)return
  const confirmLeave=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue=true}
  // The SPA can change page without firing beforeunload. Keep the current
  // cash/voucher step open for normal in-app navigation, not urgent help.
  const shell=host.current?.closest('[data-app-shell-ready="true"]')
  const holdNavigation=(event:MouseEvent)=>{
   if(event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey||
    !(event.target instanceof Element)||!shell?.contains(event.target))return
   if(!event.target.closest('nav button[data-role-category="home"]')){
    const link=event.target.closest<HTMLAnchorElement>('a[href]')
    if(!link||link.hasAttribute('download')||link.target&&link.target!=='_self')return
    const to=new URL(link.href,window.location.href),from=window.location
    if(to.origin!==from.origin||to.pathname===from.pathname&&to.search===from.search||
     /^\/(?:incidents|help|portals\/administration\/incidents)(?:\/|$)/.test(to.pathname))return
   }
   event.preventDefault()
   event.stopPropagation()
   host.current?.querySelector<HTMLElement>('[data-staff-tender-pending]')?.focus()
  }
  window.addEventListener('beforeunload',confirmLeave)
  window.addEventListener('click',holdNavigation,true)
  return ()=>{
   window.removeEventListener('beforeunload',confirmLeave)
   window.removeEventListener('click',holdNavigation,true)
  }
 },[tenderGuard])
 const openedRef=useRef(false)
 const setOpened=(next:boolean)=>{openedRef.current=next;updateOpened(next)}
 const [discoveryUnavailable,setDiscoveryUnavailable]=useState(false)
 const [retrying,setRetrying]=useState(false)
 const retryDiscovery=useRef<(()=>void)|null>(null)
 const [unavailable,retryLabel]=(ordinary?ordinaryDiscoveryCopy:discoveryCopy)[locale]
 useEffect(()=>{
  if(!supportsRegister())return
  const marker=host.current
  const shell=marker?.closest('[data-app-shell-ready="true"]')
  const container=marker?.closest('[data-workplace-context-ready]')
  if(!shell||!container)return
  let active:AbortController|null=null
  let mounted=true
  let manualRead=false
  let lastStartedAt=-Infinity
  function confirm(fromRetry=false,automatic=false){
   if(!mounted)return
   if(container?.getAttribute('data-workplace-context-ready')!=='true'){
    active?.abort();active=null;manualRead=false
    setScope(null);setOpened(false);setDiscoveryUnavailable(false);setEndedReceipts(false);setRetrying(false)
    return
   }
   if(openedRef.current||manualRead)return // Preserve an open basket or an active manual read.
   if(automatic&&(document.visibilityState!=='visible'||navigator.onLine===false||
      Date.now()-lastStartedAt<coalesceRefreshMs))return
   if(active){
    if(!fromRetry)return
    active.abort()
   }
   const controller=new AbortController()
   active=controller
   lastStartedAt=Date.now()
   if(fromRetry){manualRead=true;setRetrying(true)}
   const current=()=>mounted&&active===controller
   void withRequestDeadline(8000,discover,controller.signal).then(result=>{
    if(!current()||controller.signal.aborted||openedRef.current)return
    if(result===registerNotAuthorized){
     setEndedReceipts(false);setDiscoveryUnavailable(false);setScope(null)
     return
    }
    if(cards.length>0&&cards.every(card=>readCurrentOperatorRegister(card,result).status==='unavailable'))
     throw new Error('Unconfirmed register')
    // Even on a transfer this remains a closed tab, never an opened checkout.
    setEndedReceipts(result===null);setDiscoveryUnavailable(false);setScope(previous=>{
     const next=matchCard(cards,result)
     return previous&&next&&scopeKey(previous)===scopeKey(next)?previous:next
    })
   }).catch(()=>{
    if(!current()||openedRef.current)return
    setScope(null);setOpened(false);setDiscoveryUnavailable(true);setEndedReceipts(false)
   }).finally(()=>{
    if(current()){
     active=null
     if(manualRead){manualRead=false;setRetrying(false)}
    }
   })
  }
  retryDiscovery.current=()=>confirm(true)
  const observer=new MutationObserver(()=>confirm())
  observer.observe(container,{attributes:true,attributeFilter:['data-workplace-context-ready']})
  const foreground=()=>confirm(false,true)
  window.addEventListener('focus',foreground)
  window.addEventListener('online',foreground)
  document.addEventListener('visibilitychange',foreground)
  // Only the opted-in, signed, visible rehearsal Workplaces page checks; no
  // realtime grants or speculative mutations are needed for a new shift.
  const interval=setInterval(foreground,foregroundRefreshMs)
  queueMicrotask(()=>{if(host.current===marker)confirm()})
  return ()=>{
   mounted=false;observer.disconnect();active?.abort();retryDiscovery.current=null
   clearInterval(interval)
   window.removeEventListener('focus',foreground)
   window.removeEventListener('online',foreground)
   document.removeEventListener('visibilitychange',foreground)
  }

 // The entry is remounted only when the signed actor/card list changes.
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[])
 const verifyOpening=async(signal:AbortSignal)=>{
  if(!scope)return null
  const raw=await discover(signal)
  if(raw===registerNotAuthorized)return null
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
  setOpened(false);setScope(null);setEndedReceipts(false);retryDiscovery.current?.()
 }
 return <div ref={host} hidden={!scope&&!endedReceipts&&!discoveryUnavailable}>
  {discoveryUnavailable&&<div data-staff-app-register-discovery-error aria-busy={retrying} className="space-y-2 rounded-xl border p-4">
   <p role="status">{unavailable}</p>
   <button type="button" className="rounded-md border px-3 py-2 aria-disabled:opacity-50" aria-disabled={retrying} onClick={()=>retryDiscovery.current?.()}>{retryLabel}</button>
  </div>}
  {(scope||endedReceipts)&&priorCheck?.incomplete&&<div data-staff-prior-tender-incomplete data-no-translate>
   <p id={incompleteTenderHelp} role="status">{priorTenderUnavailable[locale]}</p>
   <button type="button" onClick={refreshPrior}>{retryLabel}</button>
  </div>}
  {(scope||endedReceipts)&&priorCheck?.items&&<StaffEarlierRegisterTender {...{actorId,locale}} scope={receiptScope}
   names={names[locale]} headingId={priorTenderHelp} items={priorCheck.items} refresh={refreshPrior}/>}
  {(scope||endedReceipts)&&<StaffEarlierRegisterReceipts key={scope?scopeKey(scope):'ended'} {...{actorId,locale}} scope={receiptScope} receipt={transport.receipt} names={names[locale]}/>}
  {scope&&<section aria-label={names[locale][scope.station]} data-staff-app-register={scope.station}
  className="space-y-3 rounded-xl border p-4">
  {!ordinary&&<p data-staff-rehearsal-notice className="text-sm font-semibold">{rehearsalNotice[locale]}</p>}
  <button type="button" aria-expanded={opened} aria-disabled={tenderGuard||!opened&&blockNewTender||undefined}
   aria-describedby={tenderGuard?tenderHelp:!opened&&blockNewTender?(priorCheck?.incomplete?incompleteTenderHelp:priorTenderHelp):undefined} onClick={()=>{if(!tenderGuard&&(openedRef.current||refreshPrior()))setOpened(!openedRef.current)}}
   className="rounded-md border px-3 py-2 font-semibold aria-disabled:cursor-not-allowed">{names[locale][scope.station]}</button>
  {tenderGuard&&<p id={tenderHelp} role="status" tabIndex={-1} data-staff-tender-pending>{tenderPending[locale]}</p>}
  {opened&&<StaffRegisterTenderGuard.Provider value={setTenderGuard}>
   <StaffWorkplaceRegister actorId={actorId} eventId={scope.eventId} workplaceId={scope.workplaceId}
    locale={locale} discover={verifyOpening} recheckHost={recheckHost} loadCatalogue={catalogue} loadShift={shiftSummary} transport={transport}/>
  </StaffRegisterTenderGuard.Provider>}
 </section>}</div>
}
