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
const modules={
 'next/navigation':'export const useRouter=()=>({refresh(){window.qa.refreshes++}})',
 '@/lib/providers':`export const useAuth=()=>({user:{id:"${owner}"},profile:{approved:true},loading:false})`,
 '@/lib/push-client':'export const clearLocalPushSubscription=async()=>{}; export const supportsWebPush=()=>false; export const enablePushNotifications=async()=>{}; export const refreshPushBadge=async()=>{}',
 '@/lib/supabase/crew-client':`export const createClient=()=>({
  auth:{getUser:async()=>({data:{user:{id:"${owner}"}},error:null})},
  rpc:async(name,params)=>{
   const response=await fetch('/qa/replay',{method:'POST',body:JSON.stringify({name,params})})
   return {error:response.ok?null:new Error("REPLAY_REJECTED")}
  }
 })`
}
const bundle=await build({
 absWorkingDir:root,
 stdin:{contents:`
  import React from 'react'
  import {createRoot} from 'react-dom/client'
  import {PwaRegister} from './components/pwa-register.tsx'
  import {enqueue,queued} from './lib/crew-queue.ts'
  window.qa={refreshes:0,enqueue:()=>enqueue('${owner}','message',{channel_id:'fixture-channel',body:'Offline QA fixture'}),queued:()=>queued('${owner}')}
  createRoot(document.querySelector('#root')).render(React.createElement(PwaRegister))
 `,resolveDir:root},
 bundle:true,write:false,platform:'browser',define:{'process.env.NODE_ENV':'"production"'},
 plugins:[{name:'loopback-fixtures',setup(plugin){
  plugin.onResolve({filter:/.*/},({path})=>Object.hasOwn(modules,path)?{path,namespace:'loopback-fixtures'}:null)
  plugin.onLoad({filter:/.*/,namespace:'loopback-fixtures'},({path})=>({contents:modules[path],loader:'js'}))
 }}]
})
const received=[]
let updateRequests=0
const server=createServer(async(req,res)=>{
 if(req.url==='/qa/replay'&&req.method==='POST'){
  let data=''
  for await(const chunk of req)data+=chunk
  received.push(JSON.parse(data))
  return res.writeHead(204).end()
 }
 if(req.url==='/sw.js'){
  updateRequests++
  return res.writeHead(503,{'Content-Type':'text/javascript'}).end()
 }
 if(req.url==='/fixture.js')return res.writeHead(200,{'Content-Type':'text/javascript'}).end(bundle.outputFiles[0].text)
 if(req.url==='/')return res.writeHead(200,{'Content-Type':'text/html'}).end('<!doctype html><div id="root"></div><script src="/fixture.js"></script>')
 return res.writeHead(404).end()
})
server.listen(0,'127.0.0.1')
await once(server,'listening')
let browser
try{
 browser=await chromium.launch({executablePath:process.env.UPT_TEST_CHROMIUM||undefined,headless:true})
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
}finally{
 await browser?.close()
 await new Promise(resolve=>server.close(resolve))
}
