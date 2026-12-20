import {NextResponse} from "next/server"
import {administrationAccess,sameOrigin} from "@/lib/administration/access"
import {requestQueryOnce,withRequestDeadline} from "@/lib/request-deadline"
import {readStrictJson} from "@/lib/strict-json-body"
import {confirmsProviderMappingUpdate} from "@/lib/administration/provider-event-mapping"
export const dynamic="force-dynamic"
const reply=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:{"Cache-Control":"private, no-store"}})
export async function PATCH(request:Request,{params}:{params:Promise<{id:string}>}){
 if(!sameOrigin(request))return reply({error:"forbidden"},403)
 const access=await administrationAccess()
 if(!access.ok)return reply({error:"access_denied"},access.status)
 const {id}=await params
 if(!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id))return reply({error:"invalid_id"},422)
 let body:unknown
 try{body=await readStrictJson(request,4096)}catch(error){
  const oversized=error instanceof Error&&error.message==="too_large"
  return reply({error:oversized?"payload_too_large":"invalid_json"},oversized?413:400)
 }
 if(!body||typeof body!=="object"||Array.isArray(body))return reply({error:"invalid_payload"},422)
 const input=body as Record<string,unknown>
 if(Object.keys(input).length!==1||typeof input.enabled!=="boolean")return reply({error:"invalid_payload"},422)
 const enabled=input.enabled
 const {data,error}=await withRequestDeadline(7000,signal=>requestQueryOnce(
  access.db.from("admin_provider_event_mappings").update({enabled}).eq("id",id).select("id,enabled").maybeSingle(),signal
 ),request.signal).catch(()=>({data:null,error:true}))
 if(error!==null||data!==null&&!confirmsProviderMappingUpdate(data,id,input.enabled))return reply({error:"mapping_update_failed"},503)
 return data?reply({mapping:data}):reply({error:"not_found"},404)
}
