import {withRequestDeadline} from '../request-deadline.ts'
import {readBoundedFormData} from '../bounded-form-data.ts'

export const GUESTLIST_DOCUMENT_UNAVAILABLE='AI-documentimport is tijdelijk niet beschikbaar.'
export const GUESTLIST_DOCUMENT_UNREADABLE='Document kon niet naar tekst worden omgezet.'
export class GuestlistDocumentUnavailable extends Error{
 constructor(){super(GUESTLIST_DOCUMENT_UNAVAILABLE)}
}

export class GuestlistLocalReadUnavailable extends Error{
 constructor(){super('Het importbestand kon niet worden gelezen. Selecteer het bestand opnieuw.')}
}

/** Bound the upload stream before parsing or writing any rows. */
export async function readGuestlistUpload(request:Request,maxBytes:number):Promise<FormData>{
 try{
  return await withRequestDeadline(14_000,signal=>readBoundedFormData(request,maxBytes,false,signal),request.signal)
 }catch(error){
  if(request.signal.aborted||error instanceof DOMException&&error.name==='TimeoutError')throw new GuestlistLocalReadUnavailable()
  throw error
 }
}

/** Bound local File reads without confusing these failures with the AI provider. */
export async function readGuestlistLocal<T>(read:()=>Promise<T>,parent?:AbortSignal):Promise<T>{
 try{return await withRequestDeadline(6000,read,parent)}
 catch{throw new GuestlistLocalReadUnavailable()}
}

/** CSV and text use UTF-8 so an undecodable byte cannot change an attendee name. */
export async function readGuestlistDelimitedText(file:File,signal:AbortSignal){
 const bytes=await readGuestlistLocal(()=>file.arrayBuffer(),signal)
 try{return new TextDecoder('utf-8',{fatal:true}).decode(bytes)}
 catch{throw new Error('Sla het CSV- of tekstbestand op als UTF-8 en probeer opnieuw.')}
}

export async function withGuestlistDocumentDeadline<T>(
 run:(signal:AbortSignal)=>Promise<T>,signal?:AbortSignal,budget=12_000,
):Promise<T>{
 return withRequestDeadline(budget,run,signal).catch(error=>{
  if(error instanceof DOMException&&(error.name==='AbortError'||error.name==='TimeoutError'))throw new GuestlistDocumentUnavailable()
  throw error
 })
}

export async function requestGuestlistDocumentProvider<T>(request:()=>Promise<T>):Promise<T>{
 try{return await request()}catch{throw new GuestlistDocumentUnavailable()}
}

/** Cope with unavailable or malformed conversion output before model use. */
export function readGuestlistDocumentText(converted:unknown):string|null{
 const result=Array.isArray(converted)?converted[0]:converted
 if(!result||typeof result!=='object'||!('format' in result)||(result.format!=='markdown'&&result.format!=='text')||
  !('data' in result)||typeof result.data!=='string'||!result.data.trim())return null
 return result.data.slice(0,120_000)
}
