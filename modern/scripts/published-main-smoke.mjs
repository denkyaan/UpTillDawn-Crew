// Canonical Main read-only release smoke. Unlike earlier candidate QA, this
// never calls the retired Worker, attempts a login, or submits business data.
import assert from 'node:assert/strict'
import {MAIN_ORIGIN} from '../src/api/runtime-scope.ts'

const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms))
async function get(path,check){
 let last='network'
 for(let i=0;i<4;i++){
  try{
   const response=await fetch(new URL(path,MAIN_ORIGIN),{redirect:'manual',signal:AbortSignal.timeout(7000)})
   last=String(response.status)
   if(response.status===200&&await check(response))return
   if(!response.bodyUsed)await response.body?.cancel()
  }catch(error){last=error?.name||'network'}
  if(i<3)await pause(450*(i+1))
 }
 throw Error('MAIN_PUBLIC_SMOKE '+path+' '+last)
}

const document=async response=>/text\/html/.test(response.headers.get('content-type')||'')&&
 (await response.text()).includes('id="root"')
await get('/api/v1/health',async response=>
 response.headers.get('x-uptilldawn-auth-protocol')==='native-direct-v1'&&
 response.headers.get('x-uptilldawn-backend-protocol')==='native-http-v1'&&
 (await response.json()).service==='uptilldawn-local-first-api'
)
await Promise.all(['/login','/signup','/forgot-password'].map(path=>get(path,document)))
await get('/manifest.webmanifest',async response=>{
 const manifest=await response.json()
 const start=new URL(manifest.start_url,MAIN_ORIGIN)
 return start.origin===MAIN_ORIGIN&&Array.isArray(manifest.icons)&&manifest.icons.length>0
})
const session=await fetch(new URL('/api/v1/session',MAIN_ORIGIN),{redirect:'manual',signal:AbortSignal.timeout(7000)})
assert.equal(session.status,401,'Anonymous sessions must not enter the protected app')
await session.body?.cancel()
console.log('PUBLISHED_MAIN_PUBLIC_SMOKE health=standalone shell=3 manifest=ok anonymousSession=denied')
