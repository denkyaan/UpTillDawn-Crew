// Exercise only an explicitly issued scratch Staff identity on a private
// service binding. No caller-supplied route, origin or arbitrary account.
import {MAIN_ORIGIN,MAIN_QA_DATABASE} from '../src/api/runtime-scope.ts'

const keyPrefix='sb-'+new URL(MAIN_QA_DATABASE).hostname.split('.')[0]+'-auth-token'
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const verify=(truth,tag)=>{if(!truth)throw Error('HOSTED_NATIVE_STAFF_'+tag)}
const roles=Object.freeze({
 staff:Object.freeze({dbRole:'staff',redirect:'/'}),
 responsible:Object.freeze({dbRole:'responsible_lead',redirect:'/'}),
 promotion:Object.freeze({dbRole:'staff',redirect:'/portals/promotion',grant:'promoter'}),
 administration:Object.freeze({dbRole:'staff',redirect:'/portals/administration',grant:'administrative_staff'}),
})
export const hostedOperationalRoles=Object.freeze(Object.keys(roles))
export function standalonePortal(portal){
 verify(Object.hasOwn(roles,portal),'ROLE_SCOPE')
 return roles[portal]
}
export function hostedStaffFixtureEmail(run,attempt,portal='staff') {
 standalonePortal(portal)
 verify(/^\d{1,15}$/.test(run)&&/^\d{1,4}$/.test(attempt),'RUN_SCOPE')
 return 'e2e-main-standalone-'+run+'-'+attempt+'-'+portal+'@uptilldawn.test'
}
export function sessionCookie(headers){
 const exact=new Set()
 const all=typeof headers.getSetCookie==='function'?headers.getSetCookie():headers.getAll('Set-Cookie')
 for(const line of all){
  const pair=line.split(';',1)[0],index=pair.indexOf('='),name=pair.slice(0,index)
  if(name!==keyPrefix&&!name.startsWith(keyPrefix+'.'))continue
  verify(index>0&&pair.length>index+1&&!exact.has(name)&&!/;\s*domain=/i.test(line),'COOKIE_SHAPE')
  exact.add(name)
 }
 verify(exact.size>0&&exact.size<=10,'COOKIE_COUNT')
 // Never forward unrelated cookies into a signed session request.
 return all.map(row=>row.split(';',1)[0]).filter(pair=>exact.has(pair.slice(0,pair.indexOf('=')))).join('; ')
}
export async function inspectHostedNativeStaff({binding,run,attempt,email,password,id,readIssuedToken,portal='staff',duringSigned=null}) {
 const scope=standalonePortal(portal)
 verify(typeof binding?.fetch==='function'&&email===hostedStaffFixtureEmail(run,attempt,portal)&&uuid.test(id)&&
  typeof password==='string'&&password.length>=32&&typeof readIssuedToken==='function','FIXTURE')
 const req=(path,method,headers,body)=>binding.fetch(new Request(MAIN_ORIGIN+path,{method,headers,body,redirect:'manual'}))
 const headers={Origin:MAIN_ORIGIN,'Sec-Fetch-Site':'same-origin',Accept:'application/json'}
 const anonymous=await req('/api/v1/session','GET',headers)
 verify(anonymous.status===401,'ANONYMOUS')
 const form=new FormData()
 form.set('email',email);form.set('password',password);form.set('portal',portal)
 const auth=await req('/api/auth/portal-login','POST',headers,form)
 verify(auth.status===200&&auth.headers.get('x-uptilldawn-auth-runtime')==='native-original-source'&&
  /\bno-store\b/.test(auth.headers.get('cache-control')??''),'DIRECT_FORM')
 const cookie=sessionCookie(auth.headers)
 const result=await auth.json()
 verify(result?.success===true&&result.redirectTo===scope.redirect,'EXACT_DESTINATION')
 // Decode the issued server cookie with the pinned SSR SDK in the runner.
 // Its local claims are not trusted until the hosted service validates them.
 const token=await readIssuedToken(cookie)
 verify(typeof token==='string'&&/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)&&token.length<=8192,'TOKEN_SHAPE')
 const session=await req('/api/v1/session','GET',{...headers,Authorization:'Bearer '+token})
 verify(session.status===200&&/\bno-store\b/.test(session.headers.get('cache-control')??''),'SIGNED_SESSION')
 const actor=await session.json()
 verify(actor?.id===id&&actor.role===scope.dbRole&&actor.owner===false,'EXPECTED_OPERATIONAL_IDENTITY')
 // The orchestration creates no event or responsible assignment. The real
 // time-bound policy must resolve an unassigned Responsible to Staff while
 // keeping their real, canonical Responsible lead role. Do not waive this
 // distinction or accept an unintended out-of-window escalation.
 verify(actor.effectiveRole==='staff','EXPECTED_UNASSIGNED_EFFECTIVE_STAFF')
 const signedPage=await req('/api/migration/view-data','POST',{...headers,Cookie:cookie,'Content-Type':'application/json'},
  JSON.stringify({id:'portal-preference',args:[]}))
 verify(signedPage.status===200&&Object.hasOwn((await signedPage.json())?.value??{},'lastPortal'),'COOKIE_AUTHENTICATED_READ')
 let writeProof=null,failed
 try{if(duringSigned)writeProof=await duringSigned({cookie,token})}catch(error){failed=error}
 // Original signOut can revoke all sessions. Exact run-owned account only,
 // after the signed endpoint verifies it. A mismatch must never log out
 // some other identity. The caller separately cleans up our known QA user.
 const logout=new FormData();logout.set('_action','signOut')
 const ended=await req('/api/auth/account-action','POST',{...headers,Cookie:cookie},logout)
 verify(ended.status===200&&(await ended.json())?.success===true,'LOGOUT')
 if(failed)throw failed
 return {directForm:true,canonicalPortalRedirect:true,hostOnlySessionCookie:true,expectedPortalRead:true,nativeLogout:true,...writeProof}
}
