// Native provider mappings POST/PATCH and provider CSV transactions POST.
// Original source semantics and row-locking SQL RPC preserved; signed RLS
// and upt_can_manage_administration are verified by Worker first.
import type {SupabaseClient} from "@supabase/supabase-js"
import {confirmsProviderMappingCreation,confirmsProviderMappingUpdate,validateProviderEventMappings} from "../../../lib/administration/provider-event-mapping.ts"
import {confirmedProviderTransactionImport,type ImportClient} from "../../../lib/administration/provider-transaction-import.ts"
import {requestQueryOnce,withRequestDeadline} from "../../../lib/request-deadline.ts"
import {readStrictJson} from "../../../lib/strict-json-body.ts"
import {sameOriginMutation} from "./native-admin-document-routes.ts"
const respond=(body:unknown,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"private, no-store"}})
const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{
 "Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"
}})
export async function nativeProviderMappingCreate(db:SupabaseClient,actorId:string,request:Request){
 if(!sameOriginMutation(request))return respond({error:"forbidden"},403)
 let body:unknown
 try{body=await readStrictJson(request,8192)}catch(e){return respond({error:e instanceof Error&&e.message==="too_large"?"payload_too_large":"invalid_json"},e instanceof Error&&e.message==="too_large"?413:400)}
 if(!body||typeof body!=="object"||Array.isArray(body))return respond({error:"invalid_mapping"},422)
 const input=body as Record<string,unknown>
 const check=validateProviderEventMappings([{provider:input.provider as "eventix"|"sumup"|"eventpay",externalEventId:input.externalEventId as string,eventId:input.eventId as string,enabled:false}])
 if(check.errors.length)return respond({error:"invalid_mapping",details:check.errors},422)
 const m=check.mappings[0]
 const {data:event,error:eventError}=await withRequestDeadline(3500,signal=>requestQueryOnce(
  db.from("events").select("id").eq("id",m.eventId).maybeSingle(),signal
 ),request.signal).catch(()=>({data:null,error:true}))
 if(eventError!==null)return respond({error:"event_lookup_failed"},503)
 if(event===null)return respond({error:"event_not_found"},422)
 if(typeof event?.id!=="string"||event.id.toLowerCase()!==m.eventId.toLowerCase())return respond({error:"event_lookup_failed"},503)
 const {data,error}=await withRequestDeadline(7000,signal=>requestQueryOnce(
  db.from("admin_provider_event_mappings").insert({provider:m.provider,external_event_id:m.externalEventId,event_id:m.eventId,enabled:false,created_by:actorId}).select("id,provider,external_event_id,event_id,enabled").single(),signal
 ),request.signal).catch(()=>({data:null,error:{code:"unconfirmed"}}))
 if(error!==null)return respond({error:error?.code==="23505"?"duplicate_mapping":"mapping_write_failed"},error?.code==="23505"?409:503)
 if(!confirmsProviderMappingCreation(data,m))return respond({error:"mapping_write_failed"},503)
 return respond({mapping:data},201)
}

export async function nativeProviderMappingUpdate(db:SupabaseClient,id:string,request:Request){
 if(!sameOriginMutation(request))return reply({error:"forbidden"},403)
 if(!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id))return reply({error:"invalid_id"},422)
 let body:unknown
 try{body=await readStrictJson(request,4096)}catch(e){return reply({error:e instanceof Error&&e.message==="too_large"?"payload_too_large":"invalid_json"},e instanceof Error&&e.message==="too_large"?413:400)}
 if(!body||typeof body!=="object"||Array.isArray(body))return reply({error:"invalid_payload"},422)
 const input=body as Record<string,unknown>
 if(Object.keys(input).length!==1||typeof input.enabled!=="boolean")return reply({error:"invalid_payload"},422)
 const enabled=input.enabled
 const {data,error}=await withRequestDeadline(7000,signal=>requestQueryOnce(
  db.from("admin_provider_event_mappings").update({enabled}).eq("id",id).select("id,enabled").maybeSingle(),signal
 ),request.signal).catch(()=>({data:null,error:true}))
 if(error!==null||data!==null&&!confirmsProviderMappingUpdate(data,id,input.enabled))return reply({error:"mapping_update_failed"},503)
 return data?reply({mapping:data}):reply({error:"not_found"},404)
}

export async function nativeProviderTransactionsImport(db:SupabaseClient,request:Request){
 if(!sameOriginMutation(request))return reply({error:'forbidden'},403)
 const result=await confirmedProviderTransactionImport(db as unknown as ImportClient,request)
 return reply(result.body,result.status)
}
