'use client'

import { useCallback,useEffect,useMemo,useRef,useState,type FormEvent } from 'react'
import { createClient } from '@/lib/supabase/crew-client'
import { humanizeAppError } from '@/lib/client-error-message'
import { activeUiLocale, LANGUAGE_APPLIED_EVENT, type SupportedUiLocale } from '@/lib/locale-preferences'
import { requestTimeoutMs } from '@/lib/request-timeout-policy'
import { withRequestDeadline } from '@/lib/request-deadline'
import { removeGuestlistEntry,updateGuestlistEntry } from '@/lib/actions/guestlist'
import {GUESTLIST_CHANGE_UNCONFIRMED,GUESTLIST_CREATE_FORM_MS} from '@/lib/guestlist-create-receipt-copy'
import {useConfirmedFieldDraft} from './use-confirmed-field-draft'

import {guestlistCounts as validCounts,guestlistDisplayRows,guestlistEntryObservation,guestlistSnapshot,guestlistTypeLabel,type GuestlistEntry,type GuestlistFilter} from '@/lib/guestlist-entry-observation'

type Unconfirmed = { previous: number; expected: number; state: 'unknown' | 'unavailable' | 'same' | 'concurrent'; verified?:number }

const recoveryCopy = {
  nl:{retry:'Status opnieuw ophalen',busy:'Status ophalen…',unknown:'De wijziging is mogelijk verwerkt. Controleer eerst de status voordat je opnieuw boekt.',unavailable:'De actuele status kon niet worden opgehaald. Er is niets opnieuw geboekt.',same:'De teller is ongewijzigd. Controleer met de verantwoordelijke wie binnen is voordat je opnieuw registreert.',concurrent:'De teller kwam anders uit dan verwacht of wijzigde tijdens het ophalen. Controleer de huidige status opnieuw.',totals:'Minstens één registratie is onbevestigd. Het overzicht toont de laatst opgehaalde aantallen.'},
  en:{retry:'Refresh guest status',busy:'Checking guest status…',unknown:'The change may have gone through. Check the current status before registering again.',unavailable:'Could not check the current status. No check-in was repeated.',same:'The count has not changed. Check with the shift lead who is inside before registering again.',concurrent:'The count was different from expected or changed during the check. Refresh the current status again.',totals:'At least one change is unconfirmed. The overview shows the last observed counts.'},
  fr:{retry:'Actualiser le statut',busy:'Vérification du statut…',unknown:'La modification a peut-être été enregistrée. Vérifiez le statut avant de recommencer.',unavailable:'Impossible de récupérer le statut actuel. Aucun pointage n’a été renvoyé.',same:'Le compteur est inchangé. Vérifiez avec le responsable qui est entré avant de réessayer.',concurrent:'Le compteur diffère du résultat attendu ou a changé pendant la vérification. Actualisez le statut.',totals:'Au moins une modification reste non confirmée. L’aperçu indique les derniers nombres observés.'},
  de:{retry:'Gästestatus aktualisieren',busy:'Status wird geprüft…',unknown:'Die Änderung wurde möglicherweise gespeichert. Prüfe den Status vor einer erneuten Buchung.',unavailable:'Der aktuelle Status konnte nicht gelesen werden. Keine Buchung wurde wiederholt.',same:'Der Zähler ist unverändert. Kläre mit der Schichtleitung, wer bereits eingelassen wurde.',concurrent:'Der Zähler weicht vom erwarteten Stand ab oder änderte sich während der Prüfung. Rufe den Status erneut ab.',totals:'Mindestens eine Änderung ist unbestätigt. Die Übersicht zeigt die zuletzt ermittelten Zahlen.'},
} as const
const reviewCopy={
 nl:['Controleer het getoonde aantal met de verantwoordelijke. Vrijgeven wijzigt de telling niet.','Aantal gecontroleerd, knoppen vrijgeven'],
 en:['Check the displayed count with the shift lead. Enabling the controls does not change it.','Count checked, enable controls'],
 fr:['Vérifiez le compteur affiché avec le responsable. Réactiver les commandes ne le modifie pas.','Compteur vérifié, réactiver les commandes'],
 de:['Prüfe den angezeigten Zähler mit der Schichtleitung. Die Freigabe ändert ihn nicht.','Zähler geprüft, Bedienelemente freigeben'],
} as const
const fields={
 nl:['Gastnaam','Type gast','Aantal plaatsen','Notitie (optioneel)','Zoek in de gastenlijst'],
 fr:['Nom de l’invité','Type d’invité','Nombre de places','Note (facultative)','Rechercher dans la liste des invités'],
 en:['Guest name','Guest type','Number of places','Note (optional)','Search the guest list'],
 de:['Gastname','Gasttyp','Anzahl der Plätze','Notiz (optional)','Gästeliste durchsuchen'],
} as const
const editSpotsHelp={
  nl:'Vul het totale aantal plaatsen in, ook voor wie al binnen is.',
  en:'Enter the total number of places, including anyone already checked in.',
  fr:'Indiquez le nombre total de places, y compris les personnes déjà entrées.',
  de:'Gib die Gesamtzahl der Plätze an, auch für bereits eingecheckte Personen.',
} as const

function GuestlistManageForms({entry,locale,reload}:{entry:GuestlistEntry;locale:SupportedUiLocale;reload:()=>Promise<boolean|undefined>}){
  const [status,setManagePhase]=useState<'ready'|'busy'|'unconfirmed'|'checking'|'unavailable'>('ready')
  const active=useRef(false)
  const recovery=recoveryCopy[locale]
  async function submit(event:FormEvent<HTMLFormElement>,action:(data:FormData)=>Promise<void>){
    event.preventDefault()
    if(active.current||status!=='ready')return
    const data=new FormData(event.currentTarget)
    active.current=true
    setManagePhase('busy')
    try{
      await withRequestDeadline(GUESTLIST_CREATE_FORM_MS,()=>action(data))
      setManagePhase(await reload()?'ready':'unavailable')
    }catch{setManagePhase('unconfirmed')}
    finally{active.current=false}
  }
  async function check(){
    if(active.current||status==='ready')return
    active.current=true
    setManagePhase('checking')
    try{setManagePhase(await reload()?'ready':'unavailable')}
    finally{active.current=false}
  }
  const locked=status!=='ready'
  const name=useConfirmedFieldDraft(entry.name)
  const type=useConfirmedFieldDraft(entry.entry_type)
  const spots=useConfirmedFieldDraft(String(entry.spots_total))
  const notes=useConfirmedFieldDraft(entry.notes??'')
  const helpId='guestlist-spots-help-'+entry.id
  return <>
  <form action={updateGuestlistEntry} onSubmit={event=>void submit(event,updateGuestlistEntry)} className="mt-3 grid gap-2 sm:grid-cols-2">
    <fieldset disabled={locked} className="contents">
    <input type="hidden" name="entry_id" value={entry.id}/>
    <label className="grid gap-1"><span data-no-translate>{fields[locale][0]}</span>
      <input name="name" required maxLength={240} value={name.value} onChange={event=>name.setValue(event.currentTarget.value)} className="min-w-0 rounded-lg border bg-background p-2"/>
    </label>
    <label className="grid gap-1"><span data-no-translate>{fields[locale][1]}</span>
      <select name="entry_type" aria-label={fields[locale][1]} value={type.value} onChange={event=>type.setValue(event.currentTarget.value)} className="min-w-0 rounded-lg border bg-background p-2">
        <option value="guest" data-no-translate>{guestlistTypeLabel('guest',locale)}</option>
        <option value="artist" data-no-translate>{guestlistTypeLabel('artist',locale)}</option>
      </select>
    </label>
    <label className="grid gap-1"><span data-no-translate>{fields[locale][2]}</span>
      <input name="spots" type="number" required min={Math.max(1,entry.spots_checked_in)} max="100" aria-describedby={helpId} value={spots.value} onChange={event=>spots.setValue(event.currentTarget.value)} className="min-w-0 rounded-lg border bg-background p-2"/>
      <small id={helpId} data-no-translate>{editSpotsHelp[locale]}</small>
    </label>
    <label className="grid gap-1"><span data-no-translate>{fields[locale][3]}</span>
      <input name="notes" maxLength={2000} value={notes.value} onChange={event=>notes.setValue(event.currentTarget.value)} className="min-w-0 rounded-lg border bg-background p-2"/>
    </label>
    <button className="rounded-lg border px-3 py-2 font-bold sm:col-span-2">WIJZIGINGEN OPSLAAN</button>
    </fieldset>
  </form>
  <form action={removeGuestlistEntry} onSubmit={event=>void submit(event,removeGuestlistEntry)} className="mt-2">
    <input type="hidden" name="entry_id" value={entry.id}/>
    <button disabled={locked} className="rounded-lg border border-red-500/50 px-3 py-2 text-sm font-bold text-red-500">VERWIJDEREN VAN LIJST</button>
  </form>
  {(status==='unconfirmed'||status==='unavailable'||status==='checking')&&<div data-no-translate className="mt-2 space-y-2">
    <p role="alert">{status==='unavailable'?listNotConfirmed[locale]:GUESTLIST_CHANGE_UNCONFIRMED[locale]}</p>
    <button type="button" disabled={status==='checking'} onClick={()=>void check()} className="rounded-lg border px-3 py-2">
      {status==='checking'?recovery.busy:recovery.retry}
    </button>
  </div>}
  </>
}

const listNotConfirmed={
  nl:'De gastenlijst kan verouderd zijn. Haal de lijst opnieuw op.',
  en:'The guest list may be out of date. Refresh the list.',
  fr:'La liste des invités peut être obsolète. Actualisez la liste.',
  de:'Die Gästeliste ist möglicherweise veraltet. Lade sie erneut.',
} as const

export function GuestlistEntranceClient({
  eventId,
  initialEntries,
  canCheckIn,
  canManage,
}:{
  eventId:string
  initialEntries:GuestlistEntry[]
  canCheckIn:boolean
  canManage:boolean
}){
  const [entries,setEntries]=useState(initialEntries)
  const [query,setQuery]=useState('')
  const [filter,setFilter]=useState<GuestlistFilter>('all')
  const [editors,setEditors]=useState<ReadonlySet<string>>(()=>new Set())
  const [message,setMessage]=useState('')
  const [pendingEntry,setPendingEntry]=useState<string|null>(null)
  const [locale,setLocale]=useState<SupportedUiLocale>('nl')
  const [unconfirmed,setUnconfirmed]=useState<Record<string,Unconfirmed>>({})
  const pendingRef=useRef(false)
  const observed=useRef(new Map<string,number>())
  const revision=useRef(0)
  const snapshotRef=useRef<AbortController|null>(null)
  const [listStatus,setListStatus]=useState<'ready'|'checking'|'unavailable'>('ready')
  const t=recoveryCopy[locale]
  useEffect(()=>{
    const sync=()=>setLocale(activeUiLocale())
    sync()
    window.addEventListener(LANGUAGE_APPLIED_EVENT,sync)
    return()=>window.removeEventListener(LANGUAGE_APPLIED_EVENT,sync)
  },[])

  const reloadList=useCallback(async()=>{
    snapshotRef.current?.abort()
    const request=new AbortController()
    snapshotRef.current=request
    setListStatus('checking')
    try{
      const latest=await withRequestDeadline(requestTimeoutMs('interactive'),async signal=>{
        const s=createClient()
        for(let attempt=0;attempt<2;attempt++){
          const before=revision.current
          const {data,error,count}=await s.from('event_guestlist_entries')
            .select('id,event_id,name,entry_type,spots_total,spots_checked_in,notes,source,source_document_name,last_checked_in_at,arrival_notified_at',{count:'exact'})
            .eq('event_id',eventId).eq('is_active',true).retry(false).abortSignal(signal)
          signal.throwIfAborted()
          const confirmed=error?null:guestlistSnapshot(data,eventId,count)
          if(!confirmed)return null
          // Do not put an earlier snapshot over a newer check-in or live change.
          if(revision.current===before)return {entries:confirmed,before}
        }
        return null
      },request.signal)
      if(snapshotRef.current!==request)return
      if(!latest||revision.current!==latest.before){setListStatus('unavailable');return}
      setEntries(latest.entries)
      setUnconfirmed(current=>{
        const reviewed=Object.entries(current).filter(([,entry])=>entry.verified!==undefined)
        return reviewed.length?{...current,...Object.fromEntries(reviewed.map(([id,entry])=>
          [id,{...entry,state:'concurrent',verified:undefined}]))}:current
      })
      setListStatus('ready')
      return true
    }catch{
      if(snapshotRef.current===request)setListStatus('unavailable')
    }finally{
      if(snapshotRef.current===request)snapshotRef.current=null
    }
  },[eventId])

  useEffect(()=>{
    const s=createClient()
    let active=true
    const channel=s.channel('guestlist:'+eventId)
      .on('postgres_changes',{
        event:'*',
        schema:'public',
        table:'event_guestlist_entries',
        filter:'event_id=eq.'+eventId,
      },payload=>{
        if(!active)return
        const track=(id:string)=>{
          revision.current++
          observed.current.set(id,(observed.current.get(id)??0)+1)
          setUnconfirmed(current=>{
            const old=current[id]
            return old?.verified===undefined?current:{...current,[id]:{...old,state:'concurrent',verified:undefined}}
          })
        }
        if(payload.eventType==='DELETE'){
          const old=payload.old as {id?:string}
          if(typeof old?.id==='string'){track(old.id);setEntries(current=>current.filter(entry=>entry.id!==old.id))}
          return
        }
        const incoming=payload.new as Partial<GuestlistEntry>&{is_active?:boolean}
        if(incoming?.event_id!==eventId||typeof incoming.id!=='string')return
        const id=incoming.id
        if(incoming.is_active===false){
          track(id)
          setEntries(current=>current.filter(entry=>entry.id!==id))
          return
        }
        const next=guestlistEntryObservation(incoming,eventId)
        if(!next)return
        track(next.id)
        setEntries(current=>{
          const index=current.findIndex(entry=>entry.id===next.id)
          if(index<0)return [...current,next]
          const copy=[...current]
          copy[index]=next
          return copy
        })
      })
      .subscribe(status=>{
        if(!active)return
        if(status==='SUBSCRIBED')void reloadList()
        else if(status==='CHANNEL_ERROR'||status==='TIMED_OUT'||status==='CLOSED'){
          const request=snapshotRef.current
          snapshotRef.current=null
          request?.abort()
          setListStatus('unavailable')
        }
      })
    return()=>{
      active=false
      const request=snapshotRef.current
      snapshotRef.current=null
      request?.abort()
      void s.removeChannel(channel)
    }
  },[eventId,reloadList])

  const displayRows=useMemo(()=>guestlistDisplayRows(entries,editors,filter,query,locale),[entries,editors,filter,locale,query])
  function toggleEditor(id:string,open:boolean){
    setEditors(current=>{
      if(current.has(id)===open)return current
      const next=new Set(current)
      if(open)next.add(id)
      else next.delete(id)
      return next
    })
  }

  const totals=useMemo(()=>entries.reduce((acc,entry)=>{
    acc.total+=entry.spots_total
    acc.checked+=entry.spots_checked_in
    if(entry.entry_type==='artist'){
      acc.artists+=1
      if(entry.spots_checked_in>0)acc.artistsPresent+=1
    }else acc.guests+=1
    return acc
  },{total:0,checked:0,artists:0,artistsPresent:0,guests:0}),[entries])

  async function adjust(entry:GuestlistEntry,delta:-1|1){
    if(!canCheckIn||pendingRef.current||unconfirmed[entry.id]||
       !validCounts(entry.spots_checked_in+delta,entry.spots_total))return
    pendingRef.current=true
    const observedBefore=observed.current.get(entry.id)
    setMessage('')
    setPendingEntry(entry.id)
    try{
      const s=createClient()
      const {data,error}=await withRequestDeadline(requestTimeoutMs('mutation'),signal=>s.rpc('upt_guestlist_checkin',{p_entry:entry.id,p_delta:delta}).abortSignal(signal))
      if(error)throw error
      const payload=(data&&typeof data==='object'&&!Array.isArray(data)?data:{}) as {checkedIn?:unknown;spotsTotal?:unknown}
      const count=validCounts(payload.checkedIn,payload.spotsTotal)
      if(!count)throw new Error('guestlist_status_unconfirmed')
      // A newer realtime observation must not be overwritten by a delayed acknowledgement.
      if(observed.current.get(entry.id)===observedBefore){
        revision.current++
        setEntries(current=>current.map(item=>item.id===entry.id?{
          ...item,spots_checked_in:count.checked,spots_total:count.total,
        }:item))
      }
    }catch(error){
      if(error&&typeof error==='object'&&'message' in error&&
         /Geen toegang om inkom te registreren|Aanmelden vereist/i.test(String(error.message))){
        setMessage(humanizeAppError(error,locale))
      }else{
        setUnconfirmed(current=>({...current,[entry.id]:{previous:entry.spots_checked_in,expected:entry.spots_checked_in+delta,state:'unknown'}}))
      }
    }finally{
      pendingRef.current=false
      setPendingEntry(null)
    }
  }

  async function refresh(entry:GuestlistEntry,previous:Unconfirmed){
    if(!canCheckIn||pendingRef.current)return
    pendingRef.current=true
    const observedBefore=observed.current.get(entry.id)
    setPendingEntry(entry.id)
    const update=(state:Unconfirmed['state'],verified?:number)=>setUnconfirmed(current=>({...current,[entry.id]:{...previous,state,verified}}))
    try{
      const s=createClient()
      const {data,error}=await withRequestDeadline(requestTimeoutMs('interactive'),signal=>s.from('event_guestlist_entries')
        .select('id,event_id,spots_checked_in,spots_total,last_checked_in_at')
        .eq('id',entry.id).eq('event_id',eventId).eq('is_active',true).abortSignal(signal).maybeSingle())
      const count=data&&data.id===entry.id&&data.event_id===eventId
        ?validCounts(data.spots_checked_in,data.spots_total):null
      if(error||!data||!count){update('unavailable');return}
      if(observed.current.get(entry.id)!==observedBefore){update('concurrent');return}
      const lastCheckedIn=data.last_checked_in_at
      revision.current++
      setEntries(current=>current.map(item=>item.id===entry.id?{
        ...item,spots_checked_in:count.checked,spots_total:count.total,last_checked_in_at:lastCheckedIn,
      }:item))
      if(count.checked!==previous.expected){update(count.checked===previous.previous?'same':'concurrent',observedBefore??0);return}
      setUnconfirmed(current=>{
        const next={...current}
        delete next[entry.id]
        return next
      })
    }catch{
      update('unavailable')
    }finally{
      pendingRef.current=false
      setPendingEntry(null)
    }
  }

  function acknowledge(entryId:string,review:Unconfirmed){
    if(!canCheckIn||pendingRef.current||review.verified!==(observed.current.get(entryId)??0))return
    setUnconfirmed(current=>{
      if(current[entryId]!==review)return current
      const next={...current}
      delete next[entryId]
      return next
    })
  }

  return <section className="space-y-4">
    <div className="grid gap-2 sm:grid-cols-5">
      <div className="rounded-xl border p-3"><p className="text-xs text-muted-foreground">Spots</p><p className="text-2xl font-black">{totals.checked}/{totals.total}</p></div>
      <div className="rounded-xl border p-3"><p className="text-xs text-muted-foreground">Nog verwacht</p><p className="text-2xl font-black">{Math.max(0,totals.total-totals.checked)}</p></div>
      <div className="rounded-xl border p-3"><p className="text-xs text-muted-foreground">Artiesten aanwezig</p><p className="text-2xl font-black">{totals.artistsPresent}/{totals.artists}</p></div>
      <div className="rounded-xl border p-3"><p className="text-xs text-muted-foreground">Artiesten</p><p className="text-2xl font-black">{totals.artists}</p></div>
      <div className="rounded-xl border p-3"><p className="text-xs text-muted-foreground">Guests</p><p className="text-2xl font-black">{totals.guests}</p></div>
    </div>

    {listStatus!=='ready'&&<div data-guestlist-live-status={listStatus} data-no-translate className="space-y-2 rounded-xl border p-3 text-sm">
      <p role="status">{listStatus==='checking'?t.busy:listNotConfirmed[locale]}</p>
      {listStatus==='unavailable'&&<button type="button" onClick={()=>void reloadList()}
        className="rounded-lg border px-3 py-2 font-semibold">{t.retry}</button>}
    </div>}
    {entries.some(entry=>Boolean(unconfirmed[entry.id]))&&<p role="status" data-no-translate className="text-sm text-amber-600">{t.totals}</p>}

    <div className="sticky top-0 z-10 space-y-2 rounded-2xl border bg-background/95 p-3 backdrop-blur">
      <input
        aria-label={fields[locale][4]}
        value={query}
        onChange={event=>setQuery(event.target.value)}
        placeholder="Zoek naam, artiest, guest of notitie…"
        autoComplete="off"
        className="w-full rounded-xl border bg-background p-3 text-lg"
      />
      <div className="flex flex-wrap gap-2">
        {([
          ['all','Alles'],
          ['artist','Artiesten'],
          ['guest','Guests'],
          ['open','Nog verwacht'],
          ['complete','Binnen'],
        ] as const).map(([key,label])=><button
          key={key}
          type="button"
          aria-pressed={filter===key}
          onClick={()=>setFilter(key)}
          className={'rounded-full border px-3 py-2 text-sm font-bold '+(filter===key?'bg-violet-600 text-white':'')}
        >{label}</button>)}
      </div>
    </div>

    {message&&<p role="alert" className="rounded-xl border border-red-500/40 p-3 text-sm text-red-500">{message}</p>}
    {!canCheckIn&&<p className="rounded-xl border border-amber-500/40 p-3 text-sm text-muted-foreground">Je kunt de lijst opzoeken. Check-inregistratie is alleen beschikbaar voor toegewezen inkomcrew, verantwoordelijken en admin.</p>}

    {!displayRows.some(row=>row.matches)&&<p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">Geen resultaten gevonden.</p>}
    <div className="space-y-2">{displayRows.map(({entry,complete,matches})=>{
          const uncertain=unconfirmed[entry.id]
          const remaining=Math.max(0,entry.spots_total-entry.spots_checked_in)
          return <article id={'artist-'+entry.id} key={entry.id} hidden={!matches} className={'rounded-2xl border p-4 '+(complete?'opacity-60':'')}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-lg font-black">{entry.name}</h3>
                  <span data-no-translate className={'rounded-full border px-2 py-1 text-xs font-black '+(entry.entry_type==='artist'?'border-violet-500/50 text-violet-400':'')}>{guestlistTypeLabel(entry.entry_type,locale).toLocaleUpperCase(locale)}</span>
                  {complete&&<span className="rounded-full border border-emerald-500/50 px-2 py-1 text-xs font-black text-emerald-600">BINNEN</span>}
                </div>
                <p className="mt-1 text-sm text-muted-foreground">{entry.spots_checked_in} van {entry.spots_total} spots binnen · {remaining} resterend</p>
                {entry.notes&&<p className="mt-2 whitespace-pre-wrap text-sm">{entry.notes}</p>}
                {entry.source_document_name&&<p className="mt-1 text-xs text-muted-foreground">Import: {entry.source_document_name}</p>}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={!canCheckIn||pendingEntry!==null||!!uncertain||entry.spots_checked_in<=0}
                  onClick={()=>void adjust(entry,-1)}
                  className="h-11 w-11 rounded-xl border text-xl font-black disabled:opacity-30"
                  aria-label="Eén spot terugdraaien"
                  data-action="guestlist-check-out"
                >−</button>
                <span className="min-w-12 text-center text-xl font-black">{entry.spots_checked_in}/{entry.spots_total}</span>
                <button
                  type="button"
                  disabled={!canCheckIn||pendingEntry!==null||!!uncertain||complete}
                  onClick={()=>void adjust(entry,1)}
                  className="h-11 w-11 rounded-xl bg-emerald-700 text-xl font-black text-white disabled:opacity-30"
                  aria-label="Eén spot inchecken"
                  data-action="guestlist-check-in"
                >+</button>
              </div>
            </div>

            {uncertain&&<div data-no-translate className="mt-3 space-y-2 rounded-xl border border-amber-500 p-3 text-sm">
              <p role="alert">{t[uncertain.state]}</p>
              <button type="button" disabled={!canCheckIn||pendingEntry!==null}
                onClick={()=>void refresh(entry,uncertain)}
                className="rounded-lg border px-3 py-2 font-semibold disabled:opacity-50">
                {pendingEntry===entry.id?t.busy:t.retry}
              </button>
              {uncertain.verified!==undefined&&<>
                <p>{reviewCopy[locale][0]}</p>
                <button type="button" disabled={!canCheckIn||pendingEntry!==null}
                  onClick={()=>acknowledge(entry.id,uncertain)} className="rounded-lg border px-3 py-2 font-semibold disabled:opacity-50">
                  {reviewCopy[locale][1]}
                </button>
              </>}
            </div>}

            {canManage&&<details className="mt-3 rounded-xl border p-3" onToggle={event=>toggleEditor(entry.id,event.currentTarget.open)}>
              <summary className="cursor-pointer text-sm font-semibold">Beheren</summary>
              <GuestlistManageForms entry={entry} locale={locale} reload={reloadList}/>
            </details>}
          </article>
        })}</div>
  </section>
}
