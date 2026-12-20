'use client'

import {withRequestDeadline} from '@/lib/request-deadline'
import { useCallback,useEffect,useRef,useState,useTransition } from 'react'
import { createClient } from '@/lib/supabase/crew-client'
import { activeUiLocale, LANGUAGE_APPLIED_EVENT, type SupportedUiLocale } from '@/lib/locale-preferences'
import { requestTimeoutMs } from '@/lib/request-timeout-policy'
import { setArtistHospitality } from '@/lib/actions/guestlist'

export type ArtistChecklistRow={
  guestlist_entry_id:string
  event_id:string
  drinks:string|null
  hospitality_notes:string|null
  drinks_ready:boolean
  artist_received:boolean
  drinks_ready_at:string|null
  artist_received_at:string|null
}

type ArtistArrival={id:string;name:string;spots_checked_in:number}
type ArrivalSource='live'|'snapshot'|'unknown'

const arrivalCopy={
  nl:{retry:'Artiestenstatus opnieuw ophalen',busy:'Artiestenstatus ophalen…',arrived:'Aangekomen bij inkom',expected:'Nog niet aangekomen',unknown:'Aankomst niet bevestigd',present:'Aanwezig',waiting:'Verwacht',unchecked:'Onbevestigd',snapshot:'Laatste momentopname. De live verbinding wordt nog niet bevestigd.',unavailable:'Aankomststatus niet beschikbaar. Haal de gegevens van dit evenement opnieuw op.',missing:'De backstagechecklist voor deze artiest is nog niet beschikbaar.'},
  en:{retry:'Refresh artist status',busy:'Checking artist status…',arrived:'Checked in at the entrance',expected:'Not yet checked in',unknown:'Arrival not confirmed',present:'Present',waiting:'Expected',unchecked:'Unconfirmed',snapshot:'Last checked snapshot. The live connection is not confirmed.',unavailable:'Arrival status is unavailable. Reload the details for this event.',missing:'This artist’s backstage checklist is not yet available.'},
  fr:{retry:'Actualiser le statut des artistes',busy:'Vérification du statut des artistes…',arrived:'Arrivée enregistrée à l’entrée',expected:'Pas encore arrivé à l’entrée',unknown:'Arrivée non confirmée',present:'Présent',waiting:'Attendu',unchecked:'Non confirmé',snapshot:'Dernier relevé connu. La connexion en direct n’est pas confirmée.',unavailable:'Statut d’arrivée indisponible. Actualisez les données de cet événement.',missing:'La liste de contrôle backstage de cet artiste n’est pas encore disponible.'},
  de:{retry:'Künstlerstatus aktualisieren',busy:'Künstlerstatus wird geprüft…',arrived:'Am Einlass eingecheckt',expected:'Noch nicht eingecheckt',unknown:'Ankunft nicht bestätigt',present:'Anwesend',waiting:'Erwartet',unchecked:'Unbestätigt',snapshot:'Zuletzt bestätigter Stand. Die Live-Verbindung ist nicht bestätigt.',unavailable:'Der Ankunftsstatus ist nicht verfügbar. Lade die Daten dieser Veranstaltung neu.',missing:'Die Backstage-Checkliste für diesen Künstler ist noch nicht verfügbar.'},
} as const

const hospitalityFields={
  nl:['Drank voor artiest','Noteer de gewenste drank. Laat leeg om de drankinfo te wissen.','Backstage- en hospitalitynotities','Noteer afspraken voor het backstageteam. Laat leeg om de notitie te wissen.'],
  fr:['Boissons pour l’artiste','Indiquez les boissons souhaitées. Laissez vide pour effacer ces informations.','Notes d’accueil en coulisses','Notez les consignes pour l’équipe en coulisses. Laissez vide pour effacer la note.'],
  en:['Drinks for the artist','List the requested drinks. Leave blank to clear the drink information.','Backstage hospitality notes','Add instructions for the backstage team. Leave blank to clear the note.'],
  de:['Getränke für den Künstler','Trage die gewünschten Getränke ein. Lass das Feld leer, um die Angaben zu löschen.','Notizen zur Backstage-Betreuung','Notiere Absprachen für das Backstage-Team. Lass das Feld leer, um die Notiz zu löschen.'],
} as const

const checklistWriteUnconfirmed={
  nl:'Opslaan is niet bevestigd. De checklist wordt opnieuw gelezen zonder je keuze te herhalen.',
  fr:'L’enregistrement n’est pas confirmé. La liste est relue sans répéter votre choix.',
  en:'Saving was not confirmed. The checklist is reloaded without repeating your choice.',
  de:'Das Speichern wurde nicht bestätigt. Die Checkliste wird ohne Wiederholung deiner Auswahl neu geladen.',
} as const

function isArtist(value:unknown,eventId:string):value is ArtistArrival{
  if(!value||typeof value!=='object')return false
  const p=value as Record<string,unknown>
  return p.event_id===eventId&&p.is_active===true&&p.entry_type==='artist'&&
    typeof p.id==='string'&&typeof p.name==='string'&&typeof p.spots_checked_in==='number'&&
    Number.isInteger(p.spots_checked_in)&&p.spots_checked_in>=0&&p.spots_checked_in<=100
}

function isChecklist(value:unknown,eventId:string):value is ArtistChecklistRow{
  if(!value||typeof value!=='object')return false
  const p=value as Record<string,unknown>
  return p.event_id===eventId&&typeof p.guestlist_entry_id==='string'&&typeof p.drinks_ready==='boolean'&&
    typeof p.artist_received==='boolean'&&(p.drinks===null||typeof p.drinks==='string')&&
    (p.hospitality_notes===null||typeof p.hospitality_notes==='string')
}

function replaceRow<T>(items:T[],value:T,identity:(item:T)=>string):T[]{
  return items.some(item=>identity(item)===identity(value))
    ?items.map(item=>identity(item)===identity(value)?value:item):[...items,value]
}

function HospitalityField({id,name,label,help,confirmed}:{
  id:string;name:string;label:string;help:string;confirmed:string|null
}){
  const saved=confirmed??''
  const [draft,setDraft]=useState<string|null>(null)
  useEffect(()=>{
    // Once the live row confirms this value, follow later updates again.
    setDraft(current=>current?.trim()===saved?null:current)
  },[saved])
  return <div data-no-translate className="grid gap-1">
    <label htmlFor={id}>{label}</label>
    <textarea id={id} name={name} aria-describedby={id+'-help'} maxLength={3000} value={draft??saved}
      onChange={event=>setDraft(event.currentTarget.value===saved?null:event.currentTarget.value)}
      className="min-h-20 rounded-lg border bg-background p-2"/>
    <small id={id+'-help'}>{help}</small>
  </div>
}

export function BackstageArtistChecklist({
  eventId,
  artists,
  initialRows,
  canManageHospitality,
}:{
  eventId:string
  artists:ArtistArrival[]
  initialRows:ArtistChecklistRow[]
  canManageHospitality:boolean
}){
  const [rows,setRows]=useState(initialRows)
  const [arrivals,setArrivals]=useState(artists)
  const [source,setSource]=useState<ArrivalSource>('snapshot')
  const [refreshing,setRefreshing]=useState(false)
  const [locale,setLocale]=useState<SupportedUiLocale>('nl')
  const [message,setMessage]=useState('')
  const [pending,startTransition]=useTransition()
  const writing=useRef(false)
  const t=arrivalCopy[locale]
  const readRef=useRef<AbortController|null>(null)
  const revision=useRef(0)
  const live=useRef(false)

  useEffect(()=>{
    const sync=()=>setLocale(activeUiLocale())
    sync()
    window.addEventListener(LANGUAGE_APPLIED_EVENT,sync)
    return()=>window.removeEventListener(LANGUAGE_APPLIED_EVENT,sync)
  },[])

  const refresh=useCallback(async()=>{
    // Reconnect supersedes any read begun under the old connection.
    readRef.current?.abort()
    const controller=new AbortController()
    readRef.current=controller
    let timeout: ReturnType<typeof setTimeout>|undefined
    setRefreshing(true)
    try{
      const s=createClient()
      const deadline=new Promise<never>((_,reject)=>{
        timeout=setTimeout(()=>{reject(new Error('Backstage snapshot timed out'));controller.abort()},requestTimeoutMs('interactive'))
      })
      for(let attempt=0;attempt<2;attempt++){
        const before=revision.current
        const queries=Promise.all([
          s.from('event_guestlist_entries').select('id,event_id,name,entry_type,is_active,spots_checked_in',{count:'exact'})
            .eq('event_id',eventId).eq('entry_type','artist').eq('is_active',true).abortSignal(controller.signal),
          s.from('artist_backstage_checklists').select('guestlist_entry_id,event_id,drinks,hospitality_notes,drinks_ready,artist_received,drinks_ready_at,artist_received_at',{count:'exact'})
            .eq('event_id',eventId).abortSignal(controller.signal),
        ])
        const [guest,checklist]=await Promise.race([queries,deadline])
        if(readRef.current!==controller||controller.signal.aborted)return
        if(guest.error||checklist.error||!Array.isArray(guest.data)||!Array.isArray(checklist.data)||
           guest.count!==guest.data.length||checklist.count!==checklist.data.length||
           !guest.data.every(artist=>isArtist(artist,eventId))||!checklist.data.every(row=>isChecklist(row,eventId))||
           new Set(guest.data.map(artist=>artist.id)).size!==guest.data.length||
           new Set(checklist.data.map(row=>row.guestlist_entry_id)).size!==checklist.data.length){
          setSource('unknown')
          return
        }
        // Never overwrite live changes with a snapshot that started earlier.
        // One reread shares the original deadline; persistent contention
        // still needs confirmation instead of claiming stale results are live.
        if(revision.current!==before){
          if(attempt===0)continue
          setSource('unknown')
          return
        }
        setArrivals(guest.data)
        setRows(checklist.data)
        setSource(live.current?'live':'snapshot')
        return
      }
    }catch{
      if(readRef.current===controller)setSource('unknown')
    }finally{
      clearTimeout(timeout)
      if(readRef.current===controller){
        readRef.current=null
        setRefreshing(false)
      }
    }
  },[eventId])

  useEffect(()=>{
    const s=createClient()
    let active=true
    const channel=s.channel('backstage-artists:'+eventId)
      .on('postgres_changes',{
        event:'*',schema:'public',table:'event_guestlist_entries',filter:'event_id=eq.'+eventId,
      },payload=>{
        if(!active)return
        const artist=payload.new as {id?:string;event_id?:string;is_active?:boolean;entry_type?:string}
        if(payload.eventType==='DELETE'){
          const {id}=payload.old as {id?:string}
          if(id){revision.current++;setArrivals(current=>current.filter(item=>item.id!==id))}
        }else if(isArtist(artist,eventId)){
          revision.current++
          setArrivals(current=>replaceRow(current,artist,item=>item.id))
        }else if(artist.id&&artist.event_id===eventId&&(artist.is_active===false||artist.entry_type==='guest')){
          revision.current++
          setArrivals(current=>current.filter(item=>item.id!==artist.id))
        }
      })
      .on('postgres_changes',{
        event:'*',schema:'public',table:'artist_backstage_checklists',filter:'event_id=eq.'+eventId,
      },payload=>{
        if(!active)return
        if(payload.eventType==='DELETE'){
          const old=payload.old as {guestlist_entry_id?:string}
          if(old.guestlist_entry_id){
            revision.current++
            setRows(current=>current.filter(row=>row.guestlist_entry_id!==old.guestlist_entry_id))
          }
          return
        }
        const next=payload.new
        if(!isChecklist(next,eventId))return
        revision.current++
        setRows(current=>replaceRow(current,next,row=>row.guestlist_entry_id))
      })
      .subscribe(status=>{
        if(!active)return
        if(status==='SUBSCRIBED'){
          live.current=true
          void refresh()
        }else if(status==='CHANNEL_ERROR'||status==='TIMED_OUT'||status==='CLOSED'){
          live.current=false
          const current=readRef.current
          readRef.current=null
          current?.abort()
          setRefreshing(false)
          setSource('unknown')
        }
      })
    return()=>{
      active=false
      live.current=false
      const current=readRef.current
      readRef.current=null
      current?.abort()
      void s.removeChannel(channel)
    }
  },[eventId,refresh])

  async function toggle(row:ArtistChecklistRow,kind:'drinks'|'received',value:boolean){
    if(writing.current||pending||refreshing||source==='unknown')return
    writing.current=true
    const before=revision.current
    setMessage('')
    startTransition(async()=>{
      try{
        const s=createClient()
        // Generated RPC definitions do not express nullable function arguments.
        const patch=s.rpc as unknown as (name:'upt_backstage_artist_checklist_update',args:{
          p_entry:string;p_drinks_ready:boolean|null;p_artist_received:boolean|null
        })=>{abortSignal:(signal:AbortSignal)=>PromiseLike<{data:unknown;error:unknown}>}
        const result=await withRequestDeadline(requestTimeoutMs('interactive'),signal=>patch.call(s,'upt_backstage_artist_checklist_update',{
          p_entry:row.guestlist_entry_id,
          p_drinks_ready:kind==='drinks'?value:null,
          p_artist_received:kind==='received'?value:null,
        }).abortSignal(signal))
        if(result.error||result.data!==null)throw new Error('Backstage checklist save not confirmed')
        if(revision.current!==before){await refresh();return}
        setRows(current=>current.map(item=>item.guestlist_entry_id===row.guestlist_entry_id?{
          ...item,
          drinks_ready:kind==='drinks'?value:item.drinks_ready,
          artist_received:kind==='received'?value:item.artist_received,
        }:item))
      }catch{
        setMessage(checklistWriteUnconfirmed[locale])
        await refresh()
      }finally{writing.current=false}
    })
  }

  const byId=new Map(rows.map(row=>[row.guestlist_entry_id,row]))
  const sorted=[...arrivals].sort((a,b)=>{
    const ar=byId.get(a.id)
    const br=byId.get(b.id)
    const aDone=Boolean(ar?.artist_received&&ar?.drinks_ready)
    const bDone=Boolean(br?.artist_received&&br?.drinks_ready)
    if(aDone!==bDone)return aDone?1:-1
    if((a.spots_checked_in>0)!==(b.spots_checked_in>0))return a.spots_checked_in>0?-1:1
    return a.name.localeCompare(b.name,'nl')
  })

  return <section className="space-y-3 rounded-2xl border p-4">
    <div>
      <h2 className="text-xl font-black">Artiestenchecklist backstage</h2>
      <p className="text-sm text-muted-foreground">Aankomst, drank en ontvangst per artiest. De lijst wordt live bijgewerkt vanuit Inkom.</p>
    </div>

    {message&&<p role="status" data-checklist-save-unconfirmed className="rounded-xl border border-red-500/40 p-3 text-sm text-red-500">{message}</p>}
    <div data-no-translate className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
      {source!=='live'&&<p role="status">{source==='unknown'?t.unavailable:t.snapshot}</p>}
      <button type="button" disabled={refreshing} onClick={()=>void refresh()}
        className="rounded-lg border px-3 py-2 font-semibold disabled:opacity-50">{refreshing?t.busy:t.retry}</button>
    </div>
    {!sorted.length&&source!=='unknown'&&!refreshing&&<p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">Nog geen artiesten op de guestlist.</p>}

    <div className="space-y-2">{sorted.map(artist=>{
      const row=byId.get(artist.id)
      const arrival=source==='unknown'?'unknown':artist.spots_checked_in>0?'arrived':'expected'
      return <article key={artist.id} className="space-y-3 rounded-xl border p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-black">{artist.name}</h3>
            <p data-no-translate data-artist-arrival={arrival} className="text-sm text-muted-foreground">{t[arrival]}</p>
          </div>
          <span data-no-translate className={'rounded-full border px-2 py-1 text-xs font-black uppercase '+(arrival==='arrived'?'border-emerald-500/50 text-emerald-600':'')}>{t[arrival==='arrived'?'present':arrival==='expected'?'waiting':'unchecked']}</span>
        </div>

        {!row?<p data-no-translate className="text-sm text-muted-foreground">{t.missing}</p>:<>
        <div className="rounded-lg border p-3">
          <p className="text-xs font-black uppercase tracking-wide text-muted-foreground">Drank / hospitality</p>
          <p className="mt-1 whitespace-pre-wrap text-sm">{row.drinks||'Geen drankinfo ingegeven.'}</p>
          {row.hospitality_notes&&<p className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground">{row.hospitality_notes}</p>}
        </div>

        <div className="grid gap-2 sm:grid-cols-2">
          <label className="flex items-center gap-3 rounded-lg border p-3 font-semibold">
            <input type="checkbox" checked={row.drinks_ready} data-backstage-flag="drinks" disabled={pending||refreshing||source==='unknown'} onChange={e=>void toggle(row,'drinks',e.target.checked)}/>
            Drank klaar
          </label>
          <label className="flex items-center gap-3 rounded-lg border p-3 font-semibold">
            <input type="checkbox" checked={row.artist_received} data-backstage-flag="received" disabled={pending||refreshing||source==='unknown'} onChange={e=>void toggle(row,'received',e.target.checked)}/>
            Artiest ontvangen
          </label>
        </div>

        {canManageHospitality&&<details className="rounded-lg border p-3">
          <summary className="cursor-pointer text-sm font-semibold">Hospitality aanpassen</summary>
          <form action={setArtistHospitality} className="mt-3 grid gap-2">
            <input type="hidden" name="entry_id" value={artist.id}/>
            <HospitalityField id={artist.id+'-drinks'} name="drinks" label={hospitalityFields[locale][0]}
              help={hospitalityFields[locale][1]} confirmed={row.drinks}/>
            <HospitalityField id={artist.id+'-notes'} name="hospitality_notes" label={hospitalityFields[locale][2]}
              help={hospitalityFields[locale][3]} confirmed={row.hospitality_notes}/>
            <button className="rounded-lg border px-3 py-2 font-bold">HOSPITALITY OPSLAAN</button>
          </form>
        </details>}
        </>}
      </article>
    })}</div>
  </section>
}
