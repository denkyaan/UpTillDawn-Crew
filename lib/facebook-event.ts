import {withRequestDeadline} from './request-deadline.ts'

export type FacebookEventInfo = {sourceUrl:string;name:string|null;venue:string|null;address:string|null;startAt:string|null;endAt:string|null;imageUrl:string|null}
const htmlEntities:Record<string,string>={"&amp;":"&","&quot;":'"',"&#39;":"'","&lt;":"<","&gt;":">"}
function decodeHtml(value:string){
 // Decode the original references once, not entity-looking text in their replacements.
 return value.replace(/&(?:amp|quot|#39|lt|gt);/g,entity=>htmlEntities[entity])
}
function escapeRegex(value:string){return value.replace(/[.*+?^$()|[\]\\]/g,"\\$&")}
function meta(html:string,key:string){
 const keyName=key.toLowerCase()
 for(const tag of html.matchAll(/<meta\b(?:[^"'<>]|"[^"]*"|'[^']*')*>/gi)){
  let property:string|undefined,name:string|undefined,content:string|undefined
  for(const field of tag[0].matchAll(/\s+([a-z][\w:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/gi)){
   const value=field[2]??field[3]??field[4]
   switch(field[1].toLowerCase()){
    case 'property': property??=value;break
    case 'name': name??=value;break
    case 'content': content??=value;break
   }
  }
  if((property?.toLowerCase()===keyName||name?.toLowerCase()===keyName)&&content?.trim())return decodeHtml(content.trim())
 }
 return null
}
function iso(value:unknown):string|null{
 if(typeof value==="number"&&Number.isSafeInteger(value)){
  const timestamp=new Date(value<10_000_000_000?value*1000:value)
  const year=timestamp.getUTCFullYear()
  return year>=1&&year<=9999?timestamp.toISOString():null
 }
 if(typeof value!=="string")return null
 const text=value.trim()
 if(/^\d{10,13}$/.test(text))return iso(Number(text))
 const match=/^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,6})?)?(?:Z|[+-](?:(?:0\d|1[0-3]):?[0-5]\d|14:?00))$/i.exec(text)
 if(!match||match[1].startsWith('0000-'))return null
 const localDay=new Date(match[1]+'T00:00:00Z'),instant=new Date(text)
 if(!Number.isFinite(localDay.valueOf())||localDay.toISOString().slice(0,10)!==match[1])return null
 const year=instant.getUTCFullYear()
 return year>=1&&year<=9999?instant.toISOString():null
}
function findEvent(node:unknown):Record<string,unknown>|null{if(!node)return null;if(Array.isArray(node)){for(const item of node){const found=findEvent(item);if(found)return found}return null}if(typeof node!=="object")return null;const record=node as Record<string,unknown>;const type=record["@type"];if(type==="Event"||(Array.isArray(type)&&type.includes("Event")))return record;for(const value of Object.values(record)){const found=findEvent(value);if(found)return found}return null}
function locationParts(value:unknown){if(!value||typeof value!=="object")return {venue:null as string|null,address:null as string|null};const location=value as Record<string,unknown>;const venue=typeof location.name==="string"?location.name.trim()||null:null;const raw=location.address;if(typeof raw==="string")return {venue,address:raw.trim()||null};if(raw&&typeof raw==="object"){const a=raw as Record<string,unknown>;const parts=[a.streetAddress,a.postalCode,a.addressLocality,a.addressRegion,a.addressCountry].filter((item):item is string=>typeof item==="string").map(item=>item.trim()).filter(Boolean);return {venue,address:parts.join(", ")||null}}return {venue,address:null}}
function structuredImage(value:unknown){
 for(const entry of Array.isArray(value)?value:[value]){
  const raw=entry&&typeof entry==="object"?(entry as Record<string,unknown>).url:entry
  const image=safeImageUrl(typeof raw==="string"?raw.trim():null)
  if(image)return image
 }
 return null
}
function safeImageUrl(value:string|null){if(!value)return null;try{const url=new URL(value);return url.protocol==='https:'?url.toString():null}catch{return null}}
function timestampFromHtml(html:string,keys:string[],after:string|null=null){
 for(const key of keys){
  const escaped=escapeRegex(key)
  const match=html.match(new RegExp(String.raw`["']${escaped}["']\s*:\s*(?:(["'])(\d{10,13})\1|(\d{10,13})(?![\d.eE]))`,'i'))
  const raw=match?.[2]??match?.[3]
  if(raw){const parsed=iso(raw);if(parsed&&(!after||parsed>after))return parsed}
 }
 return null
}
export function isFacebookEventUrl(raw:string){try{const url=new URL(raw);const host=url.hostname.toLowerCase();const facebook=host==="facebook.com"||host.endsWith(".facebook.com")||host==="fb.me";return url.protocol==="https:"&&facebook&&(url.pathname.includes("/events/")||host==="fb.me")}catch{return false}}
async function facebookFetch(raw:string,signal:AbortSignal){let current=new URL(raw);for(let redirectCount=0;redirectCount<=5;redirectCount++){signal.throwIfAborted();if(!isFacebookEventUrl(current.toString()))throw new Error("Facebook-redirect werd om veiligheidsredenen geweigerd.");const response=await fetch(current.toString(),{redirect:"manual",cache:"no-store",signal,headers:{"User-Agent":"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140 Safari/537.36","Accept":"text/html,application/xhtml+xml","Accept-Language":"nl-BE,nl;q=0.9,en;q=0.8"}});signal.throwIfAborted();if(response.status>=300&&response.status<400){const location=response.headers.get("location");if(!location)throw new Error("Facebook-evenement kon niet worden geopend.");current=new URL(location,current);continue}return response}throw new Error("Facebook-evenement bevat te veel redirects.")}
async function readLimitedText(response:Response,signal:AbortSignal,maxBytes=4_000_000){
 if(!response.body)return ""
 const reader=response.body.getReader()
 const decoder=new TextDecoder()
 const discard=()=>{void reader.cancel().catch(()=>{})}
 signal.addEventListener('abort',discard,{once:true})
 let size=0,text=""
 try{
  while(true){
   signal.throwIfAborted()
   const {done,value}=await reader.read()
   signal.throwIfAborted()
   if(done)break
   size+=value.byteLength
   if(size>maxBytes){discard();throw new Error("Facebook-evenement is te groot om veilig te verwerken.")}
   text+=decoder.decode(value,{stream:true})
  }
  return text+decoder.decode()
 }finally{
  signal.removeEventListener('abort',discard)
  reader.releaseLock()
 }
}
function parseStructuredEvent(text:string):unknown{
 // Decode field values after parsing so an entity cannot become a JSON delimiter.
 try{return JSON.parse(text,(_key,value)=>typeof value==="string"?decodeHtml(value):value)}
 catch{return JSON.parse(decodeHtml(text))}
}
export async function fetchFacebookEventInfo(raw:string,signal?:AbortSignal):Promise<FacebookEventInfo>{
 if(!isFacebookEventUrl(raw))throw new Error("Gebruik een geldige openbare Facebook-evenementlink.")
 return withRequestDeadline(8_000,async attempt=>{
 const url=new URL(raw);const response=await facebookFetch(url.toString(),attempt);if(!response.ok)throw new Error("Facebook-evenement kon niet worden geopend.")
 const contentType=(response.headers.get("content-type")||"").toLowerCase();if(contentType&&!contentType.includes("text/html")&&!contentType.includes("application/xhtml+xml"))throw new Error("Facebook gaf geen geldige evenementpagina terug.")
 const html=await readLimitedText(response,attempt);attempt.throwIfAborted();let structured:Record<string,unknown>|null=null
 for(const match of html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)){try{const parsed=parseStructuredEvent(match[1]);structured=findEvent(parsed);if(structured)break}catch{}}
 const loc=locationParts(structured?.location)
 const cleanTitle=(value:string|null)=>value?.replace(/\s*\|\s*Facebook\s*$/i,"").trim()||null
 const name=cleanTitle(typeof structured?.name==="string"?structured.name:null)||cleanTitle(meta(html,"og:title"))
 const startAt=iso(structured?.startDate)||timestampFromHtml(html,["event_start_timestamp","start_timestamp","startTimestamp","start_time"])
 const structuredEnd=iso(structured?.endDate)
 const endAt=structuredEnd&&(!startAt||structuredEnd>startAt)?structuredEnd:
  timestampFromHtml(html,["event_end_timestamp","end_timestamp","endTimestamp","end_time"],startAt)
 const imageUrl=structuredImage(structured?.image)??safeImageUrl(meta(html,"og:image"))
 const canonical=response.url||url.toString();const sourceUrl=imageUrl?`${canonical}#upt-image=${imageUrl}`:canonical
 return {sourceUrl,name,venue:loc.venue,address:loc.address,startAt,endAt,imageUrl}
 },signal)
}
