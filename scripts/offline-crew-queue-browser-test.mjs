// Browser acceptance for the real crew queue and registration component.
// Uses loopback-only fake RPC and test data; never reads an account or deploys.
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {setTimeout as delay} from 'node:timers/promises'
import {fileURLToPath} from 'node:url'
import {build} from 'esbuild'
import {chromium} from 'playwright'

const root=fileURLToPath(new URL('../',import.meta.url))
const owner='11111111-1111-4111-8111-111111111111'
const receipt='11111111-1111-4111-8111-111111111112'
const modules={
 'next/navigation':'export const useRouter=()=>({refresh(){window.qa.refreshes++}})',
 '@/lib/providers':`export const useAuth=()=>({user:{id:"${owner}"},profile:{approved:true},loading:false})`,
 '@/lib/push-client':'export const clearLocalPushSubscription=async()=>{}; export const supportsWebPush=()=>false; export const enablePushNotifications=async()=>{}; export const refreshPushBadge=async()=>{}',
 '@/lib/supabase/crew-client':`export const createClient=()=>({
  auth:{getUser:async()=>({data:{user:{id:"${owner}"}},error:null})},
  rpc:async(name,params)=>{
   const response=await fetch('/qa/replay',{method:'POST',body:JSON.stringify({name,params})})
   return response.ok?{data:await response.json(),error:null}:{data:null,error:new Error("REPLAY_REJECTED")}
  },
  storage:{from:bucket=>({
   upload:async(path,bytes,options)=>{
    const response=await fetch('/qa/upload',{method:'POST',body:JSON.stringify({bucket,path,bytes:Array.from(bytes),options})})
    return response.ok?{data:await response.json(),error:null}:{data:null,error:new Error("UPLOAD_REJECTED")}
   }
  })}
 })`
}
const bundle=await build({
 absWorkingDir:root,
 stdin:{contents:`
  import React from 'react'
  import {createRoot} from 'react-dom/client'
  import {PwaRegister} from './components/pwa-register.tsx'
  import {enqueue,queued,enqueueChatPhoto,queuedUploads,synchronizeUploads} from './lib/crew-queue.ts'
  window.qa={refreshes:0,enqueue:()=>enqueue('${owner}','message',{channel_id:'fixture-channel',body:'Offline QA fixture'}),queued:()=>queued('${owner}'),
   upload:()=>enqueueChatPhoto('${owner}','fixture-channel','Offline photo',new File([Uint8Array.of(137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82,0,0,0,0,0,0,0,0)],'fixture.png',{type:'image/png'})),
   uploads:()=>queuedUploads('${owner}'),syncUploads:()=>synchronizeUploads('${owner}')}
  if(!location.search)
  createRoot(document.querySelector('#root')).render(React.createElement(PwaRegister))
 `,resolveDir:root},
 bundle:true,write:false,platform:'browser',define:{'process.env.NODE_ENV':'"production"'},
 plugins:[{name:'loopback-fixtures',setup(plugin){
  plugin.onResolve({filter:/.*/},({path})=>Object.hasOwn(modules,path)?{path,namespace:'loopback-fixtures'}:null)
  plugin.onLoad({filter:/.*/,namespace:'loopback-fixtures'},({path})=>({contents:modules[path],loader:'js'}))
 }}]
})
const received=[],uploads=[]
let updateRequests=0
const server=createServer(async(req,res)=>{
 if(req.url==='/qa/replay'&&req.method==='POST'){
  let data=''
  for await(const chunk of req)data+=chunk
  received.push(JSON.parse(data))
  return res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(receipt))
 }
 if(req.url==='/qa/upload'&&req.method==='POST'){
  let data=''
  for await(const chunk of req)data+=chunk
  const upload=JSON.parse(data)
  uploads.push(upload)
  return res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({path:upload.path,fullPath:upload.bucket+'/'+upload.path}))
 }
 if(req.url==='/sw.js'){
  updateRequests++
  return res.writeHead(503,{'Content-Type':'text/javascript'}).end()
 }
 if(req.url==='/fixture.js')return res.writeHead(200,{'Content-Type':'text/javascript'}).end(bundle.outputFiles[0].text)
 if(req.url==='/'||req.url==='/?upload=1')return res.writeHead(200,{'Content-Type':'text/html'}).end('<!doctype html><div id="root"></div><script src="/fixture.js"></script>')
 return res.writeHead(404).end()
})
server.listen(0,'127.0.0.1')
await once(server,'listening')
let browser
try{
 browser=await chromium.launch({executablePath:process.env.UPT_TEST_CHROMIUM||undefined,headless:true,args:['--no-sandbox']})
 const context=await browser.newContext()
 const origin='http://127.0.0.1:'+server.address().port
 await context.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort())
 const first=await context.newPage()
 await first.goto(origin,{waitUntil:'load'})
 for(let attempt=0;updateRequests===0&&attempt<100;attempt++)await delay(50)
 assert.ok(updateRequests>=1,'Service worker registration must actually fail against the fixture')
 // Chromium context connectivity drives the production window "online" event.
 await context.setOffline(true)
 const id=await first.evaluate(async()=>{
  if(navigator.onLine)throw Error('EXPECTED_OFFLINE')
  return window.qa.enqueue()
 })
 assert.equal(await first.evaluate(async()=>(await window.qa.queued()).length),1)
 assert.equal(received.length,0)
 await context.setOffline(false)
 await first.waitForFunction(async()=>window.qa.refreshes===1&&(await window.qa.queued()).length===0,undefined,{timeout:8000})
 assert.deepEqual(received,[{name:'upt_send_chat_message_operation_v2',params:{p_operation:id,p_channel:'fixture-channel',p_body:'Offline QA fixture',p_mention_ids:[]}}])
 assert.ok(updateRequests>=1)
 console.log('PASS: offline IndexedDB message replays exactly once on reconnect even though service worker registration fails')

 for(const mobile of [false,true]){
  const mediaContext=await browser.newContext({viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'})
  try{
   await mediaContext.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort())
   const page=await mediaContext.newPage()
   await page.goto(origin+'/?upload=1')
   await mediaContext.setOffline(true)
   const {id:photoId}=await page.evaluate(()=>window.qa.upload())
   const saved=await page.evaluate(async()=>{const [file]=await window.qa.uploads();return {id:file.id,path:file.storagePath}})
   assert.equal(saved.id,photoId)
   await mediaContext.setOffline(false)
   await page.clock.install()
   await page.evaluate(()=>{
    const read=Blob.prototype.arrayBuffer
    Blob.prototype.arrayBuffer=function(){
     Blob.prototype.arrayBuffer=read
     window.qa.bytesStarted=true
     return new Promise(resolve=>{window.qa.releaseBytes=()=>read.call(this).then(resolve)})
    }
    window.qa.stalled=window.qa.syncUploads().then(()=>null,e=>e.message)
   })
   await page.waitForFunction(()=>window.qa.bytesStarted)
   const before=[received.length,uploads.length]
   await page.clock.fastForward(4100)
   assert.match(await page.evaluate(()=>window.qa.stalled),/UPLOAD_SYNC_FAILED:Request timed out/)
   const retained=await page.evaluate(async()=>{const [file]=await window.qa.uploads();return [file.id,file.storagePath,file.attempts]})
   assert.deepEqual(retained,[photoId,saved.path,1])
   await page.evaluate(()=>window.qa.releaseBytes())
   assert.deepEqual([received.length,uploads.length],before)
   await page.evaluate(()=>window.qa.syncUploads())
   assert.deepEqual(await page.evaluate(()=>window.qa.uploads()),[])
   assert.deepEqual(received.slice(before[0]).map(x=>[x.name,x.params.p_operation,x.params.p_attachment_path]),[['upt_send_chat_photo_message_operation_v2',photoId,saved.path]])
   assert.deepEqual(uploads.slice(before[1]).map(x=>[x.bucket,x.path,x.options.upsert]),[['chat-attachments',saved.path,false]])
   console.log('PASS: offline photo survives stalled IndexedDB file read and retries once',mobile?'mobile':'desktop')
  }finally{await mediaContext.close()}
 }
}finally{
 await browser?.close()
 await new Promise(resolve=>server.close(resolve))
}
