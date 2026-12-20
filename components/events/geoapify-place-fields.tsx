"use client"

import { useEffect, useId, useMemo, useRef, useState } from "react"
import {activeUiLocale,LANGUAGE_APPLIED_EVENT,type SupportedUiLocale} from "@/lib/locale-preferences"


import {addressLookupProviderNotice,fetchAddressSuggestions,type AddressSuggestion} from "@/lib/address-suggestions"

const localCopy={
 nl:{venue:"Locatie",address:"Adres",venueSearch:"Zoek locatie",addressSearch:"Zoek adres",loading:"Locaties zoeken…",empty:"Geen locaties gevonden.",unavailable:"Online zoeken is niet beschikbaar. Vul de locatie en het adres handmatig in.",manual:"Locatie en adres kun je handmatig invullen.",maps:"Open adres in Google Maps",lookup:"Online locatie- en adressuggesties gebruiken (optioneel; kan API-verbruik veroorzaken)",latitude:"Breedtegraad (optioneel, handmatig)",longitude:"Lengtegraad (optioneel, handmatig)",hint:"Locatie en adres kun je zonder API handmatig invullen. Voor GPS-check-in zijn geverifieerde coördinaten nodig; zonder coördinaten kan de GPS-afstandscontrole niet werken. Online suggesties zijn optioneel."},
 fr:{venue:"Lieu",address:"Adresse",venueSearch:"Rechercher un lieu",addressSearch:"Rechercher une adresse",loading:"Recherche de lieux…",empty:"Aucun lieu trouvé.",unavailable:"La recherche en ligne est indisponible. Saisissez le lieu et l’adresse manuellement.",manual:"Vous pouvez saisir le lieu et l’adresse manuellement.",maps:"Ouvrir l’adresse dans Google Maps",lookup:"Utiliser les suggestions de lieux et d'adresses en ligne (facultatif, peut entraîner une utilisation de l'API)",latitude:"Latitude (facultatif, saisie manuelle)",longitude:"Longitude (facultatif, saisie manuelle)",hint:"Vous pouvez saisir le lieu et l'adresse sans API. Des coordonnées vérifiées sont nécessaires au contrôle GPS à l’arrivée. La recherche en ligne reste facultative."},
 en:{venue:"Venue",address:"Address",venueSearch:"Search venues",addressSearch:"Search addresses",loading:"Searching for places…",empty:"No places found.",unavailable:"Online lookup is unavailable. Enter the venue and address manually.",manual:"You can enter the venue and address manually.",maps:"Open address in Google Maps",lookup:"Use online place and address suggestions (optional; may use API quota)",latitude:"Latitude (optional, manual)",longitude:"Longitude (optional, manual)",hint:"Enter the venue and address without an API. Verified coordinates are required for GPS check-in; without them GPS distance verification cannot work. Online lookup is optional."},
 de:{venue:"Ort",address:"Adresse",venueSearch:"Ort suchen",addressSearch:"Adresse suchen",loading:"Orte werden gesucht…",empty:"Keine Orte gefunden.",unavailable:"Die Online-Suche ist nicht verfügbar. Gib Ort und Adresse manuell ein.",manual:"Du kannst Ort und Adresse manuell eingeben.",maps:"Adresse in Google Maps öffnen",lookup:"Online-Orts- und Adressvorschläge verwenden (optional; kann API-Kontingent verbrauchen)",latitude:"Breitengrad (optional, manuell)",longitude:"Längengrad (optional, manuell)",hint:"Ort und Adresse können ohne API manuell eingegeben werden. Für die GPS-Check-in-Prüfung werden verifizierte Koordinaten benötigt. Online-Suche bleibt optional."}
} as const

type Props = {
  defaultVenue?: string | null
  defaultAddress?: string | null
  defaultLatitude?: number | null
  withCoordinates?: boolean
  defaultLongitude?: number | null
}

type Field="venue"|"address"

export function GeoapifyPlaceFields({
  defaultVenue,
  defaultAddress,
  defaultLatitude,
  defaultLongitude,
  withCoordinates=true,
}:Props){
  const [locale,setLocale]=useState<SupportedUiLocale>("nl")
  const t=localCopy[locale]
  const fieldId=useId()
  const venueId=`${fieldId}-venue`
  const addressId=`${fieldId}-address`
  const venueListId=`${fieldId}-venue-list`
  const addressListId=`${fieldId}-address-list`
  const blurTimer=useRef<number|undefined>(undefined)
  const lookup=useRef<AbortController|null>(null)
  const resumeOnRefocus=useRef(false)
  const typedFields=useRef(new Set<Field>())
  useEffect(()=>()=>window.clearTimeout(blurTimer.current),[])
  const [venue,setVenue]=useState(defaultVenue||"")
  const [address,setAddress]=useState(defaultAddress||"")
  const [latitude,setLatitude]=useState(defaultLatitude?.toString()||"")
  const [longitude,setLongitude]=useState(defaultLongitude?.toString()||"")
  const [focused,setFocused]=useState<Field|null>(null)
  const [suggestions,setSuggestions]=useState<AddressSuggestion[]>([])
  const [activeIndex,setActiveIndex]=useState(-1)
  const [loading,setLoading]=useState(false)
  const [onlineLookup,setOnlineLookup]=useState(false)
  const [edited,setEdited]=useState(false)
  const [lookupUnavailable,setLookupUnavailable]=useState(false)
  const [error,setError]=useState(false)
  const [retry,setRetry]=useState(0)
  const [lookupDone,setLookupDone]=useState(false)

  useEffect(()=>{
    const sync=()=>{
      const next=activeUiLocale()
      if(next===locale)return
      lookup.current?.abort()
      setSuggestions([]);setActiveIndex(-1);setLoading(false);setError(false);setLookupDone(false)
      setLocale(next)
    }
    sync()
    window.addEventListener(LANGUAGE_APPLIED_EVENT,sync)
    return()=>window.removeEventListener(LANGUAGE_APPLIED_EVENT,sync)
  },[locale])
  const retryId=fieldId+"-retry"
  const tryAgain={nl:"Zoeken opnieuw proberen",fr:"Relancer la recherche",en:"Retry lookup",de:"Suche erneut versuchen"}[locale]

  const query=focused==="venue"?venue:focused==="address"?address:""
  const mapsUri=useMemo(()=>{
    if(!withCoordinates||!latitude||!longitude)return ""
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${latitude},${longitude}`)}`
  },[withCoordinates,latitude,longitude])

  useEffect(()=>{
    // Manual fields are the free/offline default; lookup is explicit opt-in.
    if(!onlineLookup||!focused||!edited||query.trim().length<2||query.trim().length>200)return
    const controller=new AbortController()
    lookup.current=controller
    const timer=window.setTimeout(async()=>{
      if(controller.signal.aborted)return
      setLookupDone(false);setSuggestions([]);setActiveIndex(-1);setError(false)
      if(!navigator.onLine){lookup.current=null;setError(true);setLoading(false);return}
      setLoading(true)
      const result=await fetchAddressSuggestions(query.trim(),locale,controller.signal)
      if(controller.signal.aborted)return
      lookup.current=null;setLoading(false)
      if(result.kind==='unconfigured'){
        setOnlineLookup(false);setLookupUnavailable(true);return
      }
      if(result.kind==='unavailable'){setError(true);return}
      setSuggestions(result.suggestions);setLookupDone(true)
    },300)
    return()=>{window.clearTimeout(timer);controller.abort();if(lookup.current===controller)lookup.current=null}
  },[focused,query,onlineLookup,edited,locale,retry])

  useEffect(()=>{
    if(!focused||!suggestions[activeIndex])return
    const listId=focused==="venue"?venueListId:addressListId
    document.getElementById(listId+"-"+activeIndex)?.scrollIntoView({block:"nearest"})
  },[activeIndex,addressListId,focused,suggestions,venueListId])

  const clearLink=()=>{
    setLatitude("")
    setLongitude("")
  }

  const focusField=(field:Field)=>{
    window.clearTimeout(blurTimer.current)
    const resume=resumeOnRefocus.current
    resumeOnRefocus.current=false
    if(focused===field){if(resume)setRetry(n=>n+1);return}
    setFocused(field)
    setEdited(onlineLookup&&typedFields.current.has(field))
    setLookupDone(false)
    setLoading(false)
    setSuggestions([])
    setActiveIndex(-1)
    setError(false)
  }

  const editField=(field:Field,value:string)=>{
    lookup.current?.abort()
    typedFields.current.delete(field)
    typedFields.current.add(field)
    if(field==="venue")setVenue(value)
    else setAddress(value)
    if(field==="address"||!address.trim())clearLink()
    setFocused(field)
    setEdited(true)
    setLookupDone(false)
    setActiveIndex(-1)
    setError(false)
    setSuggestions([])
    setLoading(false)
  }

  const blurField=(event:React.FocusEvent<HTMLElement>)=>{
    window.clearTimeout(blurTimer.current)
    if(event.relatedTarget?.id===retryId)return
    // Keep an already rendered option tappable, but cancel any pending
    // external lookup as soon as the user actually leaves the input.
    if(lookup.current&&!lookup.current.signal.aborted){
      resumeOnRefocus.current=true
      lookup.current.abort()
      setLoading(false)
    }
    blurTimer.current=window.setTimeout(()=>{
      resumeOnRefocus.current=false
      setFocused(null)
      setEdited(false)
      setSuggestions([])
      setActiveIndex(-1)
      setLoading(false)
      setError(false)
    },120)
  }

  const selectSuggestion=(suggestion:AddressSuggestion)=>{
    typedFields.current.delete("address")
    if(focused==="venue"||!venue.trim()){
      typedFields.current.delete("venue")
      setVenue((suggestion.name||suggestion.addressLine1||suggestion.formatted).slice(0,200))
    }
    setAddress(suggestion.formatted.slice(0,500))
    setEdited(false)
    if(withCoordinates){
      // Area/POI suggestions are useful labels, not verified entrance pins.
      if(suggestion.resultType==="ngi-address"||suggestion.resultType==="building"){
        setLatitude(String(suggestion.latitude));setLongitude(String(suggestion.longitude))
      }else clearLink()
    }
    setSuggestions([])
    setActiveIndex(-1)
    setFocused(null)
    setError(false)
  }

  const handleKeyDown=(event:React.KeyboardEvent<HTMLInputElement>)=>{
    if(event.nativeEvent.isComposing)return
    if(event.key==="Enter"&&onlineLookup&&edited&&focused){
      // A lookup is not permission to submit the parent event form.
      // Enter is reserved for choosing an explicitly highlighted result.
      event.preventDefault()
      const chosen=suggestions[activeIndex]
      if(chosen)selectSuggestion(chosen)
      return
    }
    if(event.key==="Escape"&&onlineLookup&&edited){
      event.preventDefault()
      lookup.current?.abort()
      if(focused)typedFields.current.delete(focused)
      setEdited(false);setSuggestions([]);setActiveIndex(-1);setLoading(false);setError(false);setLookupDone(false)
      return
    }
    if(!suggestions.length)return
    if(event.key==="ArrowDown"){
      event.preventDefault()
      setActiveIndex(index=>Math.min(index+1,suggestions.length-1))
    }else if(event.key==="ArrowUp"){
      event.preventDefault()
      setActiveIndex(index=>Math.max(index-1,0))
    }
  }

  const suggestionList=(field:Field)=>{
    if(!onlineLookup||!edited||error||focused!==field||query.trim().length<2||query.trim().length>200)return null
    const listId=field==="venue"?venueListId:addressListId
    return <div id={listId} className="absolute z-30 mt-1 max-h-72 w-full overflow-y-auto rounded-xl border bg-background shadow-xl" role="listbox" tabIndex={-1}>
      {loading&&<p className="p-3 text-sm text-muted-foreground">{t.loading}</p>}
      {!loading&&suggestions.map((suggestion,index)=><button
        key={suggestion.id}
        id={listId+"-"+index}
        type="button"
        role="option"
        tabIndex={-1}
        aria-selected={activeIndex===index}
        onMouseDown={event=>event.preventDefault()}
        onClick={()=>selectSuggestion(suggestion)}
        className={`block w-full border-b p-3 text-left last:border-b-0 ${activeIndex===index?"bg-muted":""}`}
      >
        <span className="block font-semibold">{suggestion.name}</span>
        <span className="block text-xs text-muted-foreground">{suggestion.formatted}</span>
      </button>)}
      {!loading&&lookupDone&&!suggestions.length&&<p className="p-3 text-sm text-muted-foreground">{t.empty}</p>}
    </div>
  }

  const lookupRecovery=(field:Field)=>error&&onlineLookup&&focused===field&&(
    <div data-address-lookup-failed className="text-xs">
      <p role="status">{t.unavailable}</p>
      <button id={retryId} type="button" className="font-bold underline"
        onMouseDown={event=>event.preventDefault()} onBlur={blurField}
        onClick={()=>{document.getElementById(field==="venue"?venueId:addressId)?.focus();setRetry(n=>n+1)}}>{tryAgain}</button>
    </div>
  )

  return <div data-no-translate className="grid gap-3 md:grid-cols-2">
    {!lookupUnavailable&&<label className="md:col-span-2 flex items-center gap-2 text-xs">
      <input type="checkbox" checked={onlineLookup} onChange={event=>{
        lookup.current?.abort()
        const enabled=event.target.checked
        setOnlineLookup(enabled);setEdited(false);setSuggestions([]);setActiveIndex(-1);setError(false);setLoading(false);setLookupDone(false)
        const field=[...typedFields.current].at(-1)
        if(!enabled||!field)return
        const text=(field==="venue"?venue:address).trim()
        if(text.length<2||text.length>200)return
        document.getElementById(field==="venue"?venueId:addressId)?.focus()
        setFocused(field);setEdited(true)
      }}/>
      {t.lookup} <span>{addressLookupProviderNotice[locale]}</span>
    </label>}
    {lookupUnavailable&&<p role="status" className="md:col-span-2 text-xs">{t.unavailable}</p>}
    <div className="relative grid gap-1 text-sm">
      <label htmlFor={venueId}>{t.venue}</label>
      <input
        id={venueId}
        data-qa-control="event-place-venue"
        value={venue}
        onChange={event=>editField("venue",event.target.value)}
        onFocus={()=>focusField("venue")}
        onBlur={blurField}
        onKeyDown={handleKeyDown}
        maxLength={200}
        placeholder={t.venueSearch}
        autoComplete="off"
        role="combobox"
        aria-autocomplete="list"
        aria-controls={venueListId}
        aria-expanded={focused==="venue"&&suggestions.length>0}
        aria-activedescendant={focused==="venue"&&suggestions[activeIndex]?venueListId+"-"+activeIndex:undefined}
        className="rounded-lg border bg-background p-3"
      />
      {suggestionList("venue")}
      {lookupRecovery("venue")}
    </div>

    <div className="relative grid gap-1 text-sm">
      <label htmlFor={addressId}>{t.address}</label>
      <input
        id={addressId}
        data-qa-control="event-place-address"
        value={address}
        onChange={event=>editField("address",event.target.value)}
        onFocus={()=>focusField("address")}
        onBlur={blurField}
        onKeyDown={handleKeyDown}
        maxLength={500}
        placeholder={t.addressSearch}
        autoComplete="off"
        role="combobox"
        aria-autocomplete="list"
        aria-controls={addressListId}
        aria-expanded={focused==="address"&&suggestions.length>0}
        aria-activedescendant={focused==="address"&&suggestions[activeIndex]?addressListId+"-"+activeIndex:undefined}
        className="rounded-lg border bg-background p-3"
      />
      {suggestionList("address")}
      {lookupRecovery("address")}
    </div>

    <input type="hidden" name="venue" value={venue}/>
    <input type="hidden" name="address" value={address}/>
    {withCoordinates&&<><label className="grid gap-1 text-sm">{t.latitude}
      <input type="number" inputMode="decimal" step="any" min="-90" max="90" name="latitude" required={Boolean(longitude)} value={latitude} onChange={event=>setLatitude(event.target.value)} className="rounded-lg border bg-background p-3"/>
    </label>
    <label className="grid gap-1 text-sm">{t.longitude}
      <input type="number" inputMode="decimal" step="any" min="-180" max="180" name="longitude" required={Boolean(latitude)} value={longitude} onChange={event=>setLongitude(event.target.value)} className="rounded-lg border bg-background p-3"/>
    </label></>}

    <div className="md:col-span-2 flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
      <span>{withCoordinates?t.hint:t.manual}</span>
      {mapsUri&&<a href={mapsUri} target="_blank" rel="noreferrer" className="underline">{t.maps}</a>}
      {onlineLookup&&<span>
        <a href="https://ngi.be/online-resources/geosearch/" target="_blank" rel="noreferrer" className="underline">NGI / IGN Geosearch</a>
        {" · "}
        Powered by <a href="https://www.geoapify.com/" target="_blank" rel="noreferrer" className="underline">Geoapify</a>
        {" · "}
        © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer" className="underline">OpenStreetMap contributors</a>
      </span>}

    </div>
  </div>
}
