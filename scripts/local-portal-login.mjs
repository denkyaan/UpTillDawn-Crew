// Use the same signed login transport as the public portal form. The runner
// never needs a test-only cookie bridge, even with a production-mode build.
import assert from 'node:assert/strict'
const portals=new Set(['admin','administration','promotion','responsible','staff'])
export function portalLoginRequest(base,portal,email,password){
 const url=new URL(base)
 assert.ok(['http:','https:'].includes(url.protocol)&&['127.0.0.1','localhost'].includes(url.hostname)&&!url.username&&!url.password,'Isolated local app required')
 assert.ok(portals.has(portal),'Valid login portal required')
 assert.ok(email&&password,'Missing isolated login credentials')
 return {endpoint:url.origin+'/api/auth/portal-login',origin:url.origin,fields:{portal,email,password}}
}
export async function assertPortalLoginResult(response,portal,origin){
 const status=typeof response.status==='function'?response.status():response.status
 assert.equal(status,200,portal+' login returned HTTP '+status)
 const result=await response.json()
 assert.equal(result.success,true,portal+' login rejected: '+(result.code||'unknown'))
 assert.ok(typeof result.redirectTo==='string'&&result.redirectTo.startsWith('/')&&!result.redirectTo.startsWith('//'),portal+' login did not return a local destination')
 const redirect=new URL(result.redirectTo,origin)
 assert.equal(redirect.origin,origin,portal+' login left the app')
 assert.ok(!['/pending-approval','/complete-profile','/login'].includes(redirect.pathname)&&!redirect.pathname.startsWith('/login/'),portal+' login did not establish an approved account')
 return redirect
}
export async function loginBrowserContext(context,{base,portal,email,password}){
 const {endpoint,origin,fields}=portalLoginRequest(base,portal,email,password)
 const response=await context.request.post(endpoint,{
  multipart:fields,headers:{origin,accept:'application/json'},maxRedirects:0,timeout:45000,
 })
 const redirect=await assertPortalLoginResult(response,portal,origin)
 assert.ok((await context.cookies(origin)).some(c=>c.name.startsWith('sb-')&&c.value),portal+' login set no Supabase session cookie')
 return redirect
}
