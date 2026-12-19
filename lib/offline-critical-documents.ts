import type {OfflineDocument} from "./crew-offline-snapshot"

type DocumentManifestRow=Omit<OfflineDocument,"key"|"userId"|"blob"|"event_name">&{events:{name:string}|null}
type DownloadResult={data:Blob|null;error:unknown}

function errorDetails(error:unknown):Record<string,unknown>{
 return typeof error==="object"&&error!==null?error as Record<string,unknown>:{}
}
function httpStatus(value:unknown){
 return typeof value==="number"&&Number.isInteger(value)?value:
  typeof value==="string"&&/^\d{3}$/.test(value)?Number(value):0
}

// Only an authoritative manifest can replace a previously confirmed snapshot.
export function isCompleteOfflineDocumentManifest(value:unknown,count:unknown):value is DocumentManifestRow[]{
 if(!Array.isArray(value)||count!==value.length)return false
 const ids=new Set<string>()
 for(const item of value){
  if(!item||typeof item!=="object"||Array.isArray(item))return false
  const row=errorDetails(item)
  const {id,description,events}=row
  if(typeof id!=="string"||!id.trim()||ids.has(id))return false
  if(!["event_id","kind","title","file_name","mime_type","storage_path","updated_at"].every(key=>{
   const field=row[key]
   return typeof field==="string"&&field.trim().length>0
  }))return false
  if(description!==null&&typeof description!=="string")return false
  if(events!==null&&typeof errorDetails(events).name!=="string")return false
  ids.add(id)
 }
 return true
}

export function offlineDocumentFailure(error:unknown, http=0):"denied"|"transient"|"unknown"{
 const fields=errorDetails(error)
 const statuses=[http,httpStatus(fields.status),httpStatus(fields.statusCode),httpStatus(fields.code)]
 const codes=[fields.code,fields.statusCode]
 if(fields.name==="AuthSessionMissingError"||fields.name==="AuthInvalidJwtError"||
    statuses.some(status=>[401,403,404].includes(status))||
    codes.some(code=>typeof code==="string"&&/^(42501|PGRST30[123]|NoSuchKey|NoSuchBucket|AccessDenied|InvalidJWT|InvalidToken|Unauthorized|Forbidden|not_found|resource_not_found|object_not_found|bucket_not_found|session_not_found|refresh_token_not_found|refresh_token_already_used|bad_jwt)$/i.test(code)))return "denied"
 if(statuses.some(status=>status>=400&&status<500))return "unknown"
 if(statuses.some(status=>status>=500&&status<600))return "transient"
 const nested=fields.name==="StorageUnknownError"?errorDetails(fields.originalError):fields
 // Only known fetch and explicit TimeoutSignal failures qualify. Generic
 // errors, aborts, bad responses and missing bodies are not access evidence.
 if(nested.name==="TimeoutError"||
    (nested.name==="TypeError"&&typeof nested.message==="string"&&
      /^(Failed to fetch|Load failed|NetworkError when attempting to fetch resource\.?|fetch failed)$/i.test(nested.message)))return "transient"
 return "unknown"
}

export async function collectOfflineCriticalDocuments(
 userId:string,
 manifest:readonly DocumentManifestRow[],
 existing:readonly OfflineDocument[],
 download:(path:string)=>PromiseLike<DownloadResult>,
 isActive:()=>boolean=()=>true,
):Promise<{documents:OfflineDocument[];stale:boolean}|null>{
 const existingById=new Map(existing.filter(document=>document.userId===userId&&document.key===userId+":"+document.id).map(document=>[document.id,document]))
 const documents:OfflineDocument[]=[]
 let stale=false
 for(const row of manifest){
  if(!isActive())return null
  const previous=existingById.get(row.id)
  const exact=previous&&previous.storage_path===row.storage_path&&previous.event_id===row.event_id?previous:null
  const document={key:userId+":"+row.id,userId,id:row.id,event_id:row.event_id,event_name:row.events?.name||"Evenement",kind:row.kind,title:row.title,description:row.description,file_name:row.file_name,mime_type:row.mime_type,storage_path:row.storage_path,updated_at:row.updated_at}
  if(exact&&exact.updated_at===row.updated_at){
   documents.push({...document,blob:exact.blob})
   continue
  }
  let result:DownloadResult
  try{result=await download(row.storage_path)}
  catch(error){result={data:null,error}}
  if(!isActive())return null
  if(!result.error&&result.data instanceof Blob)documents.push({...document,blob:result.data})
  else if(offlineDocumentFailure(result.error)==="transient"){
   stale=true
   // Cache only fresh-manifest authorized exact paths. Keep the prior
   // version and metadata untouched so the next attempt must download it.
   if(exact)documents.push(exact)
  }
 }
 return isActive()?{documents,stale}:null
}
