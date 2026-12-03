import {MAIN_ORIGIN,MAIN_QA_DATABASE} from '../src/api/runtime-scope.ts'
import {standalonePortal} from './hosted-native-staff-proof.mjs'
const authStates=new Set(['login','pending-approval','disabled','unauthorized'])
export function hostedStaffLoginDestination(body,portal='staff'){
 const path=standalonePortal(portal).redirect
 return body?.success===true&&body.redirectTo===path ? MAIN_ORIGIN+path : null
}
export function classifyHostedStaffLogin(result,portal='staff'){
 if(!result||result.status!==200||result.headers?.['x-uptilldawn-auth-runtime']!=='native-original-source')
  return 'FORM_WRONG_RUNTIME'
 if(!(result.body instanceof Uint8Array)||result.body.byteLength===0||result.body.byteLength>8192)
  return 'FORM_BODY_SIZE'
 let parsed
 try{parsed=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(result.body))}
 catch{return 'FORM_BODY_INVALID'}
 return hostedStaffLoginDestination(parsed,portal)!==null?'FORM_ACCEPTED':'FORM_RESULT'
}
// Compare only the names and values of the session chunks from this exact
// isolated form, in memory. Report a label, never a cookie value or JWT.
export function expectedSessionCookieState(header,issued,prefix){
 if(typeof header!=='string')return 'SERVER_SESSION_COOKIE_MISSING'
 const expected=new Map()
 for(const line of header.split('\n')){
  const pair=line.split(';',1)[0],at=pair.indexOf('='),name=pair.slice(0,at)
  if(at<1||(name!==prefix&&!name.startsWith(prefix+'.'))||/;\s*max-age=0(?:;|$)/i.test(line))continue
  if(expected.has(name))return 'SERVER_SESSION_COOKIE_DUPLICATE'
  try{expected.set(name,decodeURIComponent(pair.slice(at+1)))}catch{return 'SERVER_SESSION_COOKIE_MALFORMED'}
 }
 if(!expected.size)return 'SERVER_SESSION_COOKIE_MISSING'
 const actual=new Map(issued.map(cookie=>[cookie.name,cookie]))
 if(actual.size!==expected.size||[...expected.keys()].some(name=>!actual.has(name)))
  return 'BROWSER_SESSION_COOKIE_CHUNKS'
 for(const [name,value] of expected){
  if(actual.get(name).value!==value)return 'BROWSER_SESSION_COOKIE_VALUE'
  if(actual.get(name).httpOnly!==false)return 'BROWSER_SESSION_COOKIE_NOT_READABLE'
 }
 return 'BROWSER_SESSION_COOKIE_MATCH'
}
export function hostedShellSignal(raw,method,resource){
 const u=new URL(raw)
 if(u.origin===MAIN_ORIGIN){
  if(method==='GET'&&resource==='document'&&!authStates.has(u.pathname.split('/')[1]))return 'document'
  if(method==='GET'&&resource==='script'&&u.pathname.startsWith('/assets/'))return 'asset'
 }
 if(u.origin===MAIN_QA_DATABASE&&u.pathname==='/rest/v1/rpc/upt_current_session_context'&&method==='POST')return 'session'
 return null
}
export function classifyHostedClientContext(authorization,response,fixtureId,portal='staff'){
 if(typeof authorization!=='string'||!/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/i.test(authorization))return 'unsigned'
 if(!response||response.status!==200)return 'http'
 if(!(response.body instanceof Uint8Array)||response.body.byteLength>8192)return 'shape'
 try{
  const result=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(response.body))
  const row=Array.isArray(result)&&result.length===1?result[0]:null
  return row?.id===fixtureId&&row.role===standalonePortal(portal).dbRole&&row.approved===true&&row.account_blocked===false&&row.is_owner===false
   ?'matched':'identity'
 }catch{return 'shape'}
}
export function hostedShellFailure({current,cookiePresent,pageError,loading,domError,documentStatus,assetFailed,sessionStatus,dispatchError,browserStorage=null,clientContext=null,clientContextFailed=false}){
 const u=new URL(current)
 if(u.origin!==MAIN_ORIGIN)return 'SHELL_FOREIGN_ORIGIN'
 if(!cookiePresent)return 'SHELL_NO_BROWSER_COOKIE'
 if(documentStatus!==null&&documentStatus!==200)return 'SHELL_DOCUMENT_HTTP'
 if(assetFailed)return 'SHELL_ASSET_HTTP'
 if(sessionStatus!==null&&sessionStatus!==200)return 'SHELL_SIGNED_DATABASE_HTTP'
 if(domError||pageError)return 'SHELL_CLIENT_ERROR'
 if(authStates.has(u.pathname.split('/')[1])){
  if(browserStorage===false)return 'SHELL_DOCUMENT_COOKIE_MISSING'
  if(clientContextFailed)return 'SHELL_CONTEXT_BROWSER_NETWORK'
  if(clientContext==='unsigned')return 'SHELL_CONTEXT_NO_BEARER'
  if(clientContext==='shape'||clientContext==='identity')return 'SHELL_CONTEXT_INVALID'
  if(clientContext==='matched')return 'SHELL_REDIRECT_WITH_VALID_CONTEXT'
  if(clientContext===null)return 'SHELL_CONTEXT_NOT_REQUESTED'
  return 'SHELL_AUTH_REDIRECT'
 }
 if(dispatchError)return 'SHELL_TRANSPORT_ERROR'
 if(loading)return 'SHELL_STILL_LOADING'
 return 'SHELL_HYDRATION'
}

export function classifyHostedFormStall({requestSeen=false,responseSeen=false,form=null}){
 if(responseSeen)return 'FORM_RESPONSE_NOT_DELIVERED'
 if(requestSeen)return 'FORM_REQUEST_NO_RESPONSE'
 if(form?.invalid)return 'FORM_BROWSER_VALIDATION'
 if(form?.submit)return 'FORM_SUBMIT_NO_REQUEST'
 if(form?.activation)return 'FORM_ACTIVATION_NO_SUBMIT'
 return 'FORM_NOT_ACTIVATED'
}
