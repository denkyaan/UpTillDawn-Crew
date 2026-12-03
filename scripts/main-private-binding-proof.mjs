// Inert hosted transport rehearsal: no real auth, data, or reachable route.
// A remote binding reaches only the exact disposable Worker. The canonical
// URL is the Request value sent to that Worker, never an internet fetch.
import {MAIN_ORIGIN} from '../modern/src/api/runtime-scope.ts'

const path='/__uptilldawn/private-binding-fixture'
const payload='flow=worker-transport-fixture'
const location=MAIN_ORIGIN+'/login'
const cookieA='fixture-a=one; Path=/; Secure; HttpOnly; SameSite=Lax'
const cookieB='fixture-b=two; Path=/; Secure; HttpOnly; SameSite=Lax'
const require=(value,code)=>{if(!value)throw Error('PRIVATE_BINDING_'+code)}

export function remoteFixtureConfig(name) {
 require(/^utd-private-zero-\d{1,15}-\d{1,4}$/.test(name),'FIXTURE_NAME')
 return {name:'utd-local-private-proxy',compatibility_date:'2026-09-01',workers_dev:false,preview_urls:false,
  routes:[],services:[{binding:'DISPOSABLE',service:name,remote:true}]}
}

export function inertWorkerSource(version) {
 require(version==='a'||version==='b','FIXTURE_VERSION')
 return `export default {async fetch(request){
  if(request.method!=='POST'||request.url!==${JSON.stringify(MAIN_ORIGIN+path)}||
    request.headers.get('origin')!==${JSON.stringify(MAIN_ORIGIN)}||
    request.headers.get('content-type')!=='application/x-www-form-urlencoded'||
    await request.text()!==${JSON.stringify(payload)})
   return new Response('private zero percent fixture ${version}',{status:404})
  const headers=new Headers({Location:${JSON.stringify(location)},'X-UpTillDawn-Private-Fixture':'${version}'})
  headers.append('Set-Cookie',${JSON.stringify(cookieA)})
  headers.append('Set-Cookie',${JSON.stringify(cookieB)})
  return new Response(null,{status:303,headers})
 }}`
}

export async function provePrivateBindingTransport(binding) {
 require(typeof binding?.fetch==='function','REMOTE_BINDING')
 const result=await binding.fetch(MAIN_ORIGIN+path,{method:'POST',redirect:'manual',
  headers:{origin:MAIN_ORIGIN,'content-type':'application/x-www-form-urlencoded'},body:payload})
 const cookies=result.headers.getSetCookie()
 require(result.status===303&&result.headers.get('location')===location&&
  result.headers.get('x-uptilldawn-private-fixture')==='b','HOSTED_FIXTURE_REDIRECT')
 require(cookies.length===2&&cookies.includes(cookieA)&&cookies.includes(cookieB),'DISTINCT_HOST_ONLY_COOKIES')
 return {canonicalOriginPreserved:true,postBodyPreserved:true,manualRedirectPreserved:true,distinctHostOnlyCookies:true}
}
