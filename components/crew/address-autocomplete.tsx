"use client"

import { useEffect,useId,useRef,useState } from "react"
import {activeUiLocale,LANGUAGE_APPLIED_EVENT,type SupportedUiLocale} from "@/lib/locale-preferences"

import {addressLookupConsumesEnter,addressLookupProviderNotice,isAddressLookupQuery,fetchAddressSuggestions,type AddressSuggestion} from "@/lib/address-suggestions"
export type {AddressSuggestion} from "@/lib/address-suggestions"

export function AddressAutocomplete({
  name,
  label,
  defaultValue,
  required=false,
  maxLength=500,
  suggestionValue="formatted",
  onSelect,
}:{
  name:string
  label?:string
  maxLength?:number
  suggestionValue?:"formatted"|"name"
  defaultValue?:string|null
  required?:boolean
  onSelect?:(suggestion:AddressSuggestion)=>void
}){
  const id=useId()
  const listId=id+"-list"
  const blurTimer=useRef<number|undefined>(undefined)
  const lookup=useRef<AbortController|null>(null)
  const resumeOnRefocus=useRef(false)
  const typedDraft=useRef(false)
  useEffect(()=>()=>window.clearTimeout(blurTimer.current),[])
  const [value,setValue]=useState(defaultValue||"")
  const [focused,setFocused]=useState(false)
  const [suggestions,setSuggestions]=useState<AddressSuggestion[]>([])
  const [onlineLookup,setOnlineLookup]=useState(false)
  const [lookupUnavailable,setLookupUnavailable]=useState(false)
  const [locale,setLocale]=useState<SupportedUiLocale>("nl")
  const [edited,setEdited]=useState(false)
  const [active,setActive]=useState(-1)
  const [loading,setLoading]=useState(false)
  const [error,setError]=useState(false)
  const [retry,setRetry]=useState(0)
  const [lookupDone,setLookupDone]=useState(false)

  useEffect(()=>{
    const sync=()=>{
      const next=activeUiLocale()
      if(next===locale)return
      lookup.current?.abort()
      setSuggestions([]);setActive(-1);setLoading(false);setError(false);setLookupDone(false)
      setLocale(next)
    }
    sync()
    window.addEventListener(LANGUAGE_APPLIED_EVENT,sync)
    return()=>window.removeEventListener(LANGUAGE_APPLIED_EVENT,sync)
  },[locale])

  useEffect(()=>{
    if(!onlineLookup||!focused||!edited||!isAddressLookupQuery(value))return
    const controller=new AbortController()
    lookup.current=controller
    const timer=window.setTimeout(async()=>{
      if(controller.signal.aborted)return
      setLookupDone(false);setSuggestions([]);setActive(-1);setError(false)
      if(!navigator.onLine){lookup.current=null;setError(true);setLoading(false);return}
      setLoading(true)
      const result=await fetchAddressSuggestions(value.trim(),locale,controller.signal)
      if(controller.signal.aborted)return
      lookup.current=null;setLoading(false)
      if(result.kind==='unconfigured'){
        setOnlineLookup(false);setLookupUnavailable(true);return
      }
      if(result.kind==='unavailable'){setError(true);return}
      setSuggestions(result.suggestions);setLookupDone(true)
    },300)
    return()=>{window.clearTimeout(timer);controller.abort();if(lookup.current===controller)lookup.current=null}
  },[focused,value,onlineLookup,locale,edited,retry])

  useEffect(()=>{
    if(!focused||!suggestions[active])return
    document.getElementById(listId+"-"+active)?.scrollIntoView({block:"nearest"})
  },[active,focused,listId,suggestions])

  const endFocus=(event:React.FocusEvent<HTMLElement>)=>{
    window.clearTimeout(blurTimer.current)
    if(event.relatedTarget?.id===id+'-retry'||event.relatedTarget?.id===id)return
    // Keep an already rendered option tappable, but cancel any pending
    // external lookup as soon as the user actually leaves the input.
    if(lookup.current&&!lookup.current.signal.aborted){
      resumeOnRefocus.current=true
      lookup.current.abort()
      setLoading(false)
    }
    blurTimer.current=window.setTimeout(()=>{
      resumeOnRefocus.current=false
      setFocused(false);setEdited(false);setSuggestions([]);setActive(-1);setLoading(false);setError(false)
    },120)
  }

  function choose(item:AddressSuggestion){
    typedDraft.current=false
    setValue((suggestionValue==="name"?(item.name||item.addressLine1||item.formatted):item.formatted).slice(0,maxLength))
    setEdited(false)
    setSuggestions([])
    setActive(-1)
    // Keep actual focus so a subsequent edit can start another lookup.
    setError(false)
    onSelect?.(item)
  }

  const words={
    nl:{fieldLabel:"Adres",venue:"Zoek locatie",opt:"Adres online opzoeken (optioneel)",placeholder:"Straat, huisnummer, postcode en gemeente",loading:"Adressen zoeken…",empty:"Geen adressen gevonden.",unavailable:"Online zoeken is niet beschikbaar. Vul het adres handmatig in."},
    fr:{fieldLabel:"Adresse",venue:"Rechercher un lieu",opt:"Rechercher une adresse en ligne (facultatif)",placeholder:"Rue, numéro, code postal et ville",loading:"Recherche d’adresses…",empty:"Aucune adresse trouvée.",unavailable:"La recherche en ligne est indisponible. Saisissez l’adresse manuellement."},
    en:{fieldLabel:"Address",venue:"Search venues",opt:"Look up address online (optional)",placeholder:"Street, number, postal code and city",loading:"Searching addresses…",empty:"No addresses found.",unavailable:"Online lookup is unavailable. Enter the address manually."},
    de:{fieldLabel:"Adresse",venue:"Ort suchen",opt:"Adresse online suchen (optional)",placeholder:"Straße, Hausnummer, Postleitzahl und Ort",loading:"Adressen werden gesucht…",empty:"Keine Adressen gefunden.",unavailable:"Die Online-Suche ist nicht verfügbar. Gib die Adresse manuell ein."}
  } as const
  const labels=words[locale]
  const tryAgain={nl:"Zoeken opnieuw proberen",fr:"Relancer la recherche",en:"Retry lookup",de:"Suche erneut versuchen"}[locale]

  return <div className="relative block"><label htmlFor={id} className="block text-sm">{label??labels.fieldLabel}</label>
    <input
      id={id}
      name={name}
      required={required}
      maxLength={maxLength}
      autoComplete="street-address"
      role="combobox"
      aria-autocomplete="list"
      aria-controls={listId}
      aria-expanded={onlineLookup&&focused&&suggestions.length>0}
      aria-activedescendant={onlineLookup&&focused&&suggestions[active]?listId+"-"+active:undefined}
      value={value}
      onFocus={()=>{
        // A delayed blur keeps touch/click selection usable. It must not
        // close a newly focused list or abort its debounced lookup.
        window.clearTimeout(blurTimer.current)
        if(resumeOnRefocus.current){resumeOnRefocus.current=false;setRetry(n=>n+1)}
        if(!focused&&onlineLookup&&typedDraft.current){setEdited(true);setLookupDone(false)}
        setFocused(true)
      }}
      onBlur={endFocus}
      onChange={e=>{
        lookup.current?.abort()
        typedDraft.current=true
        const next=e.target.value
        setValue(next);setEdited(true);setLookupDone(false);setActive(-1);setError(false);setSuggestions([]);setLoading(false)
      }}
      onKeyDown={e=>{
        if(e.nativeEvent.isComposing)return
        if(e.key==="Enter"&&onlineLookup&&edited&&focused&&
          addressLookupConsumesEnter(value,lookupDone||error,suggestions.length>0)){
          e.preventDefault()
          const chosen=suggestions[active]
          if(chosen)choose(chosen)
          return
        }
        if(e.key==="Escape"&&onlineLookup&&edited){
          e.preventDefault()
          lookup.current?.abort()
          typedDraft.current=false
          setEdited(false);setSuggestions([]);setActive(-1);setLoading(false);setError(false);setLookupDone(false)
          return
        }
        if(!suggestions.length)return
        if(e.key==="ArrowDown"){e.preventDefault();setActive(i=>Math.min(i+1,suggestions.length-1))}
        else if(e.key==="ArrowUp"){e.preventDefault();setActive(i=>Math.max(i-1,0))}
      }}
      placeholder={suggestionValue==="name"?labels.venue:labels.placeholder}
      className="mt-1 block w-full rounded-xl border bg-background p-3"
    />
    {!lookupUnavailable&&<label className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground"><input type="checkbox" checked={onlineLookup} onChange={event=>{
      lookup.current?.abort()
      const enabled=event.target.checked
      setOnlineLookup(enabled);setSuggestions([]);setActive(-1);setError(false);setLoading(false);setLookupDone(false)
      const queryTyped=enabled&&typedDraft.current&&value.trim().length>=2&&value.trim().length<=200
      setEdited(queryTyped)
      if(queryTyped){document.getElementById(id)?.focus();setFocused(true)}
    }}/> {labels.opt} <span>{addressLookupProviderNotice[locale]}</span></label>}
    {lookupUnavailable&&<p role="status" className="mt-1 text-xs text-muted-foreground">{labels.unavailable}</p>}
    {onlineLookup&&focused&&edited&&value.trim().length>=2&&value.trim().length<=200&&!error&&<div id={listId} role="listbox" tabIndex={-1} className="absolute z-40 mt-1 max-h-72 w-full overflow-y-auto rounded-xl border bg-background shadow-xl">
      {loading&&<p className="p-3 text-sm text-muted-foreground">{labels.loading}</p>}
      {!loading&&suggestions.map((item,index)=><button
        key={item.id}
        id={listId+"-"+index}
        type="button"
        role="option"
        tabIndex={-1}
        aria-selected={active===index}
        onMouseDown={e=>e.preventDefault()}
        onClick={()=>choose(item)}
        className={"block w-full border-b p-3 text-left last:border-b-0 "+(active===index?"bg-muted":"")}
      >
        <span className="block font-semibold">{item.addressLine1||item.name}</span>
        <span className="block text-xs text-muted-foreground">{item.formatted}</span>
      </button>)}
      {!loading&&lookupDone&&!suggestions.length&&<p className="p-3 text-sm text-muted-foreground">{labels.empty}</p>}
    </div>}
    {error&&onlineLookup&&<div data-address-lookup-failed className="mt-1 text-xs">
      <p role="status">{labels.unavailable}</p>
      <button id={id+'-retry'} type="button" className="font-bold underline" onBlur={endFocus}
        onMouseDown={event=>event.preventDefault()}
        onClick={()=>{document.getElementById(id)?.focus();setRetry(n=>n+1)}}>{tryAgain}</button>
    </div>}
  </div>
}
