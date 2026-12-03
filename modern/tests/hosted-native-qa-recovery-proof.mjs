import {MAIN_ORIGIN,MAIN_QA_DATABASE} from '../src/api/runtime-scope.ts'
import {hostedStaffFixtureEmail,inspectHostedNativeStaff} from './hosted-native-staff-proof.mjs'
const keyPrefix='sb-'+new URL(MAIN_QA_DATABASE).hostname.split('.')[0]+'-auth-token'
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const check=(x,tag)=>{if(!x)throw Error('HOSTED_NATIVE_RECOVERY_'+tag)}
const formOf=values=>{const f=new FormData();for(const [k,v]of Object.entries(values))f.set(k,v);return f}
function cookies(response){
 const h=response.headers
 const lines=typeof h.getSetCookie==='function'?h.getSetCookie():h.getAll('Set-Cookie')
 return lines.filter(line=>{
  const [name]=line.split('=',1)
  return name===keyPrefix||name.startsWith(keyPrefix+'.')
 }).map(line=>{
  check(!/;\s*domain=/i.test(line),'COOKIE_DOMAIN')
  const pair=line.split(';',1)[0],eq=pair.indexOf('='),name=pair.slice(0,eq)
  return {name,pair,active:pair.length>eq+1&&!/;\s*max-age=0(?:;|$)/i.test(line)}
 })
}
function redirectTo(res,path){
 check([302,303,307,308].includes(res.status)&&res.headers.get('location')===MAIN_ORIGIN+path&&
  res.headers.get('x-uptilldawn-auth-runtime')==='native-original-source','CALLBACK_REDIRECT')
}
export async function inspectHostedQaRecovery({binding,run,attempt,id,password,recoverySecret,newPassword,readIssuedToken}){
 const email=hostedStaffFixtureEmail(run,attempt)
 check(uuid.test(id)&&/^[A-Za-z0-9_-]{20,256}$/.test(recoverySecret)&&typeof newPassword==='string'&&typeof password==='string'&&
  newPassword.length>=32&&password.length>=32&&newPassword!==password,'FIXTURE_SCOPE')
 const headers={Origin:MAIN_ORIGIN,'Sec-Fetch-Site':'same-origin',Accept:'application/json'}
 const req=(url,method,extra={},body)=>binding.fetch(new Request(url,{method,headers:{...headers,...extra},body,redirect:'manual'}))
 const callback=new URL('/auth/callback',MAIN_ORIGIN)
 callback.search=new URLSearchParams({next:'/auth/reset-password',type:'recovery',token_hash:recoverySecret})
 const initial=await req(callback,'GET')
 redirectTo(initial,'/auth/reset-password')
 const active=cookies(initial).filter(x=>x.active)
 check(active.length>0&&active.length<=10&&new Set(active.map(x=>x.name)).size===active.length,'SESSION_COOKIE')
 const cookie=active.map(x=>x.pair).join('; ')
 const issued=await readIssuedToken(cookie)
 check(typeof issued==='string'&&/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(issued)&&issued.length<=8192,'TOKEN_SHAPE')
 const authenticated=await req(MAIN_ORIGIN+'/api/v1/session','GET',{Authorization:'Bearer '+issued})
 check(authenticated.status===200,'SESSION_STATUS')
 const actor=await authenticated.json()
 check(actor?.id===id&&actor.role==='staff'&&actor.effectiveRole==='staff'&&actor.owner===false,'EXACT_RESET_ACTOR')
 const repeated=await req(callback,'GET')
 redirectTo(repeated,'/forgot-password?error=invalid_or_expired')
 check(!cookies(repeated).some(x=>x.active),'REPLAY_SESSION')
 const changed=await req(MAIN_ORIGIN+'/api/auth/account-action','POST',{Cookie:cookie},
  formOf({_action:'updatePassword',password:newPassword,confirm_password:newPassword}))
 check(changed.status===200&&(await changed.json())?.success===true,'PASSWORD_UPDATE')
 const clearing=cookies(changed)
 check(!clearing.some(x=>x.active)&&active.every(x=>clearing.some(y=>y.name===x.name&&!y.active)),'SESSION_NOT_CLEARED')
 const old=await req(MAIN_ORIGIN+'/api/auth/portal-login','POST',{},formOf({email,password,portal:'staff'}))
 check(old.status===200&&(await old.json())?.code==='invalid_credentials'&&!cookies(old).some(x=>x.active),'OLD_PASSWORD')
 const now=await inspectHostedNativeStaff({binding,run,attempt,email,password:newPassword,id,readIssuedToken})
 return {...now,canonicalRecoveryCallback:true,tokenOneUse:true,passwordChanged:true,resetSessionCleared:true,
  oldPasswordRejected:true,newPasswordSignedIn:true}
}
