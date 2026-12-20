import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {runInNewContext} from 'node:vm'
import ts from 'typescript'
import {isCompleteOfflineDocumentManifest} from '../lib/offline-critical-documents.ts'
import {observeEventEmergencyRead} from '../lib/events/emergency-observation.ts'

const source=await readFile(new URL('../components/crew/global-offline-content-sync.tsx',import.meta.url),'utf8')
const compiled=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText
const actor='fixture-user'
const event='d4e22682-f91f-4d6e-85ea-677123ef9161'
const contact={event_id:event,events:{name:'Fixture event',address:'Fixture street'},
 emergency_number:'112',first_aid_contact:'Fixture aid',security_contact:null,assembly_point:null,procedure:null,updated_at:'2026-01-01T00:00:00.000Z'}

async function exercise({failedTable,payload,error=null}={}){
 const local=new Map(), listeners=new Map(), timerCallbacks=new Map()
 const committed=[], requests=[], documents=[]
 let cached=['previous confirmed emergency information'], cleanup, timeoutId=0
 const storage={getItem:key=>local.get(key)??null,setItem:(key,v)=>local.set(key,v),removeItem:key=>local.delete(key)}
 const request=key=>{
  const result={data:key===failedTable?payload:key==='event_emergency_information'?[contact]:[],error:key===failedTable?error:null,count:key===failedTable&&key==='event_documents'?payload?.length:0,status:200}
  const chain={
   select:()=>chain,order:()=>chain,eq:()=>chain,gt:()=>chain,limit:()=>chain,abortSignal:()=>chain,
   then(resolve){requests.push(key);return Promise.resolve(result).then(resolve)},
  }
  return chain
 }
 const snapshot=new Proxy({},{
  get(_t,key){
   if(key==='loadOfflineDocuments')return async()=>[]
   if(key==='replaceOfflineDocuments')return async(_uid,list)=>{documents.push(list)}
   return async(...args)=>{
    committed.push(key)
    assert.equal(args[0],actor)
    if(key==='saveOfflineEmergency')cached=args[1]
   }
  },
 })
 const deps={
  react:{useEffect:callback=>{cleanup=callback()}},
  '@/lib/browser-timeout-signal':{browserTimeoutSignal:()=>new AbortController().signal},
  '@/lib/supabase/crew-client':{createClient:()=>({from:request,auth:{
   onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),getSession:async()=>({data:{session:{user:{id:actor}}},error:null}),
  }})},
  '@/lib/administration/bounded-queries':{boundedQueries:(queries)=>Promise.all(queries)},
  '@/lib/events/emergency-observation':{observeEventEmergencyRead},
  '@/lib/offline-critical-documents':{offlineDocumentFailure:()=>null,isCompleteOfflineDocumentManifest,collectOfflineCriticalDocuments:async()=>({documents:[],stale:false})},
  '@/lib/crew-offline-snapshot':snapshot,
 }
 const exports={}
 const document={visibilityState:'visible',addEventListener:(event,fn)=>listeners.set(event,fn),removeEventListener:event=>listeners.delete(event)}
 const window={localStorage:storage,sessionStorage:storage,setTimeout:fn=>{timerCallbacks.set(++timeoutId,fn);return timeoutId},clearTimeout:id=>timerCallbacks.delete(id),
  setInterval:()=>++timeoutId,clearInterval(){}, addEventListener:(event,fn)=>listeners.set(event,fn),removeEventListener:event=>listeners.delete(event)}
 runInNewContext(compiled,{exports,require(name){assert.ok(Object.hasOwn(deps,name),name);return deps[name]},
  window,document,navigator:{onLine:true},crypto:{randomUUID:()=>event}})
 exports.GlobalOfflineContentSync({userId:actor})
 assert.equal(timerCallbacks.size,1)
 ;[...timerCallbacks.values()][0]()
 await new Promise(resolve=>setImmediate(resolve))
 await new Promise(resolve=>setImmediate(resolve))
 assert.equal(requests.length,16)
 assert.equal(local.has('upt-offline:active-sync:'+actor),false)
 assert.equal(typeof cleanup,'function')
 const hadRetry=timerCallbacks.size>1
 cleanup()
 return {committed,cached:friendly(cached),fresh:local.has('upt-offline:last-success:'+actor),documents:friendly(documents),retry:hadRetry}
}

const friendly=value=>JSON.parse(JSON.stringify(value))

test('missing successful emergency response never empties a confirmed offline cache',async()=>{
 const outcome=await exercise({failedTable:'event_emergency_information',payload:null})
 assert.deepEqual(outcome,{committed:[],cached:['previous confirmed emergency information'],fresh:false,documents:[[]],retry:false})
})

test('malformed result rows or unavailable supporting reads are not written as an offline snapshot',async()=>{
 for(const [failedTable,payload,error] of [
  ['event_emergency_information',[null]],['event_emergency_information',{}],['event_emergency_information',[{...contact,procedure:undefined}]],['event_members',null],
  ['incidents',[null]],['shifts',[],Error('Fixture interruption')],
 ]){
  assert.deepEqual(await exercise({failedTable,payload,error}),
   {committed:[],cached:['previous confirmed emergency information'],fresh:false,documents:[[]],retry:false},failedTable)
 }
})

test('confirmed rows refresh offline emergency information and a verified empty list can clear it',async()=>{
 const normal=await exercise()
 assert.equal(normal.committed.length,7)
 assert.deepEqual(normal.cached,[{event_id:event,event_name:'Fixture event',event_address:'Fixture street',
  emergency_number:'112',first_aid_contact:'Fixture aid',security_contact:null,assembly_point:null,procedure:null,updated_at:'2026-01-01T00:00:00.000Z'}])
 assert.equal(normal.fresh,true)
 const empty=await exercise({failedTable:'event_emergency_information',payload:[]})
 assert.deepEqual(empty.cached,[])
 assert.equal(empty.fresh,true)
})

test('a malformed document list keeps prior downloads and schedules retry without blocking verified emergency data',async()=>{
 const bad={id:'fixture-document',storage_path:'',events:null}
 for(const payload of [[bad],[null]]){
  const failed=await exercise({failedTable:'event_documents',payload})
  assert.deepEqual(failed.documents,[])
  assert.equal(failed.retry,true)
  assert.equal(failed.cached[0].event_name,'Fixture event')
  assert.equal(failed.fresh,true)
 }
 const confirmed=await exercise({failedTable:'event_documents',payload:[]})
 assert.deepEqual(confirmed.documents,[[]])
 assert.equal(confirmed.retry,false)
})
