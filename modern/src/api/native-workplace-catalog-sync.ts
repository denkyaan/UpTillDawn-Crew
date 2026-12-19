import {syncFutureWorkplaceCatalog,type CatalogSyncResult} from "../../../lib/events/workplace-catalog-sync.ts"
import {encode} from "../../../lib/migration/wire.ts"
import type {NativeAdminActionDb} from "./native-admin-actions.ts"

const noStore={"Cache-Control":"private, no-store"}
type DatabaseResult<T>={data:T|null;error:unknown}
type Abortable<T>=PromiseLike<T>&{retry?:(enabled:boolean)=>Abortable<T>;abortSignal?:(signal:AbortSignal)=>PromiseLike<T>}
function abortable<T>(request:Abortable<T>,signal:AbortSignal):PromiseLike<T>{
 const once=request.retry?.(false)??request
 return once.abortSignal?.(signal)??once
}
type FutureQuery={
 select:(columns:string,options:{count:'exact'})=>{
  neq:(field:string,value:string)=>{
   gte:(field:string,value:string)=>Abortable<DatabaseResult<Array<{id:string}>>&{count?:number|null}>
  }
 }
}
// Use the same signed Supabase client passed by sourceReadSession; no
// browser service-role secret, and no new SQL endpoints/tables.
async function syncFutureEvents(db:NativeAdminActionDb,parent?:AbortSignal){
 const source=db as unknown as {from:(table:string)=>FutureQuery}
 return syncFutureWorkplaceCatalog(signal=>abortable(source.from("events").select("id",{count:"exact"}).neq("status","archived")
  .gte("end_at",new Date().toISOString()),signal),
  (event,signal)=>abortable(db.rpc("upt_sync_workplace_catalog_to_event",{p_event:event}),signal),undefined,parent)
}
function savedCatalog(status?:CatalogSyncResult,retry=false){
 const headers=new Headers(noStore)
 const notice=status==="incomplete"?"catalog_sync_incomplete":retry?"catalog_synced":null
 if(notice)headers.set("Set-Cookie","upt-save-success="+notice+"; Path=/; Max-Age=60; SameSite=Lax; Secure")
 return Response.json({value:encode(undefined,new FormData()),refresh:true},{headers})
}

export async function nativeCatalogSyncResponse(db:NativeAdminActionDb,retry:boolean,parent?:AbortSignal){
 return savedCatalog(await syncFutureEvents(db,parent),retry)
}
