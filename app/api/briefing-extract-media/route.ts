import {briefingEmbeddedImageMime} from "@/lib/briefing-embedded-image"
import {briefingAccessUnavailable,readBriefingAccess} from '@/lib/briefing-session'
import { inflateRawSync } from 'node:zlib'
import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/crew-server'
import { validateUploadSecurity } from '@/lib/upload-security'
import {withRequestDeadline} from '@/lib/request-deadline'
import {briefingMediaError,briefingUploadInterrupted,readBriefingUpload} from '@/lib/briefing-upload-form'

export const runtime = 'nodejs'
const MAX_FILE_SIZE = 20 * 1024 * 1024
const MAX_IMAGES = 5
const MAX_IMAGE_BYTES = 10 * 1024 * 1024
const MAX_TOTAL_IMAGE_BYTES = 20 * 1024 * 1024
const MAX_ZIP_ENTRIES = 5000
const OFFICE_TYPES = new Map([
 ['application/vnd.openxmlformats-officedocument.wordprocessingml.document','word/media/'],
 ['application/vnd.openxmlformats-officedocument.presentationml.presentation','ppt/media/'],
 ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','xl/media/'],
])
const IMAGE_TYPES:Record<string,string>={jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp'}

type ZipEntry={name:string;method:number;compressedSize:number;uncompressedSize:number;localOffset:number}
function u16(buffer:Buffer,offset:number){return buffer.readUInt16LE(offset)}
function u32(buffer:Buffer,offset:number){return buffer.readUInt32LE(offset)}
function zipEntries(buffer:Buffer){
 const entries:ZipEntry[]=[];let eocd=-1
 for(let i=buffer.length-22;i>=Math.max(0,buffer.length-65557);i--){if(u32(buffer,i)===0x06054b50){eocd=i;break}}
 if(eocd<0)throw new Error('ZIP directory ontbreekt.')
 const count=u16(buffer,eocd+10),centralOffset=u32(buffer,eocd+16)
 if(count>MAX_ZIP_ENTRIES)throw new Error('ZIP bevat te veel onderdelen.')
 if(centralOffset>=buffer.length)throw new Error('Ongeldige ZIP directory.')
 let offset=centralOffset
 for(let index=0;index<count;index++){
  if(offset+46>buffer.length||u32(buffer,offset)!==0x02014b50)throw new Error('Ongeldige ZIP directory.')
  const method=u16(buffer,offset+10),compressedSize=u32(buffer,offset+20),uncompressedSize=u32(buffer,offset+24),nameLength=u16(buffer,offset+28),extraLength=u16(buffer,offset+30),commentLength=u16(buffer,offset+32),localOffset=u32(buffer,offset+42)
  const next=offset+46+nameLength+extraLength+commentLength
  if(next>buffer.length)throw new Error('Ongeldige ZIP directory.')
  const name=buffer.subarray(offset+46,offset+46+nameLength).toString('utf8');entries.push({name,method,compressedSize,uncompressedSize,localOffset});offset=next
 }
 return entries
}
function extract(buffer:Buffer,entry:ZipEntry){
 if(entry.uncompressedSize>MAX_IMAGE_BYTES)throw new Error('ZIP entry is te groot.')
 const offset=entry.localOffset;if(offset+30>buffer.length||u32(buffer,offset)!==0x04034b50)throw new Error('Ongeldige ZIP entry.')
 const nameLength=u16(buffer,offset+26),extraLength=u16(buffer,offset+28),start=offset+30+nameLength+extraLength,end=start+entry.compressedSize;if(start>buffer.length||end>buffer.length)throw new Error('Onvolledige ZIP entry.')
 const compressed=buffer.subarray(start,end)
 const output=entry.method===0
  ? Buffer.from(compressed)
  : entry.method===8
    ? inflateRawSync(compressed,{maxOutputLength:Math.min(MAX_IMAGE_BYTES,entry.uncompressedSize)+1})
    : null
 if(!output||output.length!==entry.uncompressedSize||output.length>MAX_IMAGE_BYTES)throw new Error('Ongeldige ZIP entry.');return output
}
function safeName(name:string,index:number){const raw=name.split('/').pop()||`afbeelding-${index+1}`;return raw.replace(/[^a-zA-Z0-9._-]/g,'_').slice(-120)}

export async function POST(request:Request){
 try{
  const {supabase,account}=await withRequestDeadline(4500,async signal=>{
   const supabase=await createClient()
   signal.throwIfAborted()
   return {supabase,account:await supabase.auth.getUser()}
  },request.signal)
  const {data:{user},error}=account
  if(error&&(error.status??0)>=500)throw error
  if(!user)return NextResponse.json({error:'Niet ingelogd.'},{status:401})
  const access=await readBriefingAccess(user.id,()=>supabase.rpc('upt_current_session_context'),request.signal)
  if(access==='unavailable')return NextResponse.json({error:briefingAccessUnavailable},{status:503,headers:{'Cache-Control':'private, no-store'}})
  if(access!=='allowed')return NextResponse.json({error:'Geen toegang.'},{status:403})
 }catch{return NextResponse.json({error:briefingAccessUnavailable},{status:503,headers:{'Cache-Control':'private, no-store'}})}
 let form:FormData
 try{form=await readBriefingUpload(request,MAX_FILE_SIZE+131072)}
 catch(error){
  const interrupted=briefingUploadInterrupted(request,error)
  if(interrupted)return NextResponse.json(interrupted,{status:408,headers:{'Cache-Control':'private, no-store'}})
  return NextResponse.json(briefingMediaError(request,'form'),{
  status:error instanceof Error&&error.message==='too_large'?413:400
 })}
 const files=form.getAll('file')
 if(files.length>1)return NextResponse.json(briefingMediaError(request,'multiple'),{status:400})
 const [file]=files;if(!(file instanceof File))return NextResponse.json(briefingMediaError(request,'missing'),{status:400})
 const prefix=OFFICE_TYPES.get(file.type);if(!prefix)return NextResponse.json({images:[]})
 if(file.size<=0||file.size>MAX_FILE_SIZE)return NextResponse.json(briefingMediaError(request,'size'),{status:400})
 try{await validateUploadSecurity(file)}catch{return NextResponse.json(briefingMediaError(request,'format'),{status:400})}
 try{
  const bytes=await withRequestDeadline(6000,()=>file.arrayBuffer(),request.signal)
  request.signal.throwIfAborted()
  const buffer=Buffer.from(bytes),entries=zipEntries(buffer).filter(entry=>entry.name.startsWith(prefix)&&!entry.name.endsWith('/')),images:Array<{name:string;mimeType:string;base64:string}>=[];let total=0
  for(const entry of entries){
   if(images.length>=MAX_IMAGES)break
   const ext=entry.name.split('.').pop()?.toLowerCase()||''
   if(!Object.hasOwn(IMAGE_TYPES,ext)||entry.uncompressedSize===0||entry.uncompressedSize>MAX_IMAGE_BYTES||
      total+entry.uncompressedSize>MAX_TOTAL_IMAGE_BYTES)continue
   const bytes=extract(buffer,entry)
   total+=bytes.length
   const mimeType=briefingEmbeddedImageMime(entry.name,bytes)
   if(!mimeType)continue
   images.push({name:safeName(entry.name,images.length),mimeType,base64:bytes.toString('base64')})
  }
  return NextResponse.json({images})
 }catch(error){
  const interrupted=briefingUploadInterrupted(request,error)
  if(interrupted)return NextResponse.json(interrupted,{status:408,headers:{'Cache-Control':'private, no-store'}})
  return NextResponse.json(briefingMediaError(request,'read'),{status:422})
 }
}
