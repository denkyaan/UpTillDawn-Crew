import {NextResponse} from "next/server"
import {administrationAccess,sameOrigin} from "@/lib/administration/access"
import {readStrictJson} from "@/lib/strict-json-body"
import {readProviderMappingSnapshot} from "@/lib/administration/provider-mapping-snapshot"
import {confirmsProviderMappingCreation,validateProviderEventMappings} from "@/lib/administration/provider-event-mapping"
export const dynamic="force-dynamic"
const respond=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:{"Cache-Control":"private, no-store"}})
export async function GET(request:Request){
 const access=await administrationAccess()
 if(!access.ok)return respond({error:"access_denied"},access.status)
 const mappings=await readProviderMappingSnapshot(access.db,{signal:request.signal})
 return mappings===null?respond({error:"mapping_read_failed"},503):respond({mappings,canActivate:true})
}
export async function POST(request:Request){
 if(!sameOrigin(request))return respond({error:"forbidden"},403)
 const access=await administrationAccess()
 if(!access.ok)return respond({error:"access_denied"},access.status)
 let body:unknown
 try{body=await readStrictJson(request,8192)}catch(error){
  const oversized=error instanceof Error&&error.message==="too_large"
  return respond({error:oversized?"payload_too_large":"invalid_json"},oversized?413:400)
 }
 if(!body||typeof body!=="object"||Array.isArray(body))return respond({error:"invalid_mapping"},422)
 const input=body as Record<string,unknown>
 const check=validateProviderEventMappings([{provider:input.provider as "eventix"|"sumup"|"eventpay",externalEventId:input.externalEventId as string,eventId:input.eventId as string,enabled:false}])
 if(check.errors.length)return respond({error:"invalid_mapping",details:check.errors},422)
 const m=check.mappings[0]
 const {data:event,error:eventError}=await access.db.from("events").select("id").eq("id",m.eventId).maybeSingle()
 if(eventError)return respond({error:"event_lookup_failed"},503)
 if(!event)return respond({error:"event_not_found"},422)
 if(typeof event.id!=="string"||event.id.toLowerCase()!==m.eventId.toLowerCase())return respond({error:"event_lookup_failed"},503)
 const {data,error}=await access.db.from("admin_provider_event_mappings").insert({provider:m.provider,external_event_id:m.externalEventId,event_id:m.eventId,enabled:false,created_by:access.user.id}).select("id,provider,external_event_id,event_id,enabled").single()
 if(error)return respond({error:error.code==="23505"?"duplicate_mapping":"mapping_write_failed"},error.code==="23505"?409:503)
 if(!confirmsProviderMappingCreation(data,m))return respond({error:"mapping_write_failed"},503)
 return respond({mapping:data},201)
}
