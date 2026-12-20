import {briefingAccessUnavailable,readBriefingAccess} from '@/lib/briefing-session'
import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/crew-server'
import { validateUploadSecurity } from '@/lib/upload-security'
import {briefingUploadInterrupted,readBriefingUpload} from '@/lib/briefing-upload-form'
import {withRequestDeadline} from '@/lib/request-deadline'
import {readStrictJson} from '@/lib/strict-json-body'
import {authRequestOrigin} from '@/lib/request-origin'

export const runtime = 'nodejs'
const MAX_FILE_SIZE = 20 * 1024 * 1024
const ALLOWED_TYPES = new Set(['application/pdf','text/plain','text/csv','application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/vnd.openxmlformats-officedocument.presentationml.presentation','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','image/jpeg','image/png','image/webp'])

function parseJsonObject(value:string){return JSON.parse(value.trim().replace(/^```json\s*/i,'').replace(/```$/i,'').trim()) as {title?:unknown;instructions?:unknown}}

export async function POST(request:Request){
 if(!authRequestOrigin(request,process.env.NEXT_PUBLIC_APP_URL))return NextResponse.json({error:'Geen toegang.'},{status:403})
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
 let formData:FormData
 try{formData=await readBriefingUpload(request,MAX_FILE_SIZE+131072)}
 catch(error){
  const interrupted=briefingUploadInterrupted(request,error)
  if(interrupted)return NextResponse.json(interrupted,{status:408,headers:{'Cache-Control':'private, no-store'}})
  return error instanceof Error&&error.message==='too_large'
   ?NextResponse.json({error:'Bestand is leeg of groter dan 20 MB.'},{status:413})
   :NextResponse.json({error:'Ongeldig briefingbestand.'},{status:400})
 }
 const file=formData.get('file')
 if(!(file instanceof File))return NextResponse.json({error:'Geen bestand ontvangen.'},{status:400})
 if(file.size<=0||file.size>MAX_FILE_SIZE)return NextResponse.json({error:'Bestand is leeg of groter dan 20 MB.'},{status:400})
 if(!ALLOWED_TYPES.has(file.type))return NextResponse.json({error:'Dit bestandstype wordt niet ondersteund.'},{status:415})
 try{await validateUploadSecurity(file)}catch{return NextResponse.json({error:'Ongeldig of onveilig briefingbestand.'},{status:400})}
 // Kept only as an explicitly enabled legacy fallback. Normal briefing import
 // is browser-local and never calls OpenAI or any other paid model provider.
 if(process.env.UPT_ENABLE_EXTERNAL_BRIEFING_AI!=="true")return NextResponse.json({error:"Externe AI-analyse staat uit. Gebruik de lokale briefingimport."},{status:503})
 const apiKey=process.env.OPENAI_API_KEY
 if(!apiKey)return NextResponse.json({error:'Documentanalyse is niet geconfigureerd.'},{status:503})
 const upload=new FormData();upload.set('purpose','user_data');upload.set('file',file,file.name)
 const uploadFailed=()=>NextResponse.json({error:'Bestand kon niet voor analyse worden voorbereid.'},{status:502})
 let fileId:string
 try{
  const uploaded=await withRequestDeadline(30_000,async signal=>{
   const response=await fetch('https://api.openai.com/v1/files',{method:'POST',headers:{Authorization:`Bearer ${apiKey}`},body:upload,signal})
   return response.ok?await readStrictJson(response,64_000,{signal,timeoutMs:30_000}) as {id?:unknown}|null:null
  },request.signal)
  if(typeof uploaded?.id!=='string'||!/^file-[a-zA-Z0-9_-]{4,160}$/.test(uploaded.id))return uploadFailed()
  fileId=uploaded.id
 }catch{return uploadFailed()}
 try{
  const result=await withRequestDeadline(60_000,async signal=>{
   const response=await fetch('https://api.openai.com/v1/responses',{method:'POST',headers:{Authorization:`Bearer ${apiKey}`,'Content-Type':'application/json'},signal,body:JSON.stringify({model:'gpt-5-mini',input:[{role:'user',content:[{type:'input_file',file_id:fileId},{type:'input_text',text:'Lees dit briefingbestand volledig. Geef uitsluitend geldige JSON terug met exact twee stringvelden: "title" en "instructions". title is een korte duidelijke Nederlandse titel. instructions bevat alle operationeel relevante algemene instructies, helder gestructureerd en zonder informatie te verzinnen. Neem relevante tekst uit afbeeldingen in het document mee wanneer die leesbaar is.'}]}],text:{format:{type:'json_object'}}})})
   return response.ok?await readStrictJson(response,512_000,{signal,timeoutMs:60_000}) as {output?:Array<{content?:Array<{type?:string;text?:string}>}>;output_text?:string}|null:null
  },request.signal)
  if(!result)return NextResponse.json({error:'Documentanalyse is mislukt.'},{status:502})
  const outputText=result.output_text||result.output?.flatMap(item=>item.content||[]).find(item=>item.type==='output_text')?.text
  if(!outputText)return NextResponse.json({error:'Geen analyse ontvangen.'},{status:502})
  const parsed=parseJsonObject(outputText);const title=typeof parsed.title==='string'?parsed.title.trim():'';const instructions=typeof parsed.instructions==='string'?parsed.instructions.trim():''
  if(!title&&!instructions)return NextResponse.json({error:'Geen leesbare briefingtekst gevonden.'},{status:422})
  return NextResponse.json({title,instructions})
 }catch{return NextResponse.json({error:'Documentanalyse kon niet worden verwerkt.'},{status:502})}
 finally{
  // Finish one best-effort cleanup for a confirmed temporary file, even when
  // the caller cancelled. Never wait indefinitely or delete an unknown file.
  await withRequestDeadline(5_000,signal=>fetch(`https://api.openai.com/v1/files/${encodeURIComponent(fileId)}`,
   {method:'DELETE',headers:{Authorization:`Bearer ${apiKey}`},signal})).catch(()=>undefined)
 }
}
