import type {AddressSuggestion} from '../../../lib/address-suggestions.ts'
import {readBoundedUpstreamJson} from './native-bounded-upstream.ts'

const endpoint='https://geosearch.ngi.be/suggestions'
const record=(x:unknown):Record<string,unknown>|null=>
 x!==null&&typeof x==='object'&&!Array.isArray(x)?x as Record<string,unknown>:null
const text=(x:unknown,max:number):string=>
 typeof x==='string'&&x.trim().length<=max&&!/[\x00-\x1f\x7f]/.test(x)?x.trim():''

function suggestion(value:unknown):AddressSuggestion|null{
 const r=record(value),geo=record(r?.geometry)
 if(!r||geo?.type!=='Point'||!Array.isArray(geo.coordinates)||geo.coordinates.length!==2)return null
 const [longitude,latitude]=geo.coordinates
 // Reject swapped/non-Belgian coordinates rather than silently save a bad pin.
 if(!Number.isFinite(longitude)||!Number.isFinite(latitude)||longitude<2.4||longitude>6.5||latitude<49.4||latitude>51.6)return null
 const formatted=text(r.fullName,500)
 const kinds=['addressId','featureId','streetId','municipalityId'] as const
 const kind=kinds.find(key=>text(r[key],240))
 if(!formatted||!kind)return null
 const key=text(r[kind],240)
 const locality=formatted.match(/(?:^|,\s*)(\d{4})\s+([^,]+)$/)
 const line=locality?formatted.slice(0,locality.index).trim():formatted
 const postalCode=locality?.[1]??''
 const city=locality?.[2]?.trim()??''
 const resultType={addressId:'ngi-address',featureId:'ngi-place',streetId:'ngi-street',municipalityId:'ngi-municipality'}[kind]
 // A station, street or municipality may have a centroid, not a house number.
 // Do not put an incomplete street or point-of-interest into a billing address.
 const streetAddress=kind==='addressId'&&locality?line:''
 return {id:'ngi:'+kind+':'+key,formatted,name:line||city||formatted,addressLine1:line||city||formatted,
  addressLine2:postalCode?postalCode+' '+city:'',latitude,longitude,resultType,streetAddress,postalCode,city,countryCode:'BE'}
}

/** Call the documented NGI service without forwarding app cookies or identity.
 * The caller must enforce existing sign-in, approval and rate controls first. */
export async function searchBelgianAddresses(query:string,signal:AbortSignal){
 if(query.length<3)return []
 if(query.length>200)throw Error('invalid_belgian_lookup_length')
 const url=new URL(endpoint)
 url.search=new URLSearchParams({q:query,projection:'4326',count:'6',fullGeometries:'false'}).toString()
 // Workers does not accept redirect:'error' under all compatibility profiles.
 // Check non-2xx ourselves so the address query never goes to a redirect target.
 const response=await fetch(url,{headers:{Accept:'application/json'},cache:'no-store',redirect:'manual',
  signal:AbortSignal.any([signal,AbortSignal.timeout(7000)])})
 if(!response.ok)throw Error('belgian_lookup_failed')
 const data=await readBoundedUpstreamJson(response,64*1024,signal)
 if(!Array.isArray(data)||data.length>6)throw Error('invalid_belgian_lookup_response')
 const found=new Map<string,AddressSuggestion>(),conflicting=new Set<string>()
 for(const raw of data){
  const parsed=suggestion(raw)
  if(!parsed||conflicting.has(parsed.id))continue
  const previous=found.get(parsed.id)
  if(!previous)found.set(parsed.id,parsed)
  else if(previous.formatted!==parsed.formatted||previous.latitude!==parsed.latitude||
   previous.longitude!==parsed.longitude){
   // A selected address supplies both the text and the map pin. Neither is
   // safe to autofill from a disputed identity; preserve other suggestions.
   found.delete(parsed.id)
   conflicting.add(parsed.id)
  }
 }
 if(data.length&&!found.size)throw Error('invalid_belgian_lookup_results')
 return [...found.values()]
}
