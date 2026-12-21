import type {SupportedUiLocale} from './locale-preferences'
import {withRequestDeadline} from './request-deadline.ts'
import {readStrictJson} from './strict-json-body.ts'

export const addressLookupProviderNotice={
 nl:'(zoektekst naar NGI/IGN of Geoapify)',
 fr:'(recherche envoyée à l’IGN/NGI ou à Geoapify)',
 en:'(search text sent to NGI/IGN or Geoapify)',
 de:'(Suchtext an NGI/IGN oder Geoapify)',
} as const

export function isAddressLookupQuery(value:string):boolean{
 const length=value.trim().length
 return length>=2&&length<=200
}

/** While a search can still return choices, Enter stays in the picker.
 * A known empty/unavailable result must leave the parent form usable. */
export function addressLookupConsumesEnter(query:string,settled:boolean,hasSuggestions:boolean):boolean{
 return isAddressLookupQuery(query)&&(!settled||hasSuggestions)
}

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

/** One bounded same-origin read per explicit opt-in search, including
 * decoding the body. An invalid reply isn't evidence of an empty result. */
export async function fetchAddressSuggestions(query:string,lang:SupportedUiLocale,signal:AbortSignal):Promise<Result>{
 try{
  return await withRequestDeadline(10_000,async requestSignal=>{
   const path='/api/geocode/autocomplete?'+new URLSearchParams({q:query,lang})
   const response=await fetch(path,{signal:requestSignal,cache:'no-store',headers:{Accept:'application/json'}})
   if(requestSignal.aborted)return {kind:'unavailable'}
   const payload=await readStrictJson(response,64*1024,{signal:requestSignal,timeoutMs:10_000})
   if(response.status===503&&object(payload)&&payload.code==='lookup_unconfigured')return {kind:'unconfigured'}
   const suggestions=response.ok?validate(payload):null
   return suggestions?{kind:'found',suggestions}:{kind:'unavailable'}
  },signal)
 }catch{return {kind:'unavailable'}}
}
