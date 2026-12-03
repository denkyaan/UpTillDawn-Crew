// Inert hosted transport rehearsal: no real auth, data, or reachable route.
// A remote binding reaches only the exact disposable Worker. The canonical
// URL is the Request value sent to that Worker, never an internet fetch.
import {MAIN_ORIGIN} from '../modern/src/api/runtime-scope.ts'

const path='/__uptilldawn/private-binding-fixture'
const payload='flow=worker-transport-fixture'
const location=MAIN_ORIGIN+'/login'
const cookieA='fixture-a=one; Path=/; Secure; HttpOnly; SameSite=Lax'
const cookieB='fixture-b=two; Path=/; Secure; HttpOnly; SameSite=Lax'
export const privateFixtureContract=Object.freeze({url:MAIN_ORIGIN+path,origin:MAIN_ORIGIN,payload,location,cookies:Object.freeze([cookieA,cookieB])})
const require=(value,code)=>{if(!value)throw Error('PRIVATE_BINDING_'+code)}

export function remoteFixtureConfig(name) {
 require(/^utd-private-zero-\d{1,15}-\d{1,4}$/.test(name),'FIXTURE_NAME')
 return {name:'utd-local-private-proxy',compatibility_date:'2026-09-01',workers_dev:false,preview_urls:false,
  routes:[],services:[{binding:'DISPOSABLE',service:name,remote:true}]}
}

export function inertWorkerSource(version) {
 require(version==='a'||version==='b','FIXTURE_VERSION')
 return `export default {async fetch(request){
  const fixtureVersion='${version}'
  const result=request.method!=='POST'?'method':request.url!==${JSON.stringify(MAIN_ORIGIN+path)}?'url':
    request.headers.get('origin')!==${JSON.stringify(MAIN_ORIGIN)}?'origin':
    request.headers.get('content-type')!=='application/x-www-form-urlencoded'?'content-type':
    await request.text()!==${JSON.stringify(payload)}?'body':'accepted'
  const headers=new Headers({'X-UpTillDawn-Private-Fixture':fixtureVersion,'X-UpTillDawn-Fixture-Check':result})
  if(result!=='accepted')return new Response(null,{status:404,headers})
  headers.set('Location',${JSON.stringify(location)})
  headers.append('Set-Cookie',${JSON.stringify(cookieA)})
  headers.append('Set-Cookie',${JSON.stringify(cookieB)})
  return new Response(null,{status:303,headers})
 }}`
}

export async function provePrivateBindingTransport(binding,diagnose=()=>{}) {
 require(typeof binding?.fetch==='function','REMOTE_BINDING')
 const result=await binding.fetch(MAIN_ORIGIN+path,{method:'POST',redirect:'manual',
  headers:{origin:MAIN_ORIGIN,'content-type':'application/x-www-form-urlencoded'},body:payload})
 const rawReason=result.headers.get('x-uptilldawn-fixture-check')
 const fixtureReason=['method','url','origin','content-type','body','accepted'].includes(rawReason)?rawReason:null
 const expectedVersion=result.headers.get('x-uptilldawn-private-fixture')==='b'
 const exactLocation=result.headers.get('location')===location
 const cookies=typeof result.headers.getSetCookie==='function'?result.headers.getSetCookie():[]
 diagnose({status:result.status,fixtureReason,expectedVersion,exactLocation,cookieCount:cookies.length,
  redirectFollowed:result.redirected===true})
 require(result.status===303&&exactLocation&&expectedVersion&&fixtureReason==='accepted','HOSTED_FIXTURE_REDIRECT')
 require(cookies.length===2&&cookies.includes(cookieA)&&cookies.includes(cookieB),'DISTINCT_HOST_ONLY_COOKIES')
 return {canonicalOriginPreserved:true,postBodyPreserved:true,manualRedirectPreserved:true,distinctHostOnlyCookies:true}
}
