import type {AddressSuggestion} from './address-suggestions.ts'

const record=(value:unknown):Record<string,unknown>|null=>
 value!==null&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:null
const text=(value:unknown)=>typeof value==='string'&&value.trim()?value:''
export const unavailableGeoapifySuggestions='Locaties konden niet worden opgezocht.'

export function normalizeGeoapifyRow(value:unknown,index:number):AddressSuggestion|null{
 const row=record(value)
 if(!row)return null
 const {lat,lon}=row
 if(typeof lat!=='number'||typeof lon!=='number'||!Number.isFinite(lat)||!Number.isFinite(lon)||
  lat < -90||lat > 90||lon < -180||lon > 180)return null
 const line1=text(row.address_line1),line2=text(row.address_line2),name=text(row.name)
 const formatted=text(row.formatted)||[line1,line2].filter(Boolean).join(', ')
 if(!formatted)return null
 const country=text(row.country_code)
 return {
  id:text(row.place_id).trim()||lat+':'+lon+':'+index,
  name:name||line1||formatted,
  formatted,addressLine1:line1||name||formatted,addressLine2:line2,
  latitude:lat,longitude:lon,
  resultType:text(row.result_type)||'unknown',
  streetAddress:[text(row.street),text(row.housenumber)].filter(Boolean).join(' ').trim()||line1,
  postalCode:text(row.postcode),city:text(row.city)||text(row.town)||text(row.village),
  countryCode:/^[a-z]{2}$/i.test(country)?country.toUpperCase():'',
 }
}

/** Only an explicit empty results list proves there were no suggestions. */
export function parseGeoapifySuggestions(payload:unknown,limit:number):AddressSuggestion[]|null{
 const rows=record(payload)?.results
 if(!Array.isArray(rows)||rows.length>100)return null
 const results=new Map<string,AddressSuggestion>()
 for(const [index,row] of rows.entries()){
  const suggestion=normalizeGeoapifyRow(row,index)
  if(suggestion&&!results.has(suggestion.id))results.set(suggestion.id,suggestion)
  if(results.size===limit)break
 }
 return rows.length&&!results.size?null:[...results.values()]
}
