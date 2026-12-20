import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {fileURLToPath} from 'node:url'
import {build} from 'esbuild'
import {chromium} from 'playwright'

const root=fileURLToPath(new URL('../',import.meta.url))
const fixture=`
import React from "react"
import {createRoot} from "react-dom/client"
import {useRead} from "./src/lib/use-read"
import {usePrivateQuery} from "./src/lib/use-private-query"
import {readSnapshot,writeSnapshot} from "./src/lib/local-cache"
const requests=[], snapshots=[]
globalThis.testState={requests,snapshots,readSnapshot,deadline:null}
const realTimeout=globalThis.setTimeout
globalThis.setTimeout=(fn,ms,...args)=>{
 if(ms===12000&&testState.holdDeadline){testState.deadline=()=>fn(...args)}
 return realTimeout(fn,ms,...args)
}
function load(scope,signal){
 return new Promise((resolve,reject)=>requests.push({scope,signal,resolve,reject}))
}
function View({uid}){
 const cached=uid.startsWith("cached")
 return cached?<Cached uid={uid}/>:<Private uid={uid}/>
}
function Private({uid}){return <Show result={usePrivateQuery(uid,"detail",signal=>load(uid,signal))}/>}
function Cached({uid}){return <Show result={useRead(uid,"tasks",signal=>load(uid,signal))}/>}
function Show({result}){
 return <><button onClick={result.refresh}>Retry</button><output>{JSON.stringify({
  data:result.data,loading:result.loading,stale:result.stale??false,error:result.error
 })}</output></>
}
await writeSnapshot("cached-1","tasks","cached authorized data")
const app=createRoot(document.getElementById("app"))
testState.render=uid=>app.render(<View uid={uid}/>)
testState.unmount=()=>app.unmount()
`
const {outputFiles:[js]}=await build({
 absWorkingDir:root, stdin:{contents:fixture,loader:'tsx',resolveDir:root},
 bundle:true,write:false,format:'esm',target:'esnext',jsx:'automatic',
 plugins:[{name:'hold-idb-reads',setup(build){
  build.onResolve({filter:/^\.\/local-cache$/},args=>{
   if(args.importer.endsWith('/use-read.ts'))return {path:'held-cache',namespace:'fixture'}
  })
  build.onLoad({filter:/.*/,namespace:'fixture'},()=>({resolveDir:root,contents:`
    import {readSnapshot as realRead,writeSnapshot} from "./src/lib/local-cache"
    export {writeSnapshot}
    export async function readSnapshot(...args) {
      await new Promise(resolve=>globalThis.testState.snapshots.push({args,resolve}))
      return realRead(...args)
    }
  `}))
 }}]
})
const server=createServer((req,res)=>{
 if(req.url==='/fixture.js'){res.setHeader('content-type','text/javascript');return res.end(js.text)}
 if(req.url!=='/'){res.statusCode=404;return res.end()}
 res.setHeader('content-type','text/html');res.end('<div id="app"></div><script type="module" src="/fixture.js"></script>')
})
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 const page=await browser.newPage()
 const visible=async(expected,label)=>{
  try{
   await page.waitForFunction(value=>document.querySelector('output')?.textContent===JSON.stringify(value),expected,{timeout:3500})
  }catch(error){throw new Error(label+': '+await page.locator('output').textContent(),{cause:error})}
 }
 const state=(data,loading,stale=false,error=null)=>({data,loading,stale,error})
 const pending=async n=>page.waitForFunction(n=>window.testState.requests.length===n,n,{timeout:3500})
 const render=async uid=>page.evaluate(uid=>window.testState.render(uid),uid)
 await page.goto('http://127.0.0.1:'+server.address().port)
 await page.waitForFunction(()=>window.testState?.render)
 await render('cached-1')
 await pending(1)
 await page.evaluate(()=>window.testState.requests[0].reject(Error('offline')))
 await visible(state(null,false,false,'data_unavailable'),'remote read settled first')
 await page.evaluate(()=>window.testState.snapshots[0].resolve())
 await visible(state('cached authorized data',false,true,'data_unavailable'),'late snapshot must not restart loading or suppress the error')
 await page.getByRole('button',{name:'Retry'}).click()
 await pending(2)
 await page.evaluate(()=>window.testState.requests[1].resolve('new authorized data'))
 await visible(state('new authorized data',false),'refresh succeeds while cache is delayed')
 await page.evaluate(()=>window.testState.snapshots[1].resolve())
 await render('cached-2')
 await pending(3)
 await visible(state(null,true),'other account starts empty')
 await page.evaluate(()=>window.testState.snapshots[2].resolve())
 await page.evaluate(()=>window.testState.requests[2].resolve('second account data'))
 await visible(state('second account data',false),'other account sees own scope')
 await render('private-1')
 await pending(4)
 await render('private-2')
 await pending(5)
 assert.equal(await page.evaluate(()=>window.testState.requests[3].signal.aborted),true)
 await page.evaluate(()=>window.testState.requests[3].resolve('old private data'))
 await page.evaluate(()=>window.testState.requests[4].reject(Error('offline')))
 await visible(state(null,false,false,'request_failed'),'previous private result ignored')
 await page.getByRole('button',{name:'Retry'}).click()
 await pending(6)
 await page.evaluate(()=>window.testState.requests[5].resolve('current private data'))
 await visible(state('current private data',false),'private refresh succeeds')
 for(const [scope,error] of [['cached-deadline','data_unavailable'],['private-deadline','request_failed']]){
  const index=await page.evaluate(()=>{
   window.testState.holdDeadline=true
   window.testState.deadline=null
   return window.testState.requests.length
  })
  await render(scope)
  await pending(index+1)
  await page.evaluate(isCached=>{
   if(isCached)window.testState.snapshots.at(-1).resolve()
   window.testState.holdDeadline=false
   window.testState.deadline()
  },scope.startsWith('cached'))
  // The deliberately uncooperative transport has NOT settled yet.
  await visible(state(null,false,false,error),scope+' stops waiting on deadline')
  await page.evaluate(index=>window.testState.requests[index].resolve('late data'),index)
  assert.equal(await page.evaluate(async scope=>(await window.testState.readSnapshot(scope,'tasks'))??null,scope),null)
  await visible(state(null,false,false,error),scope+' never shows late data')
  await page.getByRole('button',{name:'Retry'}).click()
  await pending(index+2)
  await page.evaluate(index=>window.testState.requests[index+1].resolve('verified retry'),index)
  await visible(state('verified retry',false),scope+' accepts only the new read')
 }
 console.log('PASS React cached/private offline recovery, deadlines, manual retry, and identity isolation')
}finally{
 await browser?.close()
 await new Promise(resolve=>server.close(resolve))
}
