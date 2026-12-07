import type {CheckoutScope} from './register-checkout-intent.ts'

export type OperatorPhotoScope=CheckoutScope&{tileId:string}
const scopeKeys=['station','eventId','workplaceId','workSessionId','tileId'] as const

/** Only the image bytes are delivered; the signed server verifies the exact
 * event, workplace, shift and tile again. No public image URL is accepted. */
export function staffRegisterPhotoUrl(scope:CheckoutScope,tileId:string){
 const query=new URLSearchParams(scopeKeys.map(key=>[key,key==='tileId'?tileId:scope[key]]))
 return '/api/crew/register/tile-photo?'+query.toString()
}

export function readOperatorPhoto(scope:OperatorPhotoScope,value:unknown):ArrayBuffer|null{
 if(scope.station==='tokens'||!value||typeof value!=='object'||Array.isArray(value))return null
 const photo=value as Record<string,unknown>
 if(Object.keys(photo).length!==6||!scopeKeys.every(key=>photo[key]===scope[key])||
  typeof photo.jpeg!=='string'||photo.jpeg.length<8||photo.jpeg.length>87384||
  !/^[A-Za-z0-9+/]+={0,2}$/.test(photo.jpeg))return null
 try{
  const raw=atob(photo.jpeg)
  if(raw.length<5||raw.length>65536||!raw.startsWith('\xff\xd8\xff')||!raw.endsWith('\xff\xd9'))return null
  return Uint8Array.from(raw,char=>char.charCodeAt(0)).buffer
 }catch{return null}
}
