'use client'

import {useState} from 'react'
import {StaffInterruptedTender} from './staff-interrupted-tender'
import {scanEarlierUnsubmittedTenders,resolveEarlierUnsubmittedTender,type EarlierRegisterScope,type RegisterStation} from '../../lib/venue/register-checkout-intent'

const title={
 nl:'Onderbroken ontvangst aan je vorige werkplek',
 en:'Interrupted tender at your previous workplace',
 fr:'Encaissement interrompu à votre poste précédent',
 de:'Unterbrochene Entgegennahme am vorherigen Arbeitsplatz',
} as const
type Tenders=ReturnType<typeof scanEarlierUnsubmittedTenders>['items']
type Props={actorId:string;scope:EarlierRegisterScope;locale:keyof typeof title;names:Record<RegisterStation,string>
 items:Tenders;refresh:()=>void;headingId:string}
export function StaffEarlierRegisterTender({actorId,scope,locale,names,items,refresh,headingId}:Props){
 const [busy,setBusy]=useState(false)
 if(!items.length)return null
 return <section aria-labelledby={headingId} data-staff-previous-tender data-no-translate className="space-y-2 rounded-xl border p-4">
  <h3 id={headingId} className="font-bold">{title[locale]}</h3>
  {items.map(item=><div key={[item.station,item.eventId,item.workplaceId].join(':')}>
   <p>{names[item.station]}</p>
   <StaffInterruptedTender locale={locale} paper={item.station==='bar'} busy={busy} resolve={async confirmed=>{
    if(busy)return false
    setBusy(true)
    try{
     return await resolveEarlierUnsubmittedTender(actorId,scope,item,window.localStorage,navigator.locks,confirmed)
    }catch{return false}
    finally{setBusy(false);refresh()}
   }}/>
  </div>)}
 </section>
}
