import type {SupportedUiLocale} from './locale-preferences'

export const addressLookupProviderNotice={
 nl:'(zoektekst naar NGI/IGN of Geoapify)',
 fr:'(recherche envoyée à l’IGN/NGI ou à Geoapify)',
 en:'(search text sent to NGI/IGN or Geoapify)',
 de:'(Suchtext an NGI/IGN oder Geoapify)',
} as const

export type AddressSuggestion={
 id:string;name:string;formatted:string;addressLine1:string;addressLine2:string
 latitude:number;longitude:number;resultType:string
 streetAddress:string;postalCode:string;city:string;countryCode:string
}

type Result={kind:'found';suggestions:AddressSuggestion[]}|{kind:'unconfigured'}|{kind:'unavailable'}

const optionalFields=['name','addressLine1','addressLine2','resultType','streetAddress','postalCode','city','countryCode'] as const
const object=(value:unknown):value is Record<string,unknown>=>Boolean(value)&&typeof value==='object'&&!Array.isArray(value)

function validate(payload:unknown):AddressSuggestion[]|null{
 if(!object(payload)||!Array.isArray(payload.results)||payload.results.length>6)return null
 const ids=new Set<string>(),output:AddressSuggestion[]=[]
 for(const value of payload.results){
  if(!object(value))return null
  const {id,formatted,latitude,longitude}=value
  if(typeof id!=='string'||!id.trim()||ids.has(id)||typeof formatted!=='string'||!formatted.trim()||
     typeof latitude!=='number'||!Number.isFinite(latitude)||Math.abs(latitude)>90||
     typeof longitude!=='number'||!Number.isFinite(longitude)||Math.abs(longitude)>180||
     optionalFields.some(key=>value[key]!==undefined&&typeof value[key]!=='string'))return null
  const strings=Object.fromEntries(optionalFields.map(key=>[key,value[key]??''])) as Pick<AddressSuggestion,typeof optionalFields[number]>
  if(strings.countryCode&&!/^[A-Z]{2}$/.test(strings.countryCode))return null
  ids.add(id)
  output.push({id,formatted,latitude,longitude,...strings})
 }
 return output
}

/** One bounded same-origin read per explicit opt-in search. Abort while
 * reading the body too; a bad response isn't evidence of an empty result. */
export async function fetchAddressSuggestions(query:string,lang:SupportedUiLocale,signal:AbortSignal):Promise<Result>{
 const controller=new AbortController()
 const cancel=()=>controller.abort()
 if(signal.aborted)return {kind:'unavailable'}
 signal.addEventListener('abort',cancel,{once:true})
 const timeout=setTimeout(cancel,10_000)
 try{
  const path='/api/geocode/autocomplete?'+new URLSearchParams({q:query,lang})
  const response=await fetch(path,{signal:controller.signal,cache:'no-store',headers:{Accept:'application/json'}})
  const payload:unknown=await response.json()
  if(controller.signal.aborted)return {kind:'unavailable'}
  if(response.status===503&&object(payload)&&payload.code==='lookup_unconfigured')return {kind:'unconfigured'}
  const suggestions=response.ok?validate(payload):null
  return suggestions?{kind:'found',suggestions}:{kind:'unavailable'}
 }catch{return {kind:'unavailable'}}
 finally{clearTimeout(timeout);signal.removeEventListener('abort',cancel)}
}
