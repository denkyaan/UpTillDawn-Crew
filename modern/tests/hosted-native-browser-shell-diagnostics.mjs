import {MAIN_ORIGIN,MAIN_QA_DATABASE} from '../src/api/runtime-scope.ts'
const authStates=new Set(['login','pending-approval','disabled','unauthorized'])
export function hostedStaffLoginDestination(body){
 return body?.success===true&&body.redirectTo==='/' ? MAIN_ORIGIN+'/' : null
}
export function classifyHostedStaffLogin(result){
 if(!result||result.status!==200||result.headers?.['x-uptilldawn-auth-runtime']!=='native-original-source')
  return 'FORM_WRONG_RUNTIME'
 if(!(result.body instanceof Uint8Array)||result.body.byteLength===0||result.body.byteLength>8192)
  return 'FORM_BODY_SIZE'
 let parsed
 try{parsed=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(result.body))}
 catch{return 'FORM_BODY_INVALID'}
 return hostedStaffLoginDestination(parsed)!==null?'FORM_ACCEPTED':'FORM_RESULT'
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
export function hostedShellFailure({current,cookiePresent,pageError,loading,domError,documentStatus,assetFailed,sessionStatus,dispatchError}){
 const u=new URL(current)
 if(u.origin!==MAIN_ORIGIN)return 'SHELL_FOREIGN_ORIGIN'
 if(!cookiePresent)return 'SHELL_NO_BROWSER_COOKIE'
 if(documentStatus!==null&&documentStatus!==200)return 'SHELL_DOCUMENT_HTTP'
 if(assetFailed)return 'SHELL_ASSET_HTTP'
 if(sessionStatus!==null&&sessionStatus!==200)return 'SHELL_SIGNED_DATABASE_HTTP'
 if(domError||pageError)return 'SHELL_CLIENT_ERROR'
 if(authStates.has(u.pathname.split('/')[1]))return 'SHELL_AUTH_REDIRECT'
 if(dispatchError)return 'SHELL_TRANSPORT_ERROR'
 if(loading)return 'SHELL_STILL_LOADING'
 return 'SHELL_HYDRATION'
}
