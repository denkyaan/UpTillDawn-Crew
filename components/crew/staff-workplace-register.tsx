'use client'

import {useEffect,useRef,useState} from 'react'
import {StaffBarCheckout} from './staff-bar-checkout'
import {StaffMerchCheckout} from './staff-merch-checkout'
import {StaffTokenCheckout} from './staff-token-checkout'
import {readCurrentOperatorRegister} from '../../lib/venue/current-operator-register'
import type {CheckoutScope,RegisterCheckoutTransport} from '../../lib/venue/register-checkout-intent'

const copy={
 nl:['Werkplekkassa','Actieve shift controleren…','Er is geen actieve kassa voor je shift.','Deze werkplek is niet je huidige kassawerkplek.','De actieve kassa kon niet worden gecontroleerd.','Opnieuw controleren'],
 en:['Workplace register','Checking active shift…','There is no active register for your shift.','This is not your current register workplace.','The active register could not be verified.','Check again'],
 fr:['Caisse du poste','Vérification du service en cours…','Aucune caisse n’est active pour votre service.','Ce poste ne correspond pas à votre caisse actuelle.','La caisse active n’a pas pu être vérifiée.','Vérifier à nouveau'],
 de:['Arbeitsplatzkasse','Aktive Schicht wird geprüft…','Für deine Schicht ist keine Kasse aktiv.','Dies ist nicht dein aktueller Kassenarbeitsplatz.','Die aktive Kasse konnte nicht geprüft werden.','Erneut prüfen'],
} as const
type Props={actorId:string;workplaceId:string;eventId:string;locale:keyof typeof copy;
 discover:(signal:AbortSignal)=>Promise<unknown>;loadCatalogue:(scope:CheckoutScope,signal:AbortSignal)=>Promise<unknown>;
 transport:RegisterCheckoutTransport}

/** A signed host supplies a read-only, no-arguments discovery operation. No
 * request is allowed to nominate an operator, alternate card or station. */
export function StaffWorkplaceRegister(props:Props){
 return <RegisterEntry key={[props.actorId,props.eventId,props.workplaceId].join(':')} {...props}/>
}

function RegisterEntry({actorId,workplaceId,eventId,locale,discover,loadCatalogue,transport}:Props){
 const [entry,setEntry]=useState<ReturnType<typeof readCurrentOperatorRegister>|{status:'checking'}>({status:'checking'})
 const active=useRef<AbortController|null>(null)
 const [title,checking,inactive,different,unavailable,recheck]=copy[locale]
 async function check(){
  active.current?.abort()
  const controller=new AbortController()
  active.current=controller
  let deadline:ReturnType<typeof setTimeout>|undefined
  try{
   const value=await Promise.race([discover(controller.signal),new Promise<undefined>(resolve=>{
    deadline=setTimeout(()=>resolve(undefined),8000)
   })])
   if(!controller.signal.aborted)setEntry(readCurrentOperatorRegister({eventId,workplaceId},value))
  }catch{if(!controller.signal.aborted)setEntry({status:'unavailable'})}
  finally{clearTimeout(deadline);controller.abort()}
 }
 useEffect(()=>{
  let mounted=true
  queueMicrotask(()=>{if(mounted)void check()})
  return ()=>{mounted=false;active.current?.abort()}
  // The host updates the immutable signed card key if the context changes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[])
 if(entry.status==='ready'){
  const {scope}=entry
  const context={...scope}
  const common={actorId,locale,loadCatalogue,transport}
  if(scope.station==='bar')return <StaffBarCheckout {...common} scope={{...context,station:scope.station}}/>
  if(scope.station==='tokens')return <StaffTokenCheckout {...common} scope={{...context,station:scope.station}}/>
  return <StaffMerchCheckout {...common} scope={{...context,station:scope.station}}/>
 }
 return <section aria-label={title} aria-busy={entry.status==='checking'}>
  {entry.status==='checking'?<p role="status">{checking}</p>:<>
   <p role={entry.status==='unavailable'?'alert':'status'} data-staff-register-entry={entry.status}>
    {entry.status==='inactive'?inactive:entry.status==='different-workplace'?different:unavailable}
   </p>
   <button type="button" onClick={()=>{setEntry({status:'checking'});void check()}}>{recheck}</button>
  </>}
 </section>
}
