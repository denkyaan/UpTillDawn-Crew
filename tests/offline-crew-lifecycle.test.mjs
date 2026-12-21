import test from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'

const a='10000000-0000-4000-8000-000000000001'
const b='10000000-0000-4000-8000-000000000002'
const receipt='10000000-0000-4000-8000-000000000003'
let client
const clientUrl='data:text/javascript,export const createClient=()=>globalThis.__offlineCrewClient()'
const hooks=registerHooks({resolve(specifier,context,next) {
 if(context.parentURL?.endsWith('/lib/crew-queue.ts')){
  if(specifier==='@/lib/supabase/crew-client')return {url:clientUrl,shortCircuit:true}
  if(specifier==='@/lib/crew-chat-delivery')return next(new URL('./crew-chat-delivery.ts',context.parentURL).href,context)
  if(specifier==='@/lib/offline-sync-policy')return next(new URL('./offline-sync-policy.ts',context.parentURL).href,context)
  if(specifier==='@/lib/upload-security')return {url:'data:text/javascript,export const validateUploadSecurity=async file=>({mime:file.type})',shortCircuit:true}
 }
 return next(specifier,context)
}})
const queue=await import('../lib/crew-queue.ts').finally(()=>hooks.deregister())
const snapshots=await import('../lib/crew-offline-snapshot.ts')

// Only the IndexedDB request/transaction surface used by these modules. Read
// callbacks can queue additional writes before the transaction completes.
function memoryIndexedDB(){
 const databases=new Map(),heldQueueReads=new Map(),aborted=[]
 const stores=name=>databases.get(name)
 return {
  stores,heldQueueReads,aborted,
  open(name){
   const request={}
   queueMicrotask(()=>{
    const fresh=!databases.has(name)
    if(fresh)databases.set(name,new Map())
    const schema=stores(name)
    request.result={
     objectStoreNames:{contains:key=>schema.has(key)},
     createObjectStore(key,{keyPath}){schema.set(key,{keyPath,rows:new Map()})},
     close(){},
     transaction(names){
      const hold=heldQueueReads.get(names)
      const tx={abort(){
       aborted.push(names)
       if(hold?.alreadyComplete)throw new DOMException('Already complete','InvalidStateError')
      },objectStore(key){
       assert.ok([names].flat().includes(key))
       const {keyPath,rows}=schema.get(key)
       return {
        put(value){rows.set(value[keyPath],structuredClone(value))},
        delete(id){rows.delete(id)},
        get(id){return read(()=>structuredClone(rows.get(id)))},
        getAll(){
         const load=()=>structuredClone([...rows.values()])
         if(!hold)return read(load)
         heldQueueReads.delete(names)
         const result={}
         const deliver=()=>{result.result=load();result.onsuccess?.()}
         hold.wait.resolve(Object.assign(()=>{deliver();tx.oncomplete?.()},{deliver,abort:()=>tx.onabort?.()}))
         return result
        },
        getAllKeys(){return read(()=>[...rows.keys()])},
       }
      }}
      function read(get){
       const result={}
       queueMicrotask(()=>{result.result=get();result.onsuccess?.()})
       return result
      }
      if(!hold)setImmediate(()=>tx.oncomplete?.())
      return tx
     }
    }
    if(fresh)request.onupgradeneeded?.()
    request.onsuccess?.()
   })
   return request
  }
 }
}

function setup(t){
 const db=memoryIndexedDB(), net={onLine:false}
 const ui=new EventTarget(), notifications=[]
 let owner=a
 const calls=[]
 ui.addEventListener('crew-queue-change',()=>notifications.push('changed'))
 for(const [key,value] of Object.entries({indexedDB:db,navigator:net,window:ui,__offlineCrewClient:()=>client})){
  const previous=Object.getOwnPropertyDescriptor(globalThis,key)
  Object.defineProperty(globalThis,key,{configurable:true,value})
  t.after(()=>previous?Object.defineProperty(globalThis,key,previous):delete globalThis[key])
 }
 const ok={data:null,error:null}
 client={
  auth:{getUser:async()=>({data:{user:owner?{id:owner}:null},error:null})},
  rpc:async(name,args)=>{calls.push([name,args]);return {...ok,data:name==='upt_send_chat_message_operation_v2'?receipt:{id:receipt}}},
  storage:{from:bucket=>({upload:async(path)=>({...ok,data:{path,fullPath:bucket+'/'+path}}),list:async()=>({data:[],error:null})})}
 }
 return {db,net,calls,notifications,ok,owner:value=>{owner=value}}
}


test('stalled offline queue lookups release same-page retry and late reads never delete or replay',async t=>{
 const x=setup(t)
 const id=await queue.enqueue(a,'task',{assignment_id:receipt,status:'COMPLETED'})
 t.mock.timers.enable({apis:['setTimeout']})
 for(const [store,action,alreadyComplete] of [
  ['operations',()=>queue.discardQueuedOperation(a,id),false],
  ['uploads',()=>queue.discardQueuedUpload(a,receipt),true],
  ['operations',()=>queue.synchronize(a),false],
 ]){
  const wait=Promise.withResolvers()
  x.db.heldQueueReads.set(store,{wait,alreadyComplete})
  const pending=action()
  const finish=await wait.promise
  t.mock.timers.tick(2500)
  await assert.rejects(pending,{name:'TimeoutError'})
  finish.deliver()
  assert.equal((await queue.queued(a))[0].id,id)
  assert.deepEqual(x.calls,[])
 }
 assert.deepEqual(x.db.aborted,['operations','uploads','operations'])
 x.net.onLine=true
 await queue.synchronize(a)
 assert.deepEqual(x.calls.map(([,args])=>args.p_id),[id])
 assert.deepEqual(await queue.queued(a),[])
})

test('a stalled offline document read never replaces existing cached content',async t=>{
 const x=setup(t)
 const previous={key:a+':previous',userId:a,id:'previous',blob:new Blob(['kept offline'])}
 await snapshots.replaceOfflineDocuments(a,[previous])
 const wait=Promise.withResolvers()
 x.db.heldQueueReads.set('documents',{wait})
 t.mock.timers.enable({apis:['setTimeout']})
 const old=assert.rejects(snapshots.loadOfflineDocuments(a),{name:'TimeoutError'})
 const complete=await wait.promise
 t.mock.timers.tick(2200)
 await old
 complete()
 assert.deepEqual(x.db.aborted,['documents'])
 const [cached]=await snapshots.loadOfflineDocuments(a)
 assert.equal(cached.id,previous.id)
 assert.equal(await cached.blob.text(),'kept offline')
})

test('a delayed cache open is closed after its deadline; later reads can retry',async t=>{
 const x=setup(t)
 const original=x.db.open
 let late,closed=0
 const entered=Promise.withResolvers()
 x.db.open=name=>{
  const request={}
  late=()=>{request.result={close(){closed++}};request.onsuccess()}
  entered.resolve(name)
  return request
 }
 t.mock.timers.enable({apis:['setTimeout']})
 const old=assert.rejects(snapshots.loadOfflineDocuments(a),{name:'TimeoutError'})
 assert.equal(await entered.promise,'uptilldawn-offline-content')
 t.mock.timers.tick(2200)
 await old
 late()
 assert.equal(closed,1)
 x.db.open=original
 assert.deepEqual(await snapshots.loadOfflineDocuments(a),[])
})

test('a late offline submission receipt cannot remove a queued operation after the sync is interrupted',async t=>{
 const x=setup(t)
 const id=await queue.enqueue(a,'task',{assignment_id:receipt,status:'COMPLETED'})
 x.net.onLine=true
 const entered=Promise.withResolvers(),reply=Promise.withResolvers()
 let abortSignal,disableRetries
 client.rpc=(name,args)=>{
  x.calls.push([name,args])
  return {
   retry(enabled){disableRetries=enabled;return this},
   abortSignal(signal){abortSignal=signal;return this},
   then(resolve,reject){entered.resolve();return reply.promise.then(resolve,reject)}
  }
 }
 t.mock.timers.enable({apis:['setTimeout']})
 const first=queue.synchronize(a)
 await entered.promise
 t.mock.timers.tick(8500)
 await first
 assert.equal(abortSignal.aborted,true)
 assert.equal(disableRetries,false)
 assert.deepEqual((await queue.queued(a)).map(row=>[row.id,row.attempts]),[[id,1]])
 reply.resolve({...x.ok,data:{id:receipt}})
 await new Promise(resolve=>setImmediate(resolve))
 assert.deepEqual((await queue.queued(a)).map(row=>row.id),[id])
 assert.equal(x.calls.length,1)
 client.rpc=async(name,args)=>{x.calls.push([name,args]);return {...x.ok,data:{id:receipt}}}
 await queue.synchronize(a)
 assert.deepEqual(x.calls.map(([,args])=>args.p_id),[id,id])
 assert.deepEqual(await queue.queued(a),[])
})

test('reconnect sends only the active user’s messages once with the original reply and mentions',async t=>{
 const x=setup(t)
 const id=await queue.enqueue(a,'message',{channel_id:'general',body:'Offline bericht',reply_to_message_id:'parent',mention_ids:['crew']})
 const other=await queue.enqueue(b,'message',{channel_id:'other',body:'Offline'})
 assert.equal(x.calls.length,0)
 x.net.onLine=true
 await Promise.all([queue.synchronize(a),queue.synchronize(a)])
 assert.deepEqual(x.calls,[['upt_send_chat_message_operation_v2',{p_operation:id,p_channel:'general',p_body:'Offline bericht',p_reply_to:'parent',p_mention_ids:['crew']}]])
 assert.deepEqual(await queue.queued(a),[])
 assert.deepEqual((await queue.queued(b)).map(row=>row.id),[other])
 assert.ok(x.notifications.length>=3)
})

test('an invalid offline chat receipt retains the message and retries with the same ID',async t=>{
 const x=setup(t)
 const id=await queue.enqueue(a,'message',{channel_id:'general',body:'Offline'})
 const subsequent=await queue.enqueue(a,'task',{assignment_id:receipt,status:'COMPLETED'})
 let result={...x.ok,data:'pending'}
 client.rpc=async(name,args)=>{x.calls.push([name,args]);return name==='upt_send_chat_message_operation_v2'?result:{...x.ok,data:{id:receipt}}}
 x.net.onLine=true
 await queue.synchronize(a)
 assert.deepEqual((await queue.queued(a)).map(row=>[row.id,row.attempts]),[[id,1],[subsequent,0]])
 assert.deepEqual(x.calls.map(([name,args])=>[name,args.p_operation??args.p_id]),[['upt_send_chat_message_operation_v2',id]])
 result={...x.ok,data:receipt}
 await queue.synchronize(a)
 assert.deepEqual(await queue.queued(a),[])
 assert.deepEqual(x.calls.map(([name,args])=>[name,args.p_operation??args.p_id]),[
  ['upt_send_chat_message_operation_v2',id],['upt_send_chat_message_operation_v2',id],['upt_sync_operation',subsequent],
 ])
})

test('online chat distinguishes a failed transmission from a confirmed message without generating another ID',async t=>{
 const x=setup(t)
 x.net.onLine=true
 let result={error:{message:'unconfirmed'}}
 client.rpc=async(name,args)=>{x.calls.push([name,args]);return result}
 assert.equal(await queue.enqueueChatText(a,{channel_id:'general',body:'Original'}),false)
 const [pending]=await queue.queued(a)
 assert.ok(pending?.id)
 assert.deepEqual(x.calls.map(([,args])=>args.p_operation),[pending.id])
 result={...x.ok,data:receipt}
 await queue.synchronize(a)
 assert.deepEqual(x.calls.map(([,args])=>args.p_operation),[pending.id,pending.id])
 assert.deepEqual(await queue.queued(a),[])
 assert.equal(await queue.enqueueChatText(a,{channel_id:'general',body:'Next'}),true)
 await queue.synchronize(a)
 assert.deepEqual(await queue.queued(a),[])
 assert.notEqual(x.calls.at(-1)[1].p_operation,pending.id)
})

test('an online photo stays queued when its message receipt is missing, even after storage succeeds',async t=>{
 const x=setup(t)
 x.net.onLine=true
 const file=new File(['synthetic image payload'],'local.png',{type:'image/png'})
 client.rpc=async(name,args)=>{x.calls.push([name,args]);return {...x.ok,data:'pending'}}
 const result=await queue.enqueueChatPhoto(a,'general','Foto',file)
 assert.equal(result.confirmed,false)
 assert.deepEqual((await queue.queuedUploads(a)).map(row=>row.id),[result.id])
 assert.equal(x.calls.length,1)
 assert.equal(x.calls[0][1].p_operation,result.id)
 client.rpc=async(name,args)=>{x.calls.push([name,args]);return {...x.ok,data:receipt}}
 await queue.synchronizeUploads(a)
 assert.deepEqual(await queue.queuedUploads(a),[])
 assert.deepEqual(x.calls.map(([,args])=>args.p_operation),[result.id,result.id])
 const next=await queue.enqueueChatPhoto(a,'general','Nog een foto',file)
 assert.equal(next.confirmed,true)
 await queue.synchronizeUploads(a)
 assert.deepEqual(await queue.queuedUploads(a),[])
})

test('offline incident stays queued until the same operation returns a valid receipt',async t=>{
 const x=setup(t)
 const payload={event_id:b,message:'Synthetic incident',urgency:'high'}
 const id=await queue.enqueue(a,'incident',payload)
 const subsequent=await queue.enqueue(a,'task',{assignment_id:receipt,status:'COMPLETED'})
 let result=null
 client.rpc=async(name,args)=>{
  x.calls.push([name,args])
  return {...x.ok,data:args.p_id===id?result:{id:receipt}}
 }
 x.net.onLine=true
 for(const [index,invalid] of [null,[],{}, {id:'pending'}].entries()){
  result=invalid
  await queue.synchronize(a)
  assert.deepEqual((await queue.queued(a)).map(row=>[row.id,row.attempts,row.payload]),[[id,index+1,payload]])
 }
 result={id:receipt}
 await queue.synchronize(a)
 assert.deepEqual(await queue.queued(a),[])
 const incidentCall=['upt_sync_operation',{p_id:id,p_type:'incident',p_payload:payload}]
 assert.deepEqual(x.calls,[incidentCall,['upt_sync_operation',{p_id:subsequent,p_type:'task',p_payload:{assignment_id:receipt,status:'COMPLETED'}}],...Array(4).fill(incidentCall)])
})

test('interrupted response retains operation and subsequent pending work, retry uses the same ID',async t=>{
 const x=setup(t)
 const first=await queue.enqueue(a,'incident',{message:'Offline'})
 const second=await queue.enqueue(a,'task',{assignment_id:receipt,status:'COMPLETED'})
 let replyLost=true
 client.rpc=async(name,args)=>{x.calls.push([name,args]);if(replyLost)throw Error('offline');return {...x.ok,data:{id:receipt}}}
 x.net.onLine=true
 await queue.synchronize(a)
 assert.deepEqual((await queue.queued(a)).map(row=>[row.id,row.attempts]),[[first,1],[second,0]])
 replyLost=false
 await queue.synchronize(a)
 assert.deepEqual(x.calls.map(([,args])=>args.p_id),[first,first,second])
 assert.deepEqual(await queue.queued(a),[])
})

test('online incident is locally confirmed before stalled session lookup and retains the same ID on upload failure',async t=>{
 const x=setup(t)
 x.net.onLine=true
 let sessionReply,entered
 const enteredAuth=new Promise(resolve=>{entered=resolve})
 const auth=client.auth.getUser
 client.auth.getUser=()=>new Promise(resolve=>{sessionReply=resolve;entered()})
 const id=await queue.enqueue(a,'incident',{message:'Synthetic incident'})
 const syncing=queue.synchronize(a)
 await enteredAuth
 try{
  assert.deepEqual((await queue.queued(a)).map(row=>row.id),[id])
  assert.deepEqual(x.calls,[])
  client.auth.getUser=auth
 }finally{sessionReply?.({data:{user:null},error:Error('connection interrupted')})}
 await assert.rejects(syncing,/SYNC_SESSION_MISMATCH/)
 assert.deepEqual((await queue.queued(a)).map(row=>row.id),[id])
 await queue.synchronize(a)
 assert.deepEqual(x.calls.map(([,args])=>args.p_id),[id])
 assert.deepEqual(await queue.queued(a),[])
})

test('online incident photo is locally confirmed even when the sync session fails',async t=>{
 const x=setup(t)
 x.net.onLine=true
 x.owner(null)
 const file=new File(['synthetic image'],'incident.png',{type:'image/png'})
 const id=await queue.enqueueIncidentPhoto(a,{message:'Synthetic incident'},file)
 const [pending]=await queue.queuedUploads(a)
 assert.equal(pending.id,id)
 assert.equal(pending.blob.size,file.size)
 assert.deepEqual(x.calls,[])
 // Observe the existing transfer attempt before resuming the local fixture.
 await assert.rejects(queue.synchronizeUploads(a),/UPLOAD_SESSION_MISMATCH/)
 assert.equal((await queue.queuedUploads(a))[0].id,id)
})

test('a refused time action blocks dependent time actions but not unrelated queued work',async t=>{
 const x=setup(t)
 const first=await queue.enqueue(a,'start_break',{})
 const dependent=await queue.enqueue(a,'stop_break',{break_id:receipt})
 const incident=await queue.enqueue(a,'incident',{})
 client.rpc=async(name,args)=>{x.calls.push([name,args]);return args.p_id===first?{error:{message:'conflict'}}:{...x.ok,data:{id:receipt}}}
 x.net.onLine=true
 await queue.synchronize(a)
 assert.deepEqual(x.calls.map(([,args])=>args.p_id),[first,incident])
 assert.deepEqual((await queue.queued(a)).map(row=>[row.id,row.attempts]),[[first,1],[dependent,0]])
 assert.equal(await queue.discardQueuedOperation(b,first),false)
 assert.equal(await queue.discardQueuedOperation(a,first),true)
 await queue.synchronize(a)
 assert.deepEqual(await queue.queued(a),[])
 await assert.rejects(queue.enqueue(a,'start_work',{}),/QR/)
})

test('malformed or mismatched pause receipts retain the original actions and preserve dependency order',async t=>{
 const x=setup(t)
 const breakId='10000000-0000-4000-8000-000000000004'
 const start=await queue.enqueue(a,'start_break',{session_id:receipt})
 const stop=await queue.enqueue(a,'stop_break',{break_id:breakId})
 const task=await queue.enqueue(a,'task',{assignment_id:receipt,status:'COMPLETED'})
 let startReceipt={id:'00000000-0000-0000-0000-000000000000'}
 let stopReceipt={id:receipt}
 client.rpc=async(name,args)=>{
  x.calls.push([name,args])
  return {...x.ok,data:args.p_id===start?startReceipt:args.p_id===stop?stopReceipt:{id:receipt}}
 }
 x.net.onLine=true
 await queue.synchronize(a)
 assert.deepEqual(x.calls.map(([,args])=>args.p_id),[start,task])
 assert.deepEqual((await queue.queued(a)).map(row=>[row.id,row.attempts]),[[start,1],[stop,0]])
 startReceipt={id:breakId}
 await queue.synchronize(a)
 assert.deepEqual((await queue.queued(a)).map(row=>[row.id,row.attempts]),[[stop,1]])
 stopReceipt={id:breakId}
 await queue.synchronize(a)
 assert.deepEqual(x.calls.map(([,args])=>args.p_id),[start,task,start,stop,stop])
 assert.deepEqual(await queue.queued(a),[])
})

test('offline operations stay on the device until the exact task, checklist and guest receipts arrive',async t=>{
 const x=setup(t)
 const ids=[
  await queue.enqueue(a,'task',{assignment_id:receipt,status:'COMPLETED'}),
  await queue.enqueue(a,'checklist_item',{item_id:receipt,complete:true}),
  await queue.enqueue(a,'guestlist_checkin',{entry_id:receipt,delta:1}),
  await queue.enqueue(a,'task',{status:'COMPLETED'}),
 ]
 let expectedReceipt=null
 client.rpc=async(name,args)=>{
  x.calls.push([name,args])
  return {...x.ok,data:expectedReceipt}
 }
 x.net.onLine=true
 for(const value of [null,{id:b},{id:'not an identifier'}]){
  expectedReceipt=value
  await queue.synchronize(a)
  assert.deepEqual((await queue.queued(a)).map(row=>row.id),ids)
 }
 expectedReceipt={id:receipt}
 await queue.synchronize(a)
 const [invalid]=await queue.queued(a)
 assert.equal(invalid.id,ids.at(-1))
 assert.equal(invalid.attempts,4)
 assert.deepEqual(x.calls.map(([,args])=>args.p_id),Array.from({length:4},()=>ids).flat())
})

test('an unconfirmed offline workplace transition blocks later time operations without preventing unrelated work',async t=>{
 const x=setup(t)
 const transit=await queue.enqueue(a,'transition',{session_id:b,workplace_id:receipt})
 const pause=await queue.enqueue(a,'start_break',{session_id:b})
 const sale=await queue.enqueue(a,'sale',{item_id:b,quantity:1,payment_method:'cash'})
 let committed=false
 client.rpc=async(name,args)=>{
  x.calls.push([name,args])
  return {...x.ok,data:committed?{id:receipt}:null}
 }
 x.net.onLine=true
 await queue.synchronize(a)
 assert.deepEqual(x.calls.map(([,args])=>args.p_id),[transit,sale])
 assert.deepEqual((await queue.queued(a)).map(row=>[row.id,row.attempts]),[[transit,1],[pause,0],[sale,1]])
 committed=true
 await queue.synchronize(a)
 assert.deepEqual(x.calls.map(([,args])=>args.p_id),[transit,sale,transit,pause,sale])
 assert.deepEqual(await queue.queued(a),[])
})

test('offline photo replay keeps an unconfirmed attachment and reuses its stored file on retry',async t=>{
 const x=setup(t)
 const file=new File(['synthetic image payload'],'local.png',{type:'image/png'})
 const {id,confirmed}=await queue.enqueueChatPhoto(a,'general','Foto',file)
 assert.equal(confirmed,false)
 let uploads=0, confirms=0
 client.storage.from=bucket=>{
  assert.equal(bucket,'chat-attachments')
  return {
   upload:async(path,bytes,options)=>{
    uploads++
    assert.equal(path,a+'/'+id+'.png')
    assert.deepEqual(bytes,new Uint8Array(await file.arrayBuffer()))
    assert.equal(options.upsert,false)
    return uploads===1?{...x.ok,data:{path,fullPath:bucket+'/'+path}}:{error:Error('already stored')}
   },
   list:async(folder,opts)=>{assert.equal(folder,a);assert.equal(opts.search,id+'.png');return {data:[{name:opts.search}],error:null}},
  }
 }
 client.rpc=async(name,args)=>{
  assert.equal(name,'upt_send_chat_photo_message_operation_v2')
  assert.equal(args.p_operation,id)
  confirms++
  return {...x.ok,data:confirms===1?'pending':receipt}
 }
 x.net.onLine=true
 await assert.rejects(queue.synchronizeUploads(a),/UPLOAD_SYNC_FAILED/)
 assert.deepEqual((await queue.queuedUploads(a)).map(row=>[row.id,row.attempts]),[[id,1]])
 await queue.synchronizeUploads(a)
 assert.equal(confirms,2)
 assert.deepEqual(await queue.queuedUploads(a),[])
})

test('offline photo acknowledgement recovers only when the upload status proves the exact object exists',async t=>{
 const x=setup(t)
 const file=new File(['synthetic image payload'],'local.png',{type:'image/png'})
 const {id}=await queue.enqueueChatPhoto(a,'general','Foto',file)
 let scanStatus
 client.storage.from=bucket=>{
  assert.equal(bucket,'chat-attachments')
  return {
   upload:async(path,_bytes,options)=>{
    assert.equal(path,a+'/'+id+'.png')
    assert.equal(options.upsert,false)
    return {error:Error('Lost storage acknowledgement')}
   },
   list:async()=>({data:null,error:Error('Not yet visible')}),
  }
 }
 client.rpc=async(name,args)=>{
  x.calls.push([name,args])
  if(name==='upt_upload_scan_status')return {...x.ok,data:scanStatus}
  assert.equal(name,'upt_send_chat_photo_message_operation_v2')
  assert.equal(args.p_operation,id)
  return {...x.ok,data:receipt}
 }
 x.net.onLine=true
 for(const result of ['unknown','infected']){
  scanStatus=result
  await assert.rejects(queue.synchronizeUploads(a),/UPLOAD_SYNC_FAILED/)
  assert.equal((await queue.queuedUploads(a))[0].id,id)
 }
 assert.deepEqual(x.calls.map(([name])=>name),['upt_upload_scan_status','upt_upload_scan_status'])
 scanStatus='pending'
 await queue.synchronizeUploads(a)
 assert.deepEqual(await queue.queuedUploads(a),[])
 const verify=['upt_upload_scan_status',{p_bucket:'chat-attachments',p_path:a+'/'+id+'.png'}]
 assert.deepEqual(x.calls.slice(0,3),[verify,verify,verify])
 assert.equal(x.calls[3][0],'upt_send_chat_photo_message_operation_v2')
})

test('a partial refresh keeps independent cached sections, and an authoritative empty refresh clears only its section',async t=>{
 const x=setup(t)
 await snapshots.saveOfflineBriefings(a,[{id:'briefing'}])
 await snapshots.saveOfflineTasks(a,[{id:'task'}])
 await snapshots.saveOfflineEmergency(a,[{event_id:'event'}])
 await snapshots.saveOfflineBrowseData(a,[{id:'event'}],[{id:'bar'}],[{id:'roster'}])
 await snapshots.saveOfflineOperationalData(a,[{id:'incident'}],[{id:'checklist'}],[{id:'stock'}],[{id:'issue'}])
 await snapshots.saveOfflineKnowledge(a,[{id:'guide'}])
 await snapshots.saveOfflineGuestlistAndSales(a,[{id:'guest'}],[{id:'sale'}])
 await snapshots.saveOfflineTasks(b,[{id:'other'}])
 await snapshots.saveOfflineTasks(a,[])
 const content=x.db.stores('uptilldawn-offline-content').get('content').rows
 assert.deepEqual(content.get(a),{userId:a,savedAt:content.get(a).savedAt,briefings:[{id:'briefing'}],tasks:[],emergency:[{event_id:'event'}],events:[{id:'event'}],workplaces:[{id:'bar'}],shifts:[{id:'roster'}],incidents:[{id:'incident'}],checklists:[{id:'checklist'}],inventoryItems:[{id:'stock'}],inventoryIssues:[{id:'issue'}],knowledge:[{id:'guide'}],guestlist:[{id:'guest'}],saleItems:[{id:'sale'}]})
 assert.deepEqual(content.get(b).tasks,[{id:'other'}])
})

test('document replacement and logout clear only the appropriate user’s content and document cache',async t=>{
 const x=setup(t)
 const doc=(userId,id)=>({key:userId+':'+id,userId,id,blob:new Blob([id])})
 await snapshots.replaceOfflineDocuments(a,[doc(a,'old')])
 await snapshots.replaceOfflineDocuments(b,[doc(b,'kept')])
 await snapshots.replaceOfflineDocuments(a,[doc(a,'new')])
 assert.deepEqual((await snapshots.loadOfflineDocuments(a)).map(row=>row.id),['new'])
 assert.equal(await (await snapshots.loadOfflineDocuments(a))[0].blob.text(),'new')
 await snapshots.saveOfflineTasks(a,[{id:'mine'}])
 await snapshots.saveOfflineTasks(b,[{id:'other'}])
 await snapshots.saveOperationsSnapshot({version:1,userId:a,savedAt:100,events:[],workplaces:[],shifts:[],activeSession:null,activeBreak:null,checkins:[]})
 await snapshots.clearOfflineIdentity()
 await snapshots.clearOfflineIdentity()
 assert.equal(x.db.stores('uptilldawn-offline-shell').get('meta').rows.has('activeUserId'),false)
 assert.equal(x.db.stores('uptilldawn-offline-content').get('content').rows.has(a),false)
 assert.deepEqual(await snapshots.loadOfflineDocuments(a),[])
 assert.deepEqual((await snapshots.loadOfflineDocuments(b)).map(row=>row.id),['kept'])
})

test('after an authenticated session changes during reconnect, the remaining work is not submitted',async t=>{
 const x=setup(t)
 const first=await queue.enqueue(a,'task',{assignment_id:receipt,status:'COMPLETED'})
 const second=await queue.enqueue(a,'incident',{message:'Second'})
 client.rpc=async(name,args)=>{
  x.calls.push([name,args])
  x.owner(b)
  return {...x.ok,data:{id:receipt}}
 }
 x.net.onLine=true
 await assert.rejects(queue.synchronize(a),/SYNC_SESSION_MISMATCH/)
 assert.deepEqual(x.calls.map(([,args])=>args.p_id),[first])
 assert.deepEqual((await queue.queued(a)).map(row=>[row.id,row.attempts]),[[second,0]])
 x.owner(a)
 await queue.synchronize(a)
 assert.deepEqual(x.calls.map(([,args])=>args.p_id),[first,second])
 assert.deepEqual(await queue.queued(a),[])
})

test('incident photo waits for an incident ID before storing or attaching the file',async t=>{
 const x=setup(t)
 const file=new File(['synthetic incident attachment'],'incident.png',{type:'image/png'})
 const id=await queue.enqueueIncidentPhoto(a,{message:'Offline'},file)
 const [pending]=await queue.queuedUploads(a)
 let incidentResult=null, attachmentResult=b, uploaded=false
 client.rpc=async(name,args)=>{
  x.calls.push([name,args])
  if(name==='upt_sync_operation')return {...x.ok,data:incidentResult}
  return {...x.ok,data:attachmentResult}
 }
 client.storage.from=bucket=>{
  assert.equal(bucket,'incident-photos')
  return {upload:async(path)=>{x.calls.push(['upload',path]);if(uploaded)return {error:Error('already stored')};uploaded=true;return {...x.ok,data:{path,fullPath:bucket+'/'+path}}},
   list:async(_folder,{search})=>({data:[{name:search}],error:null})}
 }
 x.net.onLine=true
 await assert.rejects(queue.synchronizeUploads(a),/Incident werd niet bevestigd/)
 const incident=['upt_sync_operation',{p_id:pending.payload.incident_operation_id,p_type:'incident',p_payload:{message:'Offline'}}]
 assert.deepEqual(x.calls,[incident])
 assert.equal((await queue.queuedUploads(a))[0].id,id)
 incidentResult={id:'pending'}
 await assert.rejects(queue.synchronizeUploads(a),/Incident werd niet bevestigd/)
 assert.deepEqual(x.calls,[incident,incident])
 incidentResult={id:receipt}
 await assert.rejects(queue.synchronizeUploads(a),/Incident werd niet bevestigd/)
 assert.deepEqual((await queue.queuedUploads(a)).map(row=>[row.id,row.attempts]),[[id,3]])
 attachmentResult=receipt
 await queue.synchronize(a)
 const attach=['upt_attach_incident_photo',{p_operation:id,p_incident:receipt,p_photo_path:pending.storagePath}]
 assert.deepEqual(x.calls,[incident,incident,incident,['upload',pending.storagePath],attach,
  incident,['upload',pending.storagePath],attach])
 assert.deepEqual(await queue.queuedUploads(a),[])
})

test('a chat stored during an active replay joins the same online drain without requiring focus or reconnect',async t=>{
 const x=setup(t)
 const first=await queue.enqueue(a,'message',{channel_id:'general',body:'First'})
 const entered=Promise.withResolvers(),reply=Promise.withResolvers(),secondStored=Promise.withResolvers()
 client.rpc=async(name,args)=>{
  x.calls.push([name,args])
  if(args.p_operation===first){entered.resolve();await reply.promise}
  return {...x.ok,data:receipt}
 }
 x.net.onLine=true
 const drain=queue.synchronize(a)
 await entered.promise
 window.addEventListener('crew-queue-change',()=>secondStored.resolve(),{once:true})
 const second=queue.enqueueChatText(a,{channel_id:'general',body:'Second'})
 await secondStored.promise
 reply.resolve()
 assert.equal(await second,true,'the online message must receive its own receipt')
 await drain
 assert.deepEqual(x.calls.map(([,args])=>args.p_body),['First','Second'])
 assert.deepEqual(await queue.queued(a),[])
})

test('a chat photo stored during an active upload is picked up once in order',async t=>{
 const x=setup(t)
 const file=new File(['synthetic image payload'],'local.png',{type:'image/png'})
 const first=await queue.enqueueChatPhoto(a,'general','First',file)
 assert.equal(first.confirmed,false)
 const entered=Promise.withResolvers(),reply=Promise.withResolvers(),secondStored=Promise.withResolvers()
 client.rpc=async(name,args)=>{
  x.calls.push([name,args])
  if(args.p_operation===first.id){entered.resolve();await reply.promise}
  return {...x.ok,data:receipt}
 }
 x.net.onLine=true
 const drain=queue.synchronizeUploads(a)
 await entered.promise
 window.addEventListener('crew-queue-change',()=>secondStored.resolve(),{once:true})
 const second=queue.enqueueChatPhoto(a,'general','Second',file)
 await secondStored.promise
 reply.resolve()
 assert.equal((await second).confirmed,true)
 await drain
 assert.deepEqual(x.calls.map(([,args])=>args.p_body),['First','Second'])
 assert.deepEqual(await queue.queuedUploads(a),[])
})

test('an uncertain chat stops the overlapping automatic drain without replaying either ID',async t=>{
 const x=setup(t)
 const first=await queue.enqueue(a,'message',{channel_id:'general',body:'First'})
 const entered=Promise.withResolvers(),reply=Promise.withResolvers(),secondStored=Promise.withResolvers()
 client.rpc=async(name,args)=>{
  x.calls.push([name,args])
  if(args.p_operation===first){entered.resolve();await reply.promise;return {...x.ok,data:'pending'}}
  return {...x.ok,data:receipt}
 }
 x.net.onLine=true
 const drain=queue.synchronize(a)
 await entered.promise
 window.addEventListener('crew-queue-change',()=>secondStored.resolve(),{once:true})
 const second=queue.enqueueChatText(a,{channel_id:'general',body:'Second'})
 await secondStored.promise
 reply.resolve()
 assert.equal(await second,false)
 await drain
 assert.deepEqual(x.calls.map(([,args])=>args.p_operation),[first])
 assert.deepEqual((await queue.queued(a)).map(row=>[row.payload.body,row.attempts]),[['First',1],['Second',0]])
})

test('empty drain batches do not call authentication or upload even while online',async t=>{
 const x=setup(t)
 x.net.onLine=true
 let authCalls=0
 client.auth.getUser=async()=>{authCalls++;throw new Error('an empty queue should not contact auth')}
 await queue.synchronize(a)
 await queue.synchronizeUploads(a)
 assert.equal(authCalls,0)
 assert.deepEqual(x.calls,[])
})

test('a blocked database upgrade rejects a chat submission and closes a late database handle',async t=>{
 const x=setup(t)
 const open=x.db.open
 let blockedRequest
 x.db.open=()=>blockedRequest={}
 const pending=queue.enqueueChatText(a,{channel_id:'general',body:'Offline draft'})
 let closed=0,transactions=0
 blockedRequest.onblocked?.()
 blockedRequest.result={close(){closed++},transaction(){transactions++;throw new Error('an abandoned request must not write')}}
 blockedRequest.onsuccess?.()
 await assert.rejects(pending,/OFFLINE_QUEUE_DATABASE_BLOCKED/)
 assert.equal(closed,1)
 assert.equal(transactions,0)
 assert.deepEqual(x.notifications,[])
 x.db.open=open
 assert.deepEqual(await queue.queued(a),[])
})

test('a queued database open with no event expires and cannot continue a late write',async t=>{
 const x=setup(t)
 t.mock.timers.enable({apis:['setTimeout']})
 let request
 x.db.open=()=>request={}
 const pending=queue.enqueueChatText(a,{channel_id:'general',body:'Offline draft'})
 const rejected=assert.rejects(pending,/OFFLINE_QUEUE_DATABASE_TIMEOUT/)
 t.mock.timers.tick(2_500)
 await rejected
 let upgradeAborted=0
 request.transaction={abort(){upgradeAborted++}}
 request.result={get objectStoreNames(){throw Error('abandoned upgrade must not inspect or change stores')}}
 request.onupgradeneeded()
 assert.equal(upgradeAborted,1)
 request.onerror()
 assert.deepEqual(x.notifications,[])
})

for(const kind of ['incident','photo']){
 for(const firstSucceeds of [true,false]){
  test(`new ${kind} queued during sync ${firstSucceeds?'is picked up after confirmation':'does not retrigger an unconfirmed pass'}`,async t=>{
   const x=setup(t)
   const photo=new File(['synthetic image content'],'incident.png',{type:'image/png'})
   const queueIncident=message=>kind==='photo'
    ?queue.enqueueIncidentPhoto(a,{message},photo)
    :queue.enqueue(a,'incident',{message})
   const sync=()=>kind==='photo'?queue.synchronizeUploads(a):queue.synchronize(a)
   const list=()=>kind==='photo'?queue.queuedUploads(a):queue.queued(a)
   const first=await queueIncident('first')
   const reached=Promise.withResolvers()
   const reply=Promise.withResolvers()
   const incidentCalls=[]
   client.rpc=async(name,args)=>{
    if(name==='upt_attach_incident_photo')return {...x.ok,data:receipt}
    assert.equal(name,'upt_sync_operation')
    assert.equal(args.p_type,'incident')
    incidentCalls.push(args.p_payload.message)
    if(incidentCalls.length===1){reached.resolve();return reply.promise}
    return {...x.ok,data:{id:receipt}}
   }
   x.net.onLine=true
   const syncing=sync()
   const completed=kind==='photo'&&!firstSucceeds?assert.rejects(syncing,/UPLOAD_SYNC_FAILED/):syncing
   await reached.promise
   let second
   try{
    second=await queueIncident('second')
    assert.notEqual(first,second)
    assert.deepEqual(new Set((await list()).map(entry=>entry.id)),new Set([first,second]))
    assert.deepEqual(incidentCalls,['first'])
   }finally{
    reply.resolve({...x.ok,data:firstSucceeds?{id:receipt}:null})
   }
   await completed
   assert.deepEqual(incidentCalls,firstSucceeds?['first','second']:['first'])
   assert.deepEqual((await list()).map(entry=>[entry.id,entry.attempts]),firstSucceeds?[]:[[first,1],[second,0]])
  })
 }
}

function queueWriteFixture(t,mode){
 const actions=[]
 let row,expire,tx
 let closed=0,abortCount=0
 const naturalTimeout=globalThis.setTimeout
 t.mock.method(globalThis,'setTimeout',(fn,delay,...args)=>{
  if(delay===3500){expire=()=>fn(...args);return naturalTimeout(()=>{},60_000)}
  return naturalTimeout(fn,delay,...args)
 })
 Object.defineProperty(globalThis,'indexedDB',{configurable:true,value:{open(){
  const request={result:{close(){closed++},transaction(store,mode){
   assert.equal(store,'operations');assert.equal(mode,'readwrite')
   tx={error:null,objectStore(){return {put(value){if(actions.includes('put-error'))throw Error('fixture write rejected');row=value}}},abort(){
    abortCount++
    if(actions.includes('committing'))throw new DOMException('Already committing','InvalidStateError')
    row=undefined
    queueMicrotask(()=>tx.onabort())
   }}
   return tx
  }}}
  queueMicrotask(()=>request.onsuccess())
  return request
 }}})
 if(mode)actions.push(mode)
 return {ready:async()=>{await new Promise(r=>setImmediate(r));assert.equal(typeof expire,'function')},
  expire:()=>expire(),complete:()=>tx.oncomplete(),row:()=>row,closed:()=>closed,abortCount:()=>abortCount}
}

test('a held local incident write is only failed after IndexedDB confirms its abort',async t=>{
 const x=setup(t),f=queueWriteFixture(t)
 const result=queue.enqueue(a,'incident',{message:'Fictional incident'})
 await f.ready();assert.equal(f.row().payload.message,'Fictional incident')
 f.expire()
 await assert.rejects(result,/OFFLINE_QUEUE_WRITE_TIMEOUT/)
 assert.equal(f.abortCount(),1);assert.equal(f.row(),undefined);assert.equal(f.closed(),1)
 assert.deepEqual(x.calls,[]);assert.deepEqual(x.notifications,[])
})

test('a local incident write already committing must wait for its real receipt',async t=>{
 const x=setup(t),f=queueWriteFixture(t,'committing')
 let settled=false
 const result=queue.enqueue(a,'incident',{message:'Fictional incident'}).finally(()=>{settled=true})
 await f.ready();f.expire();await new Promise(r=>setImmediate(r))
 assert.equal(f.abortCount(),1);assert.equal(settled,false);assert.equal(f.closed(),0)
 assert.deepEqual(x.notifications,[])
 f.complete()
 assert.equal(await result,f.row().id);assert.equal(f.closed(),1)
 assert.deepEqual(x.calls,[]);assert.deepEqual(x.notifications,['changed'])
})

test('a synchronous local put failure never reports an incident stored',async t=>{
 const x=setup(t),f=queueWriteFixture(t,'put-error')
 await assert.rejects(queue.enqueue(a,'incident',{message:'Fictional incident'}),/fixture write rejected/)
 assert.equal(f.abortCount(),1);assert.equal(f.row(),undefined);assert.equal(f.closed(),1)
 assert.deepEqual(x.calls,[]);assert.deepEqual(x.notifications,[])
})

test('offline messages and incidents are retained unless a receipt confirms a non-empty ID',async t=>{
 const x=setup(t)
 const chat=await queue.enqueue(a,'message',{channel_id:'general',body:'Offline fixture'})
 const incident=await queue.enqueue(a,'incident',{message:'Offline fixture'})
 const nil='00000000-0000-0000-0000-000000000000'
 let mode='missing'
 client.rpc=async(name,args)=>{
  const id=args.p_operation??args.p_id
  x.calls.push(id)
  const value=mode==='nil'?nil:receipt
  const data=id===chat?value:{id:value}
  return mode==='missing'?{data}:{data,error:null}
 }
 x.net.onLine=true
 await queue.synchronize(a)
 assert.deepEqual((await queue.queued(a)).map(row=>[row.id,row.attempts]),[[chat,1],[incident,1]])
 mode='nil'
 await queue.synchronize(a)
 assert.deepEqual((await queue.queued(a)).map(row=>[row.id,row.attempts]),[[chat,2],[incident,1]])
 mode='valid'
 await queue.synchronize(a)
 assert.deepEqual(await queue.queued(a),[])
 assert.deepEqual(x.calls,[chat,incident,chat,chat,incident])
})

test('queued photos and incident preparation need explicit success before being removed or attached',async t=>{
 const x=setup(t)
 const file=new File(['fixture image'],'photo.png',{type:'image/png'})
 const chat=await queue.enqueueChatPhoto(a,'general','Foto',file)
 const incident=await queue.enqueueIncidentPhoto(a,{message:'Offline fixture'},file)
 const nil='00000000-0000-0000-0000-000000000000'
 let valid=false
 client.rpc=async(name,args)=>{
  x.calls.push([name,args])
  if(name==='upt_sync_operation')return valid?{data:{id:receipt},error:null}:{data:{id:receipt}}
  return {data:valid?receipt:nil,error:null}
 }
 x.net.onLine=true
 await assert.rejects(queue.synchronizeUploads(a),/UPLOAD_SYNC_FAILED/)
 assert.deepEqual((await queue.queuedUploads(a)).map(row=>row.id),[chat.id,incident])
 assert.deepEqual(x.calls.map(([name])=>name),['upt_send_chat_photo_message_operation_v2','upt_sync_operation'])
 valid=true
 await queue.synchronizeUploads(a)
 assert.deepEqual(await queue.queuedUploads(a),[])
 assert.deepEqual(x.calls.map(([name])=>name),['upt_send_chat_photo_message_operation_v2','upt_sync_operation',
  'upt_send_chat_photo_message_operation_v2','upt_sync_operation','upt_attach_incident_photo'])
})

test('offline photos are never sent on a missing or contradictory storage receipt alone',async t=>{
 const x=setup(t)
 const {id}=await queue.enqueueChatPhoto(a,'general','Foto',new File(['fixture'],'photo.png',{type:'image/png'}))
 const filename=id+'.png',path=a+'/'+filename
 let expected,list,scan
 client.storage.from=bucket=>({
  upload:async(actual)=>{assert.equal(actual,path);return expected},
  list:async(folder,opts)=>{assert.deepEqual([bucket,folder,opts.search],['chat-attachments',a,filename]);return list},
 })
 client.rpc=async(name,args)=>{
  x.calls.push([name,args])
  if(name==='upt_upload_scan_status')return scan
  assert.equal(name,'upt_send_chat_photo_message_operation_v2')
  assert.equal(args.p_operation,id)
  assert.equal(args.p_attachment_path,path)
  return {...x.ok,data:receipt}
 }
 x.net.onLine=true
 const exact={path,fullPath:'chat-attachments/'+path}
 for(const [response,listing,status] of [
  [{data:null,error:null},{data:[],error:null},{data:'unknown',error:null}],
  [{data:{path},error:null},{data:[null,{name:'prefix-'+filename}],error:null},{}],
  [{data:{path,fullPath:'chat-attachments/another-file'},error:null},{data:[{name:filename}]},{data:'pending'}],
  [{data:exact,error:undefined},{data:{name:filename},error:null},{data:'clean',error:{code:'FIXTURE'}}],
 ]){
  expected=response;list=listing;scan=status
  await assert.rejects(queue.synchronizeUploads(a),/UPLOAD_STORAGE_UNCONFIRMED/)
  assert.equal((await queue.queuedUploads(a))[0].id,id)
 }
 assert.deepEqual(x.calls.map(([name])=>name),Array(4).fill('upt_upload_scan_status'))
 list={error:null,data:[{name:filename}]}
 await queue.synchronizeUploads(a)
 assert.deepEqual(x.calls.map(([name])=>name),[...Array(4).fill('upt_upload_scan_status'),'upt_send_chat_photo_message_operation_v2'])
 assert.deepEqual(await queue.queuedUploads(a),[])
})

test('unreadable offline photos remain queued until the stored bytes are usable',async t=>{
 const x=setup(t)
 const {id}=await queue.enqueueChatPhoto(a,'general','Foto',new File(['fixture'],'photo.png',{type:'image/png'}))
 const rows=x.db.stores('uptilldawn-operations').get('uploads').rows
 const original=rows.get(id)
 x.net.onLine=true
 for(const blob of [null,new Blob()]){
  rows.set(id,{...original,blob})
  await assert.rejects(queue.synchronizeUploads(a),/UPLOAD_LOCAL_FILE_EMPTY/)
  assert.equal((await queue.queuedUploads(a))[0].id,id)
  assert.deepEqual(x.calls,[])
 }
 rows.set(id,{...original,blob:new Blob([new Uint8Array([1,2,3])], {type:'image/png'})})
 client.rpc=async(name,args)=>{
  x.calls.push([name,args])
  return {...x.ok,data:receipt}
 }
 await queue.synchronizeUploads(a)
 assert.deepEqual(x.calls.map(([name,args])=>[name,args.p_operation]),[['upt_send_chat_photo_message_operation_v2',id]])
 assert.deepEqual(await queue.queuedUploads(a),[])
})

test('a stalled offline chat photo read releases the queue and ignores late bytes',async t=>{
 const x=setup(t)
 const {id}=await queue.enqueueChatPhoto(a,'general','Foto',new File(['fixture'],'photo.png',{type:'image/png'}))
 const original=x.db.stores('uptilldawn-operations').get('uploads').rows.get(id)
 const stalled=Promise.withResolvers(),started=Promise.withResolvers()
 let reads=0
 const read=Blob.prototype.arrayBuffer
 t.mock.method(Blob.prototype,'arrayBuffer',function(){
  if(++reads===1){started.resolve();return stalled.promise}
  return read.call(this)
 })
 const uploads=[]
 client.storage.from=bucket=>({
  upload:async(path,bytes,options)=>{uploads.push({path,bytes,options});return {...x.ok,data:{path,fullPath:bucket+'/'+path}}},
 })
 client.rpc=async(name,args)=>{x.calls.push([name,args]);return {...x.ok,data:receipt}}
 x.net.onLine=true
 t.mock.timers.enable({apis:['setTimeout']})
 const first=assert.rejects(queue.synchronizeUploads(a),/UPLOAD_SYNC_FAILED:Request timed out/)
 await started.promise
 assert.deepEqual(uploads,[])
 t.mock.timers.tick(4100)
 try{
  const stalledTooLong=(async()=>{for(let turn=0;turn<20;turn++)await new Promise(resolve=>setImmediate(resolve));return 'still waiting'})()
  assert.notEqual(await Promise.race([first,stalledTooLong]),'still waiting')
 }finally{stalled.resolve(new Uint8Array([0]).buffer)}
 await new Promise(resolve=>setImmediate(resolve))
 assert.deepEqual(uploads,[])
 assert.deepEqual(x.calls,[])
 assert.deepEqual((await queue.queuedUploads(a)).map(row=>[row.id,row.attempts,row.storagePath]),[[id,1,original.storagePath]])
 await queue.synchronizeUploads(a)
 assert.deepEqual(uploads.map(upload=>[upload.path,Buffer.from(upload.bytes).toString(),upload.options.upsert]),[[original.storagePath,'fixture',false]])
 assert.deepEqual(x.calls.map(([name,args])=>[name,args.p_operation]),[['upt_send_chat_photo_message_operation_v2',id]])
 assert.deepEqual(await queue.queuedUploads(a),[])
})

for(const [kind,authIndex] of [['task',1],['task',2],['photo',2],['photo',3]]){
 test(`stalled session read ${authIndex} for queued ${kind} releases retry and cannot write later`,async t=>{
  const x=setup(t)
  const id=kind==='photo'
   ?await queue.enqueueIncidentPhoto(a,{message:'Fixture'},new File(['fixture photo'],'offline.png',{type:'image/png'}))
   :await queue.enqueue(a,'task',{assignment_id:receipt,status:'COMPLETED'})
  const read=()=>kind==='photo'?queue.queuedUploads(a):queue.queued(a)
  const sync=()=>kind==='photo'?queue.synchronizeUploads(a):queue.synchronize(a)
  const missed=Promise.withResolvers(),reply=Promise.withResolvers()
  const original=client.auth.getUser
  let authReads=0,uploaded=0
  client.auth.getUser=()=>{
   if(++authReads===authIndex){missed.resolve();return reply.promise}
   return original()
  }
  client.storage.from=bucket=>({
   upload:async path=>{++uploaded;return {...x.ok,data:{path,fullPath:bucket+'/'+path}}},
   list:async()=>({...x.ok,data:[]}),
  })
  client.rpc=async(name,args)=>{x.calls.push([name,args]);return {...x.ok,data:name==='upt_attach_incident_photo'?receipt:{id:receipt}}}
  x.net.onLine=true
  t.mock.timers.enable({apis:['setTimeout']})
  const first=sync()
  const firstResult=first.then(()=>null,error=>error)
  await missed.promise
  t.mock.timers.tick(4500)
  try{
   const sentinel=(async()=>{for(let turn=0;turn<20;turn++)await new Promise(resolve=>setImmediate(resolve));return 'still-waiting'})()
   assert.notEqual(await Promise.race([firstResult,sentinel]),'still-waiting')
   const stored=await read()
   assert.deepEqual(stored.map(row=>row.id),[id])
   assert.equal(uploaded,0)
   assert.equal(x.calls.length,kind==='photo'&&authIndex===3?1:0)
  }finally{
   reply.resolve(await original())
   await firstResult
  }
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(uploaded,0)
  assert.deepEqual((await read()).map(row=>row.id),[id])
  await sync()
  assert.deepEqual(await read(),[])
  assert.equal(uploaded,kind==='photo'?1:0)
 })
}

test('a late chat photo acknowledgement leaves the same file queued and retries with the original operation',async t=>{
 const x=setup(t)
 const file=new File(['fixture photo'],'offline.png',{type:'image/png'})
 const queued=await queue.enqueueChatPhoto(a,'general','Offline draft',file)
 x.net.onLine=true
 const entered=Promise.withResolvers(),reply=Promise.withResolvers()
 let abortSignal,disableRetries
 client.rpc=(name,args)=>{
  x.calls.push([name,args])
  return {
   retry(enabled){disableRetries=enabled;return this},
   abortSignal(signal){abortSignal=signal;return this},
   then(resolve,reject){entered.resolve();return reply.promise.then(resolve,reject)},
  }
 }
 t.mock.timers.enable({apis:['setTimeout']})
 const first=queue.synchronizeUploads(a)
 const firstResult=first.then(()=>null,error=>error)
 await entered.promise
 t.mock.timers.tick(8500)
 try{
  const sentinel=(async()=>{for(let turn=0;turn<20;turn++)await new Promise(resolve=>setImmediate(resolve));return 'still-waiting'})()
  const settled=await Promise.race([firstResult,sentinel])
  assert.match(String(settled),/UPLOAD_SYNC_FAILED/)
  assert.equal(abortSignal.aborted,true)
  assert.equal(disableRetries,false)
 }finally{
  reply.resolve({...x.ok,data:receipt})
  await firstResult
 }
 assert.deepEqual((await queue.queuedUploads(a)).map(row=>[row.id,row.attempts]),[[queued.id,1]])
 client.rpc=async(name,args)=>{x.calls.push([name,args]);return {...x.ok,data:receipt}}
 await queue.synchronizeUploads(a)
 assert.deepEqual(await queue.queuedUploads(a),[])
 assert.deepEqual(x.calls.map(([name,args])=>[name,args.p_operation]),Array(2).fill(['upt_send_chat_photo_message_operation_v2',queued.id]))
})

test('a late storage upload cannot send a chat photo, and retry uses its original non-overwriting path',async t=>{
 const x=setup(t)
 const queued=await queue.enqueueChatPhoto(a,'general','Same pending photo',new File(['fixture photo'],'offline.png',{type:'image/png'}))
 x.net.onLine=true
 const entered=Promise.withResolvers(),reply=Promise.withResolvers()
 const paths=[]
 let existing=false
 client.storage.from=bucket=>({
  upload:async(path,_body,options)=>{
   paths.push([path,options.upsert])
   if(!existing){entered.resolve();return reply.promise}
   return {data:null,error:{message:'already exists'}}
  },
  list:async(folder,{search})=>{
   assert.equal(folder,a)
   assert.equal(bucket,'chat-attachments')
   return {data:existing?[{name:search}]:[],error:null}
  },
 })
 client.rpc=async(name,args)=>{x.calls.push([name,args]);return {...x.ok,data:receipt}}
 t.mock.timers.enable({apis:['setTimeout']})
 const firstResult=queue.synchronizeUploads(a).then(()=>null,error=>error)
 await entered.promise
 t.mock.timers.tick(13000)
 try{
  const sentinel=(async()=>{for(let turn=0;turn<20;turn++)await new Promise(resolve=>setImmediate(resolve));return 'still-waiting'})()
  assert.match(String(await Promise.race([firstResult,sentinel])),/UPLOAD_SYNC_FAILED/)
 }finally{
  existing=true
  reply.resolve({...x.ok,data:{path:paths[0][0],fullPath:'chat-attachments/'+paths[0][0]}})
  await firstResult
 }
 assert.deepEqual(x.calls,[])
 assert.deepEqual((await queue.queuedUploads(a)).map(row=>[row.id,row.attempts]),[[queued.id,1]])
 await queue.synchronizeUploads(a)
 assert.deepEqual(paths,Array(2).fill([a+'/'+queued.id+'.png',false]))
 assert.deepEqual(x.calls.map(([name,args])=>[name,args.p_operation]),[['upt_send_chat_photo_message_operation_v2',queued.id]])
 assert.deepEqual(await queue.queuedUploads(a),[])
})

for(const kind of ['operation','upload'])test('a late failed '+kind+' replay does not restore an explicitly discarded local row',async t=>{
 const x=setup(t),upload=kind==='upload'
 const id=upload?(await queue.enqueueChatPhoto(a,'general','Discard while confirming',
  new File(['fixture photo'],'offline.png',{type:'image/png'}))).id:
  await queue.enqueue(a,'task',{assignment_id:receipt,status:'COMPLETED'})
 const entered=Promise.withResolvers(),reply=Promise.withResolvers()
 client.rpc=async(name,args)=>{
  x.calls.push([name,args])
  entered.resolve()
  return reply.promise
 }
 x.net.onLine=true
 const replay=(upload?queue.synchronizeUploads(a):queue.synchronize(a)).then(()=>null,error=>error)
 const read=()=>upload?queue.queuedUploads(a):queue.queued(a)
 try{
  await entered.promise
  assert.equal(await (upload?queue.discardQueuedUpload(a,id):queue.discardQueuedOperation(a,id)),true)
  assert.deepEqual(await read(),[])
  reply.resolve({data:null,error:{code:'PGRST000',message:'fixture connection unavailable'}})
  const result=await replay
  if(upload)assert.match(result?.message,/UPLOAD_SYNC_FAILED/)
  else assert.equal(result,null)
  assert.deepEqual(await read(),[],'late acknowledgement failure must not recreate the deleted row')
  assert.deepEqual(x.calls.map(([name,args])=>[name,upload?args.p_operation:args.p_id]),
   [[upload?'upt_send_chat_photo_message_operation_v2':'upt_sync_operation',id]])
  await (upload?queue.synchronizeUploads(a):queue.synchronize(a))
  assert.equal(x.calls.length,1,'an explicitly discarded row must not be sent again')
 }finally{
  reply.resolve({data:null,error:{code:'PGRST000',message:'fixture connection unavailable'}})
  await replay
 }
})

test('discarding the same locally queued photo twice emits one change and leaves other work pending',async t=>{
 const x=setup(t)
 const file=new File(['fixture photo'],'guestlist.png',{type:'image/png'})
 const local=await queue.enqueueChatPhoto(a,'general','Discard this draft',file)
 const keep=await queue.enqueueIncidentPhoto(a,{message:'Keep this report'},file)
 const previous=x.notifications.length
 assert.equal(await queue.discardQueuedUpload(a,local.id),true)
 assert.equal(await queue.discardQueuedUpload(a,local.id),false)
 assert.deepEqual((await queue.queuedUploads(a)).map(row=>row.id),[keep])
 assert.equal(x.notifications.length,previous+1)
 assert.deepEqual(x.calls,[])
})

test('queued photo preserves reply and mentions and finishes only after connectivity returns',async t=>{
 const x=setup(t)
 const picture=new File(['fixture photo'],'stage.png',{type:'image/png'})
 const {id,confirmed}=await queue.enqueueChatPhoto(a,'general','Stage update',picture,receipt,[b])
 assert.equal(confirmed,false)
 await queue.synchronizeUploads(a)
 assert.deepEqual(x.calls,[])
 assert.equal((await queue.queuedUploads(a))[0].id,id)
 x.net.onLine=true
 client.rpc=async(name,args)=>{
  x.calls.push([name,args])
  return {...x.ok,data:receipt}
 }
 await queue.synchronizeUploads(a)
 assert.deepEqual(x.calls,[['upt_send_chat_photo_message_operation_v2',{
  p_operation:id,p_channel:'general',p_body:'Stage update',p_attachment_path:a+'/'+id+'.png',
  p_reply_to:receipt,p_mention_ids:[b],
 }]])
 assert.deepEqual(await queue.queuedUploads(a),[])
})

test('an incident photo survives an explicit attachment rejection and reuses the saved incident and file reference on retry',async t=>{
 const x=setup(t)
 const photo=new File(['fixture evidence'],'report.png',{type:'image/png'})
 const id=await queue.enqueueIncidentPhoto(a,{message:'Gate check'},photo)
 let attachment='declined'
 client.rpc=async(name,args)=>{
  x.calls.push([name,args])
  if(name==='upt_sync_operation')return {...x.ok,data:{id:receipt}}
  assert.equal(name,'upt_attach_incident_photo')
  if(attachment==='declined')return {data:null,error:{message:'That incident is not ready to receive the image'}}
  return {...x.ok,data:attachment==='different'?b:receipt}
 }
 x.net.onLine=true
 for(const status of ['declined','different']){
  attachment=status
  await assert.rejects(queue.synchronizeUploads(a),/UPLOAD_SYNC_FAILED/)
  const [pending]=await queue.queuedUploads(a)
  assert.equal(pending.id,id)
  assert.equal(pending.attempts,status==='declined'?1:2)
  assert.match(pending.error,/Bestand niet verwerkt/)
 }
 attachment='confirmed'
 await queue.synchronizeUploads(a)
 assert.deepEqual(await queue.queuedUploads(a),[])
 assert.deepEqual(x.calls,[...x.calls.slice(0,2),...x.calls.slice(0,2),...x.calls.slice(0,2)])
 assert.deepEqual(x.calls[1],['upt_attach_incident_photo',{
  p_operation:id,p_incident:receipt,p_photo_path:a+'/'+id+'.png',
 }])
})

test('historical clock work is left for QR correction when the offline queue drains other work',async t=>{
 const x=setup(t)
 const taskId=await queue.enqueue(a,'task',{assignment_id:receipt,status:'COMPLETED'})
 const rows=x.db.stores('uptilldawn-operations').get('operations').rows
 rows.set(receipt,{id:receipt,userId:a,type:'start_work',payload:{},createdAt:0,attempts:0})
 x.net.onLine=true
 await queue.synchronize(a)
 const [history]=await queue.queued(a)
 assert.equal(history.id,receipt)
 assert.equal(history.attempts,0)
 assert.match(history.error,/QR-workflow/)
 await queue.synchronize(a)
 assert.deepEqual(x.calls,[['upt_sync_operation',{p_id:taskId,p_type:'task',p_payload:{assignment_id:receipt,status:'COMPLETED'}}]])
 assert.deepEqual(await queue.queued(a),[history])
})

test('ordinary online enqueue returns its local operation ID after emitting and completing its first drain',async t=>{
 const x=setup(t)
 x.net.onLine=true
 const id=await queue.enqueue(a,'task',{assignment_id:receipt,status:'COMPLETED'})
 assert.deepEqual(x.calls,[['upt_sync_operation',{p_id:id,p_type:'task',p_payload:{assignment_id:receipt,status:'COMPLETED'}}]])
 assert.deepEqual(await queue.queued(a),[])
 assert.ok(x.notifications.length>=2)
})

test('offline pause stop only clears after a specific break or a recorded offline start is confirmed',async t=>{
 const x=setup(t)
 const unknown=await queue.enqueue(a,'stop_break',{})
 const invalid=await queue.enqueue(a,'stop_break',{break_operation_id:'unreadable-draft-reference'})
 const related=await queue.enqueue(a,'stop_break',{break_id:null,break_operation_id:b})
 x.net.onLine=true
 await queue.synchronize(a)
 assert.deepEqual((await queue.queued(a)).map(row=>[row.id,row.attempts]),[[unknown,1],[invalid,0],[related,0]])
 assert.equal(await queue.discardQueuedOperation(a,unknown),true)
 await queue.synchronize(a)
 assert.deepEqual((await queue.queued(a)).map(row=>[row.id,row.attempts]),[[invalid,1],[related,0]])
 assert.equal(await queue.discardQueuedOperation(a,invalid),true)
 await queue.synchronize(a)
 assert.deepEqual(x.calls.map(([,args])=>[args.p_id,args.p_payload]),[
  [unknown,{}],[invalid,{break_operation_id:'unreadable-draft-reference'}],
  [related,{break_id:null,break_operation_id:b}],
 ])
 assert.deepEqual(await queue.queued(a),[])
})

test('a queued checklist update is still locally acknowledged when the session briefly cannot be read',async t=>{
 const x=setup(t)
 const signedIn=client.auth.getUser
 x.net.onLine=true
 client.auth.getUser=async()=>{throw new Error('temporary fixture read interruption')}
 const id=await queue.enqueue(a,'checklist_item',{item_id:receipt,done:true})
 assert.deepEqual((await queue.queued(a)).map(row=>[row.id,row.attempts]),[[id,0]])
 assert.deepEqual(x.calls,[])
 client.auth.getUser=signedIn
 await queue.synchronize(a)
 assert.deepEqual(x.calls,[['upt_sync_operation',{p_id:id,p_type:'checklist_item',p_payload:{item_id:receipt,done:true}}]])
 assert.deepEqual(await queue.queued(a),[])
})

test('an unrelated photo interruption does not make an already synced checklist update look unsaved',async t=>{
 const x=setup(t)
 const photo=await queue.enqueueChatPhoto(a,'crew','',new File(['fixture media'],'photo.png',{type:'image/png'}))
 client.storage.from=()=>({
  upload:async()=>({data:null,error:new Error('fixture storage unavailable')}),
  list:async()=>({data:[],error:null}),
 })
 x.net.onLine=true
 const id=await queue.enqueue(a,'checklist_item',{item_id:receipt,done:true})
 assert.deepEqual(await queue.queued(a),[])
 assert.equal((await queue.queuedUploads(a))[0].id,photo.id)
 assert.deepEqual(x.calls.filter(([name])=>name==='upt_sync_operation'),[
  ['upt_sync_operation',{p_id:id,p_type:'checklist_item',p_payload:{item_id:receipt,done:true}}],
 ])
})

test('older offline photo drafts send without an optional caption, and a disconnection preserves the next photo',async t=>{
 const x=setup(t)
 const png=new File(['fixture'],'photo.png',{type:'image/png'})
 const first=await queue.enqueueChatPhoto(a,'general','Originally entered',png)
 const second=await queue.enqueueChatPhoto(a,'general','Follow-up',png)
 const rows=x.db.stores('uptilldawn-operations').get('uploads').rows
 const draft=rows.get(first.id)
 delete draft.payload.body
 delete draft.payload.mention_ids
 draft.createdAt-=1000
 client.rpc=async(name,args)=>{
  x.calls.push([name,args])
  if(args.p_operation===first.id)x.net.onLine=false
  return {...x.ok,data:receipt}
 }
 x.net.onLine=true
 await queue.synchronizeUploads(a)
 assert.deepEqual(x.calls,[['upt_send_chat_photo_message_operation_v2',{
  p_operation:first.id,p_channel:'general',p_body:'',p_attachment_path:a+'/'+first.id+'.png',
  p_reply_to:undefined,p_mention_ids:[],
 }]])
 assert.deepEqual((await queue.queuedUploads(a)).map(row=>[row.id,row.attempts]),[[second.id,0]])
 x.net.onLine=true
 await queue.synchronizeUploads(a)
 assert.deepEqual(x.calls.map(([,args])=>[args.p_operation,args.p_body]),[[first.id,''],[second.id,'Follow-up']])
 assert.deepEqual(await queue.queuedUploads(a),[])
})

test('queued photo upload stops without recording a failed attempt when its sign-in expires between storage steps',async t=>{
 const x=setup(t)
 const {id}=await queue.enqueueChatPhoto(a,'general','Fixture',new File(['fixture'],'photo.png',{type:'image/png'}))
 let writes=0,lists=0
 client.rpc=async(name,args)=>{
  assert.equal(name,'upt_send_chat_photo_message_operation_v2')
  x.calls.push([name,args])
  return {...x.ok,data:receipt}
 }
 client.storage.from=bucket=>({
  upload:async path=>{
   writes++
   if(writes===1){
    x.owner(null)
    return {data:null,error:{message:'Offline acknowledgement lost'}}
   }
   return {data:{path,fullPath:bucket+'/'+path},error:null}
  },
  list:async()=>{lists++;return {...x.ok,data:[]}},
 })
 x.net.onLine=true
 await assert.rejects(queue.synchronizeUploads(a),/UPLOAD_SESSION_MISMATCH/)
 assert.deepEqual((await queue.queuedUploads(a)).map(row=>[row.id,row.attempts]),[[id,0]])
 assert.deepEqual(x.calls,[])
 assert.equal(lists,0)
 x.owner(a)
 await queue.synchronizeUploads(a)
 assert.deepEqual(x.calls.map(([,args])=>args.p_operation),[id])
 assert.deepEqual(await queue.queuedUploads(a),[])
})

test('Original offline sale remains visible until an exact nonempty ledger receipt is observed',async t=>{
 const x=setup(t)
 const settlement={item_id:receipt,quantity:1,payment_method:'cash'}
 const id=await queue.enqueue(a,'sale',settlement)
 let reply
 client.rpc=async(name,args)=>{
  x.calls.push([name,args])
  return reply
 }
 x.net.onLine=true
 for(const [retry,data] of [
  [1,null],[2,[]],[3,{id:'00000000-0000-0000-0000-000000000000'}],
  [4,{id:5}],[5,{id:receipt,errorMessage:'Unrelated optional information',status:'recorded'}],
 ]){
  reply={data,error:null}
  await queue.synchronize(a)
  assert.deepEqual(x.calls.at(-1),['upt_sync_operation',{p_id:id,p_type:'sale',p_payload:settlement}])
  const entries=await queue.queued(a)
  if(retry===5)assert.deepEqual(entries,[])
  else assert.deepEqual(entries.map(row=>[row.id,row.attempts,row.payload]),[[id,retry,settlement]])
 }
 assert.equal(x.calls.length,5,'only the user-driven next pass can retry the same sale ID')
})

test('incomplete older offline photo drafts remain visible without publishing or stopping an independently valid draft',async t=>{
 const x=setup(t)
 const png=new File(['fixture body'],'photo.png',{type:'image/png'})
 const pairs=[]
 const invalid=[
  ['chat',{channel_id:undefined}],['chat',{body:5}],['chat',{reply_to_message_id:4}],
  ['chat',{mention_ids:'on shift'}],['chat',{mention_ids:[42]}],['chat',{mention_ids:[a,42]}],
  ['incident',{incident_operation_id:undefined}],['incident',{incident_payload:undefined}],
  ['incident',{incident_payload:null}],['incident',{incident_payload:[]}],
 ]
 for(const [type,patch] of invalid){
  const created=type==='chat'?await queue.enqueueChatPhoto(a,'general','Opening setup',png):await queue.enqueueIncidentPhoto(a,{message:'Fixture incident'},png)
  pairs.push([type==='chat'?created.id:created,patch])
 }
 const valid=await queue.enqueueChatPhoto(a,'general','Independent handover image',png)
 const rows=x.db.stores('uptilldawn-operations').get('uploads').rows
 for(const [id,patch] of pairs){
  const metadata=rows.get(id)
  for(const [name,value] of Object.entries(patch)){
   if(value===undefined)delete metadata.payload[name]
   else metadata.payload[name]=value
  }
  metadata.createdAt-=1000
 }
 const storage=[]
 client.storage.from=bucket=>({
  upload:async(path)=>{storage.push([bucket,path]);return {...x.ok,data:{path,fullPath:bucket+'/'+path}}},
 })
 client.rpc=async(name,args)=>{x.calls.push([name,args]);return {...x.ok,data:receipt}}
 x.net.onLine=true
 await assert.rejects(queue.synchronizeUploads(a),/UPLOAD_SYNC_FAILED/)
 assert.deepEqual(storage,[['chat-attachments',a+'/'+valid.id+'.png']])
 assert.deepEqual(x.calls.map(([name,args])=>[name,args.p_operation]),[['upt_send_chat_photo_message_operation_v2',valid.id]])
 const retained=await queue.queuedUploads(a)
 assert.deepEqual(retained.map(row=>[row.id,row.attempts]),pairs.map(([id])=>[id,1]))
 for(const row of retained)assert.match(row.error,/Ongeldige (chat|incident)-upload/)
})

test('an Original offline photo records clear local failure feedback rather than publishing an unconfirmed storage fallback',async t=>{
 const x=setup(t)
 const image=new File(['fixture body'],'photo.png',{type:'image/png'})
 const {id}=await queue.enqueueChatPhoto(a,'general','Opening setup',image)
 const path=a+'/'+id+'.png'
 let failure,mode='diagnostic'
 client.storage.from=bucket=>({
  upload:async(received)=>{
   assert.equal(received,path)
   return mode==='fixed'?{data:{path,fullPath:bucket+'/'+path},error:null}:{data:null,error:failure}
  },
  list:async()=>({data:[],error:null}),
 })
 client.rpc=async(name,args)=>{
  x.calls.push([name,args])
  if(name==='upt_upload_scan_status')return {data:'unknown',error:null}
  assert.equal(name,'upt_send_chat_photo_message_operation_v2')
  return {...x.ok,data:receipt}
 }
 x.net.onLine=true
 for(const [error,expected] of [
  [{message:''},'UPLOAD_FAILED'],['Fixture temporarily offline','Fixture temporarily offline'],
  [null,'UPLOAD_STORAGE_UNCONFIRMED'],
 ]){
  failure=error
  await assert.rejects(queue.synchronizeUploads(a),new RegExp(expected))
  const queued=await queue.queuedUploads(a)
  assert.equal(queued[0].id,id)
  assert.equal(queued[0].error,'Bestand niet verwerkt: '+expected)
 }
 assert.deepEqual(x.calls.map(([name])=>name),Array(3).fill('upt_upload_scan_status'))
 mode='fixed'
 await queue.synchronizeUploads(a)
 assert.equal(x.calls.at(-1)[1].p_operation,id)
 assert.deepEqual(await queue.queuedUploads(a),[])
})

test('disconnecting before a local queue is ready keeps work untouched without calling session or replay services',async t=>{
 for(const [name,store,stage] of [['task snapshot','operations','snapshot'],['photo snapshot','uploads','snapshot'],['task owner','operations','owner'],['photo owner','uploads','owner']])await t.test(name,async sub=>{
  const x=setup(sub),owner=Promise.withResolvers(),entered=Promise.withResolvers()
  await queue.enqueue(a,'task',{assignment_id:receipt,status:'COMPLETED'})
  await queue.enqueueChatPhoto(a,'general','Crew update',new File(['fixture photo'],'plan.jpg',{type:'image/jpeg'}))
  const sync=store==='operations'?queue.synchronize:queue.synchronizeUploads
  const before=await Promise.all([queue.queued(a),queue.queuedUploads(a)])
  const nativeGetUser=client.auth.getUser
  let sessionReads=0
  client.auth.getUser=async()=>{
   sessionReads++
   if(stage==='owner'&&sessionReads===2){entered.resolve();await owner.promise}
   return nativeGetUser()
  }
  if(stage==='snapshot')x.db.heldQueueReads.set(store,{wait:entered})
  x.net.onLine=true
  const attempting=sync(a)
  const release=await entered.promise
  x.net.onLine=false
  if(stage==='snapshot')release()
  else owner.resolve()
  await attempting
  assert.equal(sessionReads,stage==='snapshot'?0:2)
  assert.deepEqual(x.calls,[])
  const after=await Promise.all([queue.queued(a),queue.queuedUploads(a)])
  assert.deepEqual(after.map(section=>section.map(row=>[row.id,row.attempts,row.error])),before.map(section=>section.map(row=>[row.id,row.attempts,row.error])))
 })
})

test('Original queue never exposes a provisional snapshot when the IndexedDB read transaction aborts',async t=>{
 const x=setup(t)
 const operation=await queue.enqueue(a,'task',{assignment_id:receipt,status:'COMPLETED'})
 const upload=await queue.enqueueIncidentPhoto(a,{message:'Synthetic incident'},new File(['fixture'],'fixture.png',{type:'image/png'}))
 for(const [store,observe,expected] of [
  ['operations',()=>queue.queued(a),operation],['uploads',()=>queue.queuedUploads(a),upload],
 ]){
  const wait=Promise.withResolvers()
  x.db.heldQueueReads.set(store,{wait})
  let settled=false
  const result=observe()
  void result.then(()=>{settled=true},()=>{settled=true})
  const read=await wait.promise
  read.deliver()
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(settled,false)
  const rejected=assert.rejects(result,/OFFLINE_QUEUE_READ_ABORTED/)
  read.abort()
  await rejected
  assert.deepEqual((await observe()).map(item=>item.id),[expected])
 }
 assert.deepEqual(x.calls,[])
})

test('An aborted document cache read keeps the previous offline files and waits for fresh confirmation',async t=>{
 const x=setup(t)
 const previous={key:a+':saved',userId:a,id:'saved',blob:new Blob(['kept offline'])}
 await snapshots.replaceOfflineDocuments(a,[previous])
 const wait=Promise.withResolvers()
 x.db.heldQueueReads.set('documents',{wait})
 const result=snapshots.loadOfflineDocuments(a)
 let settled=false
 void result.then(()=>{settled=true},()=>{settled=true})
 const read=await wait.promise
 read.deliver()
 await new Promise(resolve=>setImmediate(resolve))
 assert.equal(settled,false)
 const failed=assert.rejects(result,/OFFLINE_DOCUMENT_CACHE_UNAVAILABLE/)
 read.abort()
 await failed
 const [fresh]=await snapshots.loadOfflineDocuments(a)
 assert.equal(fresh.id,previous.id)
 assert.equal(await fresh.blob.text(),'kept offline')
})

test('A blocked Original app-shell snapshot releases the device and closes any late handle',async t=>{
 const x=setup(t), original=x.db.open
 const input={version:1,userId:a,savedAt:100,events:[],workplaces:[],shifts:[],activeSession:null,activeBreak:null,checkins:[]}
 let late,closed=0
 const entered=Promise.withResolvers()
 x.db.open=name=>{
  const request={}
  late=()=>{request.result={close(){closed++}};request.onsuccess()}
  entered.resolve(name)
  queueMicrotask(()=>request.onblocked?.())
  return request
 }
 t.mock.timers.enable({apis:['setTimeout']})
 const old=assert.rejects(snapshots.saveOperationsSnapshot(input),/OFFLINE_SNAPSHOT_DATABASE_BLOCKED/)
 assert.equal(await entered.promise,'uptilldawn-offline-shell')
 await new Promise(resolve=>setImmediate(resolve))
 t.mock.timers.tick(2200)
 await old
 late()
 assert.equal(closed,1)
 x.db.open=original
 await snapshots.saveOperationsSnapshot(input)
 assert.equal(x.db.stores('uptilldawn-offline-shell').get('meta').rows.get('activeUserId').value,a)
})
