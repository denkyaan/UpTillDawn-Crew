'use client'

import {useRef,useState,type FormEvent,type ReactNode} from 'react'
import {addGuestlistEntry} from '@/lib/actions/guestlist'
import {GUESTLIST_CREATE_FORM_MS,GUESTLIST_CREATE_UNCONFIRMED} from '@/lib/guestlist-create-receipt-copy'
import {createClient} from '@/lib/supabase/crew-client'
import {withRequestDeadline} from '@/lib/request-deadline'
import type {SupportedUiLocale} from '@/lib/locale-preferences'

const reviewCopy={
 nl:{nameRequired:'Vul de naam van de gast in.',check:'Gastenlijst controleren',reviewed:'Ik heb de resultaten gecontroleerd',found:'Mogelijke matches op deze gastenlijst',empty:'Geen inschrijving met exact deze naam gevonden.',failed:'De gastenlijst kan nu niet worden gecontroleerd.'},
 en:{nameRequired:'Enter the guest’s name.',check:'Check guest list',reviewed:'I have checked the results',found:'Possible matches on this guest list',empty:'No entry with this exact name was found.',failed:'The guest list could not be checked.'},
 fr:{nameRequired:'Indiquez le nom de l’invité.',check:'Vérifier la liste d’invités',reviewed:'J’ai vérifié les résultats',found:'Correspondances possibles sur cette liste d’invités',empty:'Aucune inscription avec ce nom exact.',failed:'Impossible de vérifier la liste d’invités.'},
 de:{nameRequired:'Gib den Namen des Gastes ein.',check:'Gästeliste prüfen',reviewed:'Ich habe die Ergebnisse geprüft',found:'Mögliche Treffer auf dieser Gästeliste',empty:'Kein Eintrag mit genau diesem Namen gefunden.',failed:'Die Gästeliste konnte nicht geprüft werden.'},
} as const

type GuestMatch={id:string;name:string;spots_total:number}

export function GuestlistCreateForm({eventId,locale,children}:{eventId:string;locale:SupportedUiLocale;children:ReactNode}){
 const state=useRef<'ready'|'busy'|'unconfirmed'>('ready')
 const pendingName=useRef('')
 const reading=useRef(false)
 const [busy,setBusy]=useState(false)
 const [nameMissing,setNameMissing]=useState(false)
 const [uncertain,setUncertain]=useState(false)
 const [checking,setChecking]=useState(false)
 const [matches,setMatches]=useState<GuestMatch[]|null>(null)
 const [checkFailed,setCheckFailed]=useState(false)

 async function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault()
  if(state.current!=='ready')return
  const form=event.currentTarget
  const payload=new FormData(form)
  const name=String(payload.get('name')??'').trim()
  if(!name){
   setNameMissing(true)
   form.querySelector<HTMLInputElement>('input[name="name"]')?.focus()
   return
  }
  setNameMissing(false)
  state.current='busy'
  setBusy(true)
  try{
   await withRequestDeadline(GUESTLIST_CREATE_FORM_MS,()=>addGuestlistEntry(payload))
   form.reset()
   state.current='ready'
  }catch{
   pendingName.current=name
   state.current='unconfirmed'
   setUncertain(true)
  }finally{setBusy(false)}
 }

 async function check(){
  const name=pendingName.current
  if(reading.current||state.current!=='unconfirmed'||!name)return
  reading.current=true
  setChecking(true)
  setCheckFailed(false)
  setMatches(null)
  try{
   const s=createClient()
   const result=await withRequestDeadline(3500,signal=>s.from('event_guestlist_entries')
    .select('id,event_id,name,spots_total').eq('event_id',eventId).eq('name',name).eq('is_active',true)
    .limit(25).retry(false).abortSignal(signal))
   if(result.error||!Array.isArray(result.data)||result.data.some(row=>
    !row||row.event_id!==eventId||row.name!==name||typeof row.id!=='string'||
    !Number.isSafeInteger(row.spots_total)||row.spots_total<1))throw Error('Guest list not confirmed')
   setMatches(result.data)
  }catch{setCheckFailed(true)}
  finally{reading.current=false;setChecking(false)}
 }

 return <form action={addGuestlistEntry} onSubmit={submit} className="grid gap-2 sm:grid-cols-2" data-guestlist-create onInput={event=>{if(event.target instanceof HTMLInputElement&&event.target.name==='name')setNameMissing(false)}}>
  <fieldset disabled={busy||uncertain} className="contents">
   {children}
   <button type="submit" className="rounded-xl bg-violet-600 p-3 font-bold text-white disabled:opacity-60 sm:col-span-2">TOEVOEGEN AAN GUESTLIST</button>
  </fieldset>
  {nameMissing&&<p role="alert" data-no-translate className="text-sm sm:col-span-2">{reviewCopy[locale].nameRequired}</p>}
  {uncertain&&<div className="space-y-2 rounded-xl border p-3 sm:col-span-2" data-no-translate>
   <p role="alert">{GUESTLIST_CREATE_UNCONFIRMED[locale]}</p>
   <div role="status" aria-busy={checking}>
    {checkFailed&&<p>{reviewCopy[locale].failed}</p>}
    {matches?.length===0&&<p>{reviewCopy[locale].empty}</p>}
    {!!matches?.length&&<>
     <p>{reviewCopy[locale].found}</p>
     <ul className="list-inside list-disc">{matches.map(row=><li key={row.id}>{row.name} × {row.spots_total}</li>)}</ul>
    </>}
   </div>
   <div className="flex flex-wrap gap-2">
    <button type="button" disabled={checking} className="rounded-lg border px-3 py-2" onClick={()=>void check()}>{reviewCopy[locale].check}</button>
    <button type="button" disabled={matches===null||checking} className="rounded-lg border px-3 py-2 disabled:opacity-60" onClick={()=>{
     if(matches===null||reading.current)return
     state.current='ready'
     setUncertain(false)
     setMatches(null)
    }}>{reviewCopy[locale].reviewed}</button>
   </div>
  </div>}
 </form>
}
