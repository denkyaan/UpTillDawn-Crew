'use client'

import { createClient } from '@/lib/supabase/crew-client'
import type { Json } from '@/types/crew-database'
import { validateUploadSecurity } from '@/lib/upload-security'
import { createChatDeliveryObserver } from '@/lib/crew-chat-delivery'
import { ensureOfflineReplayOwner, ensureOfflineUploadPath } from '@/lib/offline-sync-policy'
import { requestQueryOnce, withRequestDeadline, type CancellableQuery } from './request-deadline.ts'

export type QueuedOperation = { id:string; userId:string; type:string; payload:Record<string,Json>; createdAt:number; attempts:number; error?:string }
type SupportedUploadMime = 'image/jpeg'|'image/png'|'image/webp'|'video/mp4'|'video/webm'|'video/quicktime'|'application/pdf'|'text/plain'|'text/csv'|'application/vnd.openxmlformats-officedocument.wordprocessingml.document'|'application/vnd.openxmlformats-officedocument.presentationml.presentation'|'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
export type QueuedUpload = { id:string; userId:string; kind:'incident_photo'|'chat_photo'; payload:Record<string,Json>; storagePath:string; mimeType:SupportedUploadMime; blob:Blob; createdAt:number; attempts:number; error?:string }

function database():Promise<IDBDatabase>{
 return new Promise((resolve,reject)=>{
  const request=indexedDB.open('uptilldawn-operations',2)
  let abandoned=false
  const stop=(reason:Error)=>{
   if(abandoned)return
   abandoned=true
   clearTimeout(deadline)
   reject(reason)
  }
  // An earlier tab's queued open can also prevent delivery of onblocked.
  const deadline=setTimeout(()=>stop(new Error('OFFLINE_QUEUE_DATABASE_TIMEOUT')),2_500)
  request.onblocked=()=>stop(new Error('OFFLINE_QUEUE_DATABASE_BLOCKED'))
  request.onupgradeneeded=()=>{
   if(abandoned){request.transaction?.abort();return}
   const db=request.result
   if(!db.objectStoreNames.contains('operations'))db.createObjectStore('operations',{keyPath:'id'})
   if(!db.objectStoreNames.contains('uploads'))db.createObjectStore('uploads',{keyPath:'id'})
  }
  // Another tab can unblock the same request after the UI has already
  // kept the draft. Close its handle instead of continuing the old action.
  request.onsuccess=()=>{clearTimeout(deadline);if(abandoned)request.result.close();else resolve(request.result)}
  request.onerror=()=>stop(request.error??new Error('OFFLINE_QUEUE_DATABASE_UNAVAILABLE'))
 })
}
type QueueWriteMode='put'|'delete'|'update-existing'
async function writeQueueRow(storeName:'operations'|'uploads',row:QueuedOperation|QueuedUpload,mode:QueueWriteMode){
 const db=await database()
 try{
  await new Promise<void>((resolve,reject)=>{
   const tx=db.transaction(storeName,'readwrite')
   let expired=false
   const timeout=setTimeout(()=>{
    // This transaction may be waiting for another tab. Cancel the actual
    // write, not just its promise; a retry must not leave the old write behind.
    expired=true
    try{tx.abort()}catch{
     // If already committing, wait for the real outcome instead of inviting
     // a duplicate submission. oncomplete/onabort still own the result.
    }
   },3500)
   tx.oncomplete=()=>{clearTimeout(timeout);resolve()}
   tx.onabort=()=>{clearTimeout(timeout);reject(tx.error??new Error(expired?'OFFLINE_QUEUE_WRITE_TIMEOUT':'OFFLINE_QUEUE_WRITE_ABORTED'))}
   const fail=(error:unknown)=>{
    clearTimeout(timeout)
    try{tx.abort()}catch{/* A synchronous enqueue failure did not submit a write. */}
    reject(error)
   }
   try{
    const store=tx.objectStore(storeName)
    if(mode==='delete')store.delete(row.id)
    else if(mode==='put')store.put(row)
    else{
     // Replay began from an older snapshot. Check and update atomically so a
     // late failure from this or another tab cannot restore a discarded row.
     const current=store.get(row.id)
     current.onsuccess=()=>{
      if(current.result?.userId!==row.userId)return
      try{store.put(row)}catch(error){fail(error)}
     }
    }
   }catch(error){fail(error)}
  })
 }finally{db.close()}
}
const writeOperation=(operation:QueuedOperation,remove=false)=>writeQueueRow('operations',operation,remove?'delete':'put')
const writeUpload=(upload:QueuedUpload,remove=false)=>writeQueueRow('uploads',upload,remove?'delete':'put')
const updatePendingOperation=(operation:QueuedOperation)=>writeQueueRow('operations',operation,'update-existing')
const updatePendingUpload=(upload:QueuedUpload)=>writeQueueRow('uploads',upload,'update-existing')
async function readQueueRows<T extends QueuedOperation|QueuedUpload>(store:'operations'|'uploads',userId:string){
 const db=await database()
 try{
  const rows=await withRequestDeadline(2200,signal=>new Promise<T[]>((resolve,reject)=>{
   const tx=db.transaction(store),request=tx.objectStore(store).getAll()
   signal.addEventListener('abort',()=>{try{tx.abort()}catch{/* A completed read cannot be aborted. */}},{once:true})
   let result:T[]|undefined
   request.onsuccess=()=>{result=request.result}
   request.onerror=()=>reject(request.error??new Error('OFFLINE_QUEUE_READ_FAILED'))
   tx.onabort=()=>reject(tx.error??new Error('OFFLINE_QUEUE_READ_ABORTED'))
   tx.oncomplete=()=>{if(Array.isArray(result))resolve(result);else reject(new Error('OFFLINE_QUEUE_READ_FAILED'))}
  }))
  return rows.filter(x=>x.userId===userId).sort((a,b)=>a.createdAt-b.createdAt)
 }finally{db.close()}
}
export const queued=(userId:string)=>readQueueRows<QueuedOperation>('operations',userId)
export const queuedUploads=(userId:string)=>readQueueRows<QueuedUpload>('uploads',userId)
export async function discardQueuedOperation(userId:string,id:string){const operation=(await queued(userId)).find(x=>x.id===id);if(!operation)return false;await writeOperation(operation,true);window.dispatchEvent(new Event('crew-queue-change'));return true}
export async function discardQueuedUpload(userId:string,id:string){const upload=(await queuedUploads(userId)).find(x=>x.id===id);if(!upload)return false;await writeUpload(upload,true);window.dispatchEvent(new Event('crew-queue-change'));return true}
function extension(mime:SupportedUploadMime){const map:Record<SupportedUploadMime,string>={'image/jpeg':'jpg','image/png':'png','image/webp':'webp','video/mp4':'mp4','video/webm':'webm','video/quicktime':'mov','application/pdf':'pdf','text/plain':'txt','text/csv':'csv','application/vnd.openxmlformats-officedocument.wordprocessingml.document':'docx','application/vnd.openxmlformats-officedocument.presentationml.presentation':'pptx','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':'xlsx'};return map[mime]}
// Do not keep a persisted queue locked while the network is stalled.
const readReplaySession=(s:ReturnType<typeof createClient>)=>withRequestDeadline(3500,()=>s.auth.getUser())
const replayRpcOnce=<T,>(load:()=>CancellableQuery<T>)=>withRequestDeadline(8000,signal=>requestQueryOnce(load(),signal))
async function verifyUploadOwner(s:ReturnType<typeof createClient>,userId:string){const {data:{user},error}=await readReplaySession(s);ensureOfflineReplayOwner(userId,error?null:user?.id,'uploads')}
async function ensureUploaded(upload:QueuedUpload,s:ReturnType<typeof createClient>,userId:string){
 ensureOfflineReplayOwner(userId,upload.userId,'uploads')
 const bucket=upload.kind==='incident_photo'?'incident-photos':'chat-attachments'
 const body=upload.blob
 if(!(body instanceof Blob)||body.size===0)throw new Error('UPLOAD_LOCAL_FILE_EMPTY')
 const bytes=new Uint8Array(await withRequestDeadline(4000,()=>body.arrayBuffer()))
 await verifyUploadOwner(s,userId)
 // The storage SDK does not expose a cancellation option for this upload.
 // Drop late receipts; retries keep the identical path and cannot overwrite it.
 const result=await withRequestDeadline(12000,()=>s.storage.from(bucket).upload(upload.storagePath,bytes,{contentType:upload.mimeType,upsert:false}))
 // The SDK's path comes from the input; fullPath comes from the storage receipt.
 if(result?.error===null&&result.data?.path===upload.storagePath&&
    result.data.fullPath===bucket+'/'+upload.storagePath)return
 await verifyUploadOwner(s,userId)
 const slash=upload.storagePath.indexOf('/')
 const folder=upload.storagePath.slice(0,slash),filename=upload.storagePath.slice(slash+1)
 const listed=await withRequestDeadline(8000,()=>s.storage.from(bucket).list(folder,{limit:10,search:filename}))
 if(listed?.error===null&&Array.isArray(listed.data)&&listed.data.some(item=>item?.name===filename))return
 // Quarantined uploads may not be listed before a clean scan. A trusted
 // uploaded-by self-status RPC confirms the object exists without bypassing
 // Storage SELECT RLS or declaring an unscanned object safe.
 await verifyUploadOwner(s,userId)
 const scan=await replayRpcOnce(()=>s.rpc('upt_upload_scan_status' as never,{p_bucket:bucket,p_path:upload.storagePath} as never)) as {data:unknown;error:unknown}
 if(scan?.error===null&&typeof scan.data==='string'){
  if(scan.data==='infected')throw new Error('UPLOAD_SECURITY_BLOCKED')
  if(['pending','scanning','clean','scan_failed'].includes(scan.data))return
 }
 throw result?.error??new Error('UPLOAD_STORAGE_UNCONFIRMED')
}
const chatDelivery=createChatDeliveryObserver()
let uploadRunning:Promise<void>|null=null
let uploadRunningUserId:string|null=null
// New persisted chat work can arrive after the current queue snapshot.
// Do another pass only after a clean pass, never in response to a failure.
let uploadAppended=false
export async function synchronizeUploads(userId:string){
 if(uploadRunning){
  ensureOfflineReplayOwner(userId,uploadRunningUserId,'uploads')
  return uploadRunning
 }
 uploadRunningUserId=userId
 uploadRunning=(async()=>{do{uploadAppended=false;const pending=await queuedUploads(userId);if(!pending.length||!navigator.onLine)continue;const s=createClient();const {data:{user},error:authError}=await readReplaySession(s);ensureOfflineReplayOwner(userId,authError?null:user?.id,'uploads');let failed=0;let lastError='';for(const upload of pending){if(!navigator.onLine)break;const {data:{user:activeUser},error:activeError}=await readReplaySession(s);if(!navigator.onLine)break;ensureOfflineReplayOwner(userId,activeError?null:activeUser?.id,'uploads');try{ensureOfflineUploadPath(userId,upload.id,upload.storagePath,extension(upload.mimeType));if(upload.kind==='incident_photo'){const operationId=upload.payload.incident_operation_id,incidentPayload=upload.payload.incident_payload;if(typeof operationId!=='string'||typeof incidentPayload!=='object'||incidentPayload===null||Array.isArray(incidentPayload))throw new Error('Ongeldige incident-upload.');const incident=await replayRpcOnce(()=>s.rpc('upt_sync_operation',{p_id:operationId,p_type:'incident',p_payload:incidentPayload}));if(incident.error!==null)throw incident.error;const incidentId=operationReceiptId(incident.data);if(!incidentId)throw new Error(INCIDENT_UNCONFIRMED);await ensureUploaded(upload,s,userId);await verifyUploadOwner(s,userId);const {data:attached,error}=await replayRpcOnce(()=>s.rpc('upt_attach_incident_photo',{p_operation:upload.id,p_incident:incidentId,p_photo_path:upload.storagePath}));if(error!==null)throw error;if(attached!==incidentId)throw new Error(INCIDENT_UNCONFIRMED)}else{const channelId=upload.payload.channel_id,body=upload.payload.body,replyTo=upload.payload.reply_to_message_id,mentionIds=upload.payload.mention_ids;if(typeof channelId!=='string'||(body!==undefined&&typeof body!=='string')||(replyTo!==undefined&&replyTo!==null&&typeof replyTo!=='string')||(mentionIds!==undefined&&(!Array.isArray(mentionIds)||mentionIds.some(id=>typeof id!=='string'))))throw new Error('Ongeldige chat-upload.');await ensureUploaded(upload,s,userId);await verifyUploadOwner(s,userId);const {data,error}=await replayRpcOnce(()=>s.rpc('upt_send_chat_photo_message_operation_v2',{p_operation:upload.id,p_channel:channelId,p_body:typeof body==='string'?body:'',p_attachment_path:upload.storagePath,p_reply_to:typeof replyTo==='string'?replyTo:undefined,p_mention_ids:Array.isArray(mentionIds)?mentionIds as string[]:[]}));if(error!==null)throw error;requireChatReceipt(data);chatDelivery.confirm(upload.id)}await writeUpload(upload,true)}catch(error){if(error instanceof Error&&error.message==='UPLOAD_SESSION_MISMATCH')throw error;failed+=1;const details=error&&typeof error==='object'&&'message' in error?String((error as {message?:unknown}).message||'UPLOAD_FAILED'):String(error||'UPLOAD_FAILED');lastError=details;await updatePendingUpload({...upload,attempts:upload.attempts+1,error:`Bestand niet verwerkt: ${details}`})}}if(failed)throw new Error(`UPLOAD_SYNC_FAILED:${lastError}`)}while(uploadAppended&&navigator.onLine)})().finally(()=>{uploadRunning=null;uploadRunningUserId=null;window.dispatchEvent(new Event('crew-queue-change'))});return uploadRunning}
const RECEIPT_UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const INCIDENT_UNCONFIRMED='Incident werd niet bevestigd.'
const hasReceiptId=(value:unknown):value is string=>typeof value==='string'&&RECEIPT_UUID.test(value)&&/[1-9a-f]/i.test(value)
function operationReceiptId(result:Json){
 const id=typeof result==='object'&&result!==null&&!Array.isArray(result)?result.id:null
 return hasReceiptId(id)?id:null
}
function confirmedPauseReceipt(operation:QueuedOperation,result:Json){
 const id=operationReceiptId(result)
 if(!id)return false
 if(operation.type!=='stop_break')return true
 const expected=operation.payload.break_id
 if(expected===null||expected===undefined||expected===''){
  // A queued pause start may already have synced and left this device's queue.
  // Its original operation id is the stable reference resolved by the server.
  return hasReceiptId(operation.payload.break_operation_id)
 }
 return hasReceiptId(expected)&&id.toLowerCase()===expected.toLowerCase()
}
function confirmedQueuedWorkReceipt(operation:QueuedOperation,result:Json){
 const targetField=operation.type==='task'?'assignment_id':
  operation.type==='checklist_item'?'item_id':operation.type==='guestlist_checkin'?'entry_id':null
 if(!targetField)return operation.type!=='transition'&&operation.type!=='sale'||operationReceiptId(result)!==null
 const expected=operation.payload[targetField],actual=operationReceiptId(result)
 return hasReceiptId(expected)&&actual!==null&&actual.toLowerCase()===expected.toLowerCase()
}
function requireChatReceipt(value:unknown){if(!hasReceiptId(value))throw new Error('Chatbericht werd niet bevestigd.')}
const RETIRED_CLOCK_ERROR='Deze oude offline start/stopactie kan niet meer automatisch worden verwerkt. Start- en stopuren verlopen via de QR-workflow. Dien de uren opnieuw via QR in en verwijder daarna deze oude wachtrijactie.'
let running:Promise<void>|null=null
let runningUserId:string|null=null
let operationAppended=false
// Stop waiting on an uncertain acknowledgement without erasing its local entry.
// An explicit retry keeps the original operation ID for server deduplication.
export async function synchronize(userId:string){
 if(running){
  ensureOfflineReplayOwner(userId,runningUserId,'operations')
  return running
 }
 runningUserId=userId
 running=(async()=>{let interrupted:boolean;do{operationAppended=false;interrupted=false;const pending=await queued(userId);const uploads=await queuedUploads(userId);if((!pending.length&&!uploads.length)||!navigator.onLine)continue;const s=createClient();const {data:{user},error:authError}=await readReplaySession(s);ensureOfflineReplayOwner(userId,authError?null:user?.id,'operations');const ordered=new Set(['start_break','stop_break','transition']);let timeConflict=false;for(const op of pending){if(!navigator.onLine)break;const {data:{user:activeUser},error:activeError}=await readReplaySession(s);if(!navigator.onLine)break;ensureOfflineReplayOwner(userId,activeError?null:activeUser?.id,'operations');if(op.type === 'start_work' || op.type === 'stop_work'){if(op.error!==RETIRED_CLOCK_ERROR)await updatePendingOperation({...op,error:RETIRED_CLOCK_ERROR});continue}if(timeConflict&&ordered.has(op.type))continue;try{let error;if(op.type==='message'){const channelId=op.payload.channel_id,body=op.payload.body,replyTo=op.payload.reply_to_message_id,mentionIds=op.payload.mention_ids;if(typeof channelId!=='string'||typeof body!=='string'||(replyTo!==undefined&&replyTo!==null&&typeof replyTo!=='string')||(mentionIds!==undefined&&(!Array.isArray(mentionIds)||mentionIds.some(id=>typeof id!=='string'))))throw new Error('Ongeldig chatbericht.');const response=await withRequestDeadline(8000,signal=>requestQueryOnce(s.rpc('upt_send_chat_message_operation_v2',{p_operation:op.id,p_channel:channelId,p_body:body,p_reply_to:typeof replyTo==='string'?replyTo:undefined,p_mention_ids:Array.isArray(mentionIds)?mentionIds as string[]:[]}),signal));error=response.error!==null;if(!error){requireChatReceipt(response.data);chatDelivery.confirm(op.id)}}else{const response=await withRequestDeadline(8000,signal=>requestQueryOnce(s.rpc('upt_sync_operation',{p_id:op.id,p_type:op.type,p_payload:op.payload}),signal));error=response.error!==null;if(!error&&op.type==='incident'&&!operationReceiptId(response.data)){interrupted=true;await updatePendingOperation({...op,attempts:op.attempts+1,error:INCIDENT_UNCONFIRMED});continue}if(!error&&(op.type==='start_break'||op.type==='stop_break')&&!confirmedPauseReceipt(op,response.data))error=new Error('OFFLINE_PAUSE_UNCONFIRMED');else if(!error&&!confirmedQueuedWorkReceipt(op,response.data))error=new Error('OFFLINE_WORK_UNCONFIRMED')}if(error){interrupted=true;await updatePendingOperation({...op,attempts:op.attempts+1,error:'Niet verwerkt. Controleer de actuele werkstatus; deze actie blijft bewaard.'});if(ordered.has(op.type))timeConflict=true;continue}await writeOperation(op,true)}catch{interrupted=true;await updatePendingOperation({...op,attempts:op.attempts+1,error:'Verbinding onderbroken; opnieuw proberen.'});break}}await synchronizeUploads(userId)}while(!interrupted&&operationAppended&&navigator.onLine)})().finally(()=>{running=null;runningUserId=null;window.dispatchEvent(new Event('crew-queue-change'))});return running}
// These incident actions are confirmed when IndexedDB commits, not when the
// server replies. A transport failure must leave the saved operation for Sync
// Center, rather than make the form invite a second submission with a new ID.
function startIncidentSync(userId:string,withMedia=false){
 if(navigator.onLine)void (withMedia?synchronizeUploads(userId):synchronize(userId)).catch(()=>{})
}
export async function enqueue(userId:string,type:string,payload:Record<string,Json>){
 if(type==='start_work'||type==='stop_work')throw new Error('Start- en stopuren kunnen niet offline worden gestart. Gebruik de QR-workflow.')
 const op:QueuedOperation={id:crypto.randomUUID(),userId,type,payload,createdAt:Date.now(),attempts:0}
 await writeOperation(op)
 // A running pass may already have read its snapshot. Pick this up only
 // after that pass succeeds and only for the same signed-in account.
 if(runningUserId===userId)operationAppended=true
 window.dispatchEvent(new Event('crew-queue-change'))
 if(type==='incident')startIncidentSync(userId)
 else if(navigator.onLine){
  // The local write already committed. A failed drain (including an unrelated
  // photo) is not evidence that this operation failed to save. Keep sync errors
  // visible through the queue and preserve the original ID for explicit retry.
  await synchronize(userId).catch(()=>{})
 }
 return op.id
}
export async function enqueueIncidentPhoto(userId:string,payload:Record<string,Json>,file:File){
 const validated=await validateUploadSecurity(file,{allowDocuments:false}),mimeType=validated.mime as SupportedUploadMime,id=crypto.randomUUID()
 const upload:QueuedUpload={id,userId,kind:'incident_photo',payload:{incident_operation_id:crypto.randomUUID(),incident_payload:payload},storagePath:`${userId}/${id}.${extension(mimeType)}`,mimeType,blob:file,createdAt:Date.now(),attempts:0}
 await writeUpload(upload)
 if(uploadRunningUserId===userId)uploadAppended=true
 window.dispatchEvent(new Event('crew-queue-change'))
 startIncidentSync(userId,true)
 return id
}
function confirmStoredChat(id:string,sync:()=>Promise<void>){
 const result=navigator.onLine?chatDelivery.wait(id,sync):Promise.resolve(false)
 window.dispatchEvent(new Event('crew-queue-change'))
 return result
}
export async function enqueueChatText(userId:string,payload:Record<string,Json>){
 const operation={id:crypto.randomUUID(),userId,type:'message',payload,createdAt:Date.now(),attempts:0}
 await writeOperation(operation)
 if(runningUserId===userId)operationAppended=true
 return confirmStoredChat(operation.id,()=>synchronize(userId))
}
export async function enqueueChatPhoto(userId:string,channelId:string,body:string,file:File,replyToMessageId:string|null=null,mentionIds:string[]=[]){
 const validated=await validateUploadSecurity(file),mimeType=validated.mime as SupportedUploadMime,id=crypto.randomUUID()
 const upload:QueuedUpload={id,userId,kind:'chat_photo',payload:{channel_id:channelId,body,reply_to_message_id:replyToMessageId,mention_ids:mentionIds},
  storagePath:`${userId}/${id}.${extension(mimeType)}`,mimeType,blob:file,createdAt:Date.now(),attempts:0}
 await writeUpload(upload)
 if(uploadRunningUserId===userId)uploadAppended=true
 return {id,confirmed:await confirmStoredChat(id,()=>synchronizeUploads(userId))}
}
