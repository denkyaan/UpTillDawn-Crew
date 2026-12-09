'use client'

import {useEffect,useRef,useState,useSyncExternalStore} from 'react'
import {StaffWorkplaceRegister} from './staff-workplace-register'
import type {RegisterCheckoutTransport} from '../../lib/venue/register-checkout-intent'
import type {VoucherLocale} from '../../lib/venue/voucher-handout'

const base='/api/uptilldawn/staff-register-rehearsal/'
const notice={
 nl:'Kassaproef met fictieve gegevens. Geen echte betaling of uitgifte.',
 en:'Register rehearsal with synthetic data. No real payment or issuance.',
 fr:'Essai de caisse avec des données fictives. Aucun vrai paiement ni ticket délivré.',
 de:'Kassenprobe mit fiktiven Daten. Keine echte Zahlung oder Ausgabe.',
} as const
function isLoopback(){
 return typeof window!=='undefined'&&window.location.protocol==='http:'&&window.location.hostname==='127.0.0.1'
}
const subscribe=()=>()=>{}
const serverSnapshot=()=>false
async function request(path:string,signal:AbortSignal,body?:unknown){
 if(!isLoopback())throw Error('Register rehearsal not available')
 const response=await fetch(base+path,{signal,credentials:'same-origin',cache:'no-store',redirect:'error',
  ...(body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})})
 if(!response.ok||!response.headers.get('content-type')?.toLowerCase().startsWith('application/json'))
  throw Error('Register rehearsal not available')
 return response.json()
}
const transport:RegisterCheckoutTransport={
 checkout:(intent,signal)=>request('checkout',signal,intent),
 receipt:(ref,signal)=>request('receipt?'+new URLSearchParams(ref),signal),
 closeUnbooked:(ref,tenderClear,signal)=>request('close-unbooked',signal,{ref,tenderClear}),
}

/** This boundary exists for the isolated signed browser/SQL fixture only.
 * It never connects to a provider, alternate origin, or deployed API. */
export default function StaffRegisterRehearsal(props:{actorId:string;eventId:string;workplaceId:string;locale:VoucherLocale}){
 const loopback=useSyncExternalStore(subscribe,isLoopback,serverSnapshot)
 const [stableShell,setStableShell]=useState(false)
 const marker=useRef<HTMLDivElement>(null)
 useEffect(()=>{
  if(!loopback)return
  const host=marker.current
  const shell=host?.closest('[data-app-shell-ready="true"]')
  const container=host?.parentElement?.closest('[data-workplace-context-ready]')
  // The host may first be mounted before the shell's account context resolves.
  // Observe only the shell state, never infer an assignment from route props.
  const check=()=>setStableShell(!!host?.closest('[data-workplace-context-ready="true"]'))
  if(!shell||!container)return
  check()
  const observer=new MutationObserver(check)
  observer.observe(container,{attributes:true,attributeFilter:['data-workplace-context-ready']})
  return ()=>observer.disconnect()
 },[loopback])
 if(!loopback)return null
 return <div ref={marker}>{stableShell&&<aside data-staff-app-rehearsal className="space-y-3 rounded-xl border p-4">
  <p>{notice[props.locale]}</p>
  <StaffWorkplaceRegister {...props} discover={signal=>request('active-register',signal)}
   loadCatalogue={(scope,signal)=>request('catalogue?'+new URLSearchParams(scope),signal)} transport={transport}/>
 </aside>}</div>
}
