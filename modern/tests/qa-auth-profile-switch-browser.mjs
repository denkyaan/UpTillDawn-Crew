// Isolated UI lifecycle test using the real AuthProvider and synthetic sessions.
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')
let bundle
const server=createServer((request,response)=>{
 if(request.url==='/bundle.js'){response.writeHead(200,{'Content-Type':'text/javascript'});return response.end(bundle)}
 response.writeHead(200,{'Content-Type':'text/html'}).end('<!doctype html><main></main><script src="/bundle.js"></script>')
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const origin='http://127.0.0.1:'+server.address().port
let browser
try{
 const evidence=browserEvidencePlan({root,fixture:'auth-profile-switch',tracked:['lib/providers.tsx'],bundleUrl:origin+'/bundle.js'})
 const {outputFiles}=await build({...evidence.buildOptions,absWorkingDir:root,bundle:true,write:false,jsx:'automatic',
  stdin:{resolveDir:root,loader:'tsx',contents:`
   import React from 'react'
   import {createRoot} from 'react-dom/client'
   import {AuthProvider,useAuth} from './lib/providers'
   function Profile(){const x=useAuth()
    return <output data-loading={String(x.loading)} data-unavailable={String(x.profileUnavailable)}>{[x.user?.id??'signed-out',x.profile?.id??'none',x.roleMode??'none',x.isOwner?'owner':'ordinary'].join(':')}</output>
   }
   createRoot(document.querySelector('main')).render(<AuthProvider><Profile/></AuthProvider>)
  `},define:{'process.env.NODE_ENV':'"production"'},
  plugins:[{name:'fixture-account-switch',setup(plugin){
   plugin.onResolve({filter:/^@\/lib\/(supabase\/crew-client|crew-offline-snapshot)$/},args=>({path:args.path,namespace:'fixture'}))
   plugin.onLoad({filter:/.*/,namespace:'fixture'},({path})=>({contents:path.endsWith('crew-offline-snapshot')?
    'export const clearOfflineIdentity=async()=>{}':`
    let session=location.search==='?empty=1'?null:{user:{id:'first'}},listener,finishInitial,sessionReads=0
    const reads=[],replies=[],signals=[]
    window.profileFixture={reads,signals,sessionReads:()=>sessionReads,initialPending:()=>Boolean(finishInitial),
     resolveInitial:()=>finishInitial(),
     storedSession(id){session=id?{user:{id}}:null},
     initialEvent(id){listener('INITIAL_SESSION',id?{user:{id}}:null)},
     change(id,event=id?'SIGNED_IN':'SIGNED_OUT'){
      session=id?{user:{id}}:null;listener(event,session)
     },
     finish(n,role='staff'){
      const id=reads[n]
      replies[n]({data:[{id,full_name:id,profile_photo_url:null,approved:true,role,account_blocked:false,is_owner:false,effective_role:role}],error:null})
     }
    }
    const client={
     auth:{
      getSession:async()=>{
       const snapshot={data:{session}}
       sessionReads++
       if(location.search==='?late=1'&&sessionReads===1)return new Promise(resolve=>finishInitial=()=>resolve(snapshot))
       return snapshot
      },
      onAuthStateChange(fn){listener=fn;return {data:{subscription:{unsubscribe(){listener=null}}}}}
     },
     rpc(name){
      if(name!=='upt_current_session_context')throw Error('unexpected fixture call')
      reads.push(session.user.id)
      const pending=new Promise(resolve=>replies.push(resolve))
      return {abortSignal(signal){signals.push(signal);return pending}}
     }
    }
    export const createClient=()=>client
   `}))
  }}]
 })
 bundle=outputFiles.find(file=>!file.path.endsWith('.map')).contents
 const coverage=evidence.track(outputFiles)
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,headless:true,args:['--no-sandbox']})
 const page=await browser.newPage()
 const runtimeErrors=[]
 page.on('pageerror',error=>runtimeErrors.push(error.message))
 await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort())
 await coverage?.start(page)
 await page.goto(origin)
 const shown=()=>page.locator('output')
 const expectState=state=>shown().filter({hasText:state}).waitFor({timeout:4000})
 await page.waitForFunction(()=>window.profileFixture?.reads.length===1)
 await page.evaluate(()=>window.profileFixture.change('second'))
 await expectState('second:none:none:ordinary')
 await page.waitForFunction(()=>window.profileFixture.reads.length===2,undefined,{timeout:4000})
 await page.evaluate(()=>window.profileFixture.finish(1,'staff'))
 await expectState('second:second:employee:ordinary')
 assert.equal(await page.evaluate(()=>window.profileFixture.signals[0].aborted),true)
 await page.evaluate(()=>window.profileFixture.finish(0,'admin'))
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
 assert.equal(await shown().innerText(),'second:second:employee:ordinary')
 // Switch again and sign out before the replacement read settles.
 await page.evaluate(()=>window.profileFixture.change('third'))
 await expectState('third:none:none:ordinary')
 await page.waitForFunction(()=>window.profileFixture.reads.length===3,undefined,{timeout:4000})
 await page.evaluate(()=>window.profileFixture.change(null))
 await expectState('signed-out:none:none:ordinary')
 await page.evaluate(()=>window.profileFixture.finish(2,'admin'))
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
 assert.equal(await shown().innerText(),'signed-out:none:none:ordinary')
 assert.deepEqual(await page.evaluate(()=>window.profileFixture.reads),['first','second','third'])
 assert.deepEqual(runtimeErrors,[])
 await coverage?.finish(page)
 // A slow initial session snapshot can also arrive after the current event.
 await coverage?.start(page)
 await page.goto(origin+'/?late=1')
 await page.waitForFunction(()=>window.profileFixture?.initialPending())
 await page.evaluate(()=>window.profileFixture.change('replacement'))
 await page.waitForFunction(()=>window.profileFixture.reads.length===1)
 await page.evaluate(()=>window.profileFixture.finish(0,'staff'))
 await expectState('replacement:replacement:employee:ordinary')
 await page.evaluate(()=>window.profileFixture.resolveInitial())
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
 assert.equal(await shown().innerText(),'replacement:replacement:employee:ordinary')
 assert.deepEqual(await page.evaluate(()=>window.profileFixture.reads),['replacement'])
 await coverage?.finish(page)
 // A hung initial role read must not leave the UI loading indefinitely.
 await coverage?.start(page)
 await page.clock.install()
 await page.goto(origin)
 await page.waitForFunction(()=>window.profileFixture?.reads.length===1)
 assert.equal(await shown().getAttribute('data-loading'),'true')
 await page.clock.fastForward(8001)
 await page.waitForFunction(()=>document.querySelector('output')?.dataset.loading==='false',undefined,{timeout:2500})
 await expectState('first:none:none:ordinary')
 assert.equal(await shown().getAttribute('data-unavailable'),'true')
 assert.equal(await page.evaluate(()=>window.profileFixture.signals[0].aborted),true)
 await page.evaluate(()=>window.profileFixture.finish(0,'admin'))
 await page.clock.fastForward(100)
 assert.equal(await shown().innerText(),'first:none:none:ordinary')
 await page.evaluate(()=>window.dispatchEvent(new Event('online')))
 await page.waitForFunction(()=>window.profileFixture.reads.length===2,undefined,{timeout:2500})
 await page.evaluate(()=>window.profileFixture.finish(1,'staff'))
 await expectState('first:first:employee:ordinary')
 assert.equal(await shown().getAttribute('data-unavailable'),'false')
 assert.deepEqual(runtimeErrors,[])
 await coverage?.finish(page)
 // Session retrieval itself can stall before a signed profile is known.
 await coverage?.start(page)
 await page.goto(origin+'/?late=1')
 await page.waitForFunction(()=>window.profileFixture?.initialPending())
 // The browser auth client also emits this inconclusive notification when
 // its own startup read errors. It is not a confirmed sign-out.
 await page.evaluate(()=>window.profileFixture.initialEvent(null))
 await page.clock.fastForward(8001)
 await page.waitForFunction(()=>document.querySelector('output')?.dataset.loading==='false',undefined,{timeout:1500})
 await expectState('signed-out:none:none:ordinary')
 assert.equal(await shown().getAttribute('data-unavailable'),'true')
 assert.deepEqual(await page.evaluate(()=>window.profileFixture.reads),[])
 await page.evaluate(()=>{
  window.profileFixture.storedSession('recovered')
  window.dispatchEvent(new Event('online'))
  window.dispatchEvent(new Event('online'))
 })
 await page.waitForFunction(()=>window.profileFixture.reads.length===1,undefined,{timeout:2500})
 await page.evaluate(()=>window.profileFixture.finish(0,'staff'))
 await expectState('recovered:recovered:employee:ordinary')
 await page.evaluate(()=>window.profileFixture.resolveInitial())
 await page.clock.fastForward(100)
 assert.equal(await shown().innerText(),'recovered:recovered:employee:ordinary')
 assert.equal(await shown().getAttribute('data-unavailable'),'false')
 assert.equal(await page.evaluate(()=>window.profileFixture.sessionReads()),2)
 await page.evaluate(()=>{
  window.profileFixture.change(null)
  window.profileFixture.initialEvent('recovered')
  window.dispatchEvent(new Event('online'))
 })
 await expectState('signed-out:none:none:ordinary')
 assert.equal(await page.evaluate(()=>window.profileFixture.sessionReads()),2)
 assert.deepEqual(runtimeErrors,[])
 await coverage?.finish(page)
 await coverage?.start(page)
 await page.goto(origin+'/?empty=1')
 await page.waitForFunction(()=>document.querySelector('output')?.dataset.loading==='false',undefined,{timeout:1500})
 await expectState('signed-out:none:none:ordinary')
 assert.equal(await shown().getAttribute('data-unavailable'),'false')
 await page.evaluate(()=>window.dispatchEvent(new Event('online')))
 assert.equal(await page.evaluate(()=>window.profileFixture.sessionReads()),1)
 assert.deepEqual(await page.evaluate(()=>window.profileFixture.reads),[])
 await coverage?.finish(page)
 coverage?.write()
 console.log('PASS profile transitions ignore earlier replies, even when the transport outlives the session')
 console.log('PASS a late startup snapshot cannot undo a more recent signed account selection')
 console.log('PASS a stalled initial role read ends loading without granting access and recovers when online')
 console.log('PASS stalled session retrieval retries once on reconnect, with no retry after sign-out')
}finally{
 await browser?.close()
 await new Promise(resolve=>server.close(resolve))
}
