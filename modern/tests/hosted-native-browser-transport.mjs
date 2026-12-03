import {MAIN_ORIGIN,MAIN_QA_DATABASE} from '../src/api/runtime-scope.ts'
const appPosts=new Set(['/api/auth/portal-login','/api/auth/account-action','/api/migration/view-data'])
const signedReadRpcs=new Set(['upt_current_session_context','upt_current_profile','upt_my_portal_assignments','upt_current_is_owner','upt_current_effective_role','upt_current_profile_completion'])
const check=(x,tag)=>{if(!x)throw Error('HOSTED_NATIVE_BROWSER_'+tag)}
export function hostedBrowserRoute(raw,method) {
 const u=new URL(raw)
 if(u.username||u.password||u.hash)return 'deny'
 if(u.origin===MAIN_ORIGIN){
  if(method==='GET'||(method==='POST'&&!u.search&&appPosts.has(u.pathname)))return 'private-app'
  return 'deny'
 }
 if(u.origin!==MAIN_QA_DATABASE)return 'deny'
 if(method==='OPTIONS'&&/^(?:\/auth\/v1\/user|\/rest\/v1\/)/.test(u.pathname))return 'main-qa-read'
 if(method==='GET'&&(u.pathname==='/auth/v1/user'||(u.pathname.startsWith('/rest/v1/')&&!u.pathname.startsWith('/rest/v1/rpc/'))))return 'main-qa-read'
 if(method==='POST'&&u.pathname.startsWith('/rest/v1/rpc/')&&signedReadRpcs.has(u.pathname.slice(13)))return 'main-qa-read'
 return 'deny'
}
// Do not synthesize CORS replies or send app cookies to the QA hostname.
export function allowHostedBrowserNativeRead({url,method,headers,redirected}){
 if(redirected||hostedBrowserRoute(url,method)!=='main-qa-read')return false
 if(headers.get('cookie')||headers.get('origin')!==MAIN_ORIGIN)return false
 return true
}
export async function forwardHostedBrowserRequest(request,{privateApp,fetchQa=fetch}){
 const destination=hostedBrowserRoute(request.url,request.method)
 if(destination==='deny')return null
 const headers=new Headers(request.headers)
 // Chromium disables its ordinary HTTP cache during routing. Do not ask a
 // private asset binding to supply a 304 with no browser cache to join it to.
 const freshDocument=destination==='private-app'&&request.method==='GET'&&
  (headers.get('sec-fetch-dest')==='document'||headers.get('sec-fetch-mode')==='navigate')
 if(freshDocument)for(const name of ['if-none-match','if-modified-since','if-match','if-unmodified-since','if-range'])headers.delete(name)
 // The browser's app authentication cookie is only sent into the private
 // binding, never along to the external QA data transport.
 if(destination==='main-qa-read')headers.delete('cookie')
 for(const key of ['host','content-length','transfer-encoding','connection'])headers.delete(key)
 const forwarded=new Request(request.url,{method:request.method,headers,body:request.body,duplex:'half',redirect:'manual'})
 let result
 if(destination==='private-app'){
  check(typeof privateApp?.fetch==='function','PRIVATE_BINDING')
  result=await privateApp.fetch(forwarded)
 }else result=await fetchQa(forwarded)
 const redirect=result.headers.get('location')
 if(redirect){
  const at=new URL(redirect,request.url)
  check(destination==='private-app'&&at.origin===MAIN_ORIGIN&&!at.username&&!at.password,'REDIRECT_SCOPE')
 }
 const cookies=typeof result.headers.getSetCookie==='function'?result.headers.getSetCookie():
  (typeof result.headers.getAll==='function'?result.headers.getAll('Set-Cookie'):[])
 check(!cookies.some(line=>/;\s*domain=/i.test(line)),'COOKIE_DOMAIN')
 const clampedHeaders=Object.fromEntries(result.headers)
 for(const name of ['set-cookie','content-encoding','content-length','transfer-encoding','connection'])delete clampedHeaders[name]
 if(freshDocument)clampedHeaders['cache-control']='no-store'
 if(cookies.length&&destination==='private-app')clampedHeaders['set-cookie']=cookies.join('\n')
 return {status:result.status,headers:clampedHeaders,body:Buffer.from(await result.arrayBuffer())}
}
