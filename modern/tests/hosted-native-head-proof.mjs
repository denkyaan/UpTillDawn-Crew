import {MAIN_ORIGIN,MAIN_QA_DATABASE} from '../src/api/runtime-scope.ts'
import {sessionCookie} from './hosted-native-staff-proof.mjs'

const email='e2e-head-admin@uptilldawn.test'
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const jwt=/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/
const check=(condition,step)=>{if(!condition)throw Error('HOSTED_NATIVE_HEAD_'+step)}

// This existing QA bot is checked through an independent, read-only snapshot.
// Never provision, promote or reassign a Head or Maker.
export async function inspectHeadFixture(service){
 const {data:seat,error:seatError}=await service.from('upt_organization_leadership')
  .select('user_id').eq('slot','head').maybeSingle()
 check(!seatError&&uuid.test(seat?.user_id??''),'QA_SEAT')
 const id=seat.user_id
 const [account,profile,mode]=await Promise.all([
  service.auth.admin.getUserById(id),
  service.from('profiles').select('role,approved,account_blocked').eq('id',id).maybeSingle(),
  service.from('admin_role_modes').select('active_role').eq('user_id',id).maybeSingle()
 ])
 check(!account.error&&account.data?.user?.id===id&&account.data.user.email===email&&
  !profile.error&&profile.data?.role==='admin'&&profile.data.approved===true&&
  profile.data.account_blocked===false&&!mode.error&&mode.data?.active_role==='admin','QA_IDENTITY')
 return id
}

export const headProofReadOnlyEnv=env=>env?.SUPABASE_URL===MAIN_QA_DATABASE&&
 env.UPT_MIGRATION_NATIVE_AUTH_ENABLED==='true'&&env.UPT_MIGRATION_RUNTIME_TARGET==='main-standalone'&&
 env.UPT_MIGRATION_ALLOW_WRITES==='false'&&env.UPT_MIGRATION_SCANNING_ENABLED==='false'&&
 env.UPT_MIGRATION_OAUTH_ENABLED==='false'&&env.UPT_MIGRATION_EMAIL_CALLBACK_READY==='false'&&
 !env.MAIN_AUTH&&!env.MAIN_AUTH_RUNTIME

export async function inspectHostedNativeHead({binding,password,expectedId,readIssuedToken,endOnlyThisSession,verifyHeadUnchanged}){
 check(typeof binding?.fetch==='function'&&typeof password==='string'&&password.length>=24&&
  uuid.test(expectedId??'')&&typeof readIssuedToken==='function'&&typeof endOnlyThisSession==='function'&&
  typeof verifyHeadUnchanged==='function','SCOPE')
 const headers={Origin:MAIN_ORIGIN,'Sec-Fetch-Site':'same-origin',Accept:'application/json'}
 const req=(path,method,extra={},body)=>binding.fetch(new Request(MAIN_ORIGIN+path,
  {method,headers:{...headers,...extra},body,redirect:'manual'}))
 const form=new URLSearchParams({email,password})
 const auth=await req('/api/auth/admin-login','POST',{},form)
 // Fixed statuses only: never print actual redirect URLs or login headers.
 check(auth.status===303,auth.status===200?'ADMIN_FORM_REDIRECT_CONSUMED':'ADMIN_FORM_STATUS')
 check(auth.headers.get('x-uptilldawn-auth-runtime')==='native-original-source','ADMIN_FORM_RUNTIME')
 check(auth.headers.get('location')===MAIN_ORIGIN+'/admin','ADMIN_FORM_DESTINATION')
 check(/\bno-store\b/.test(auth.headers.get('cache-control')??''),'ADMIN_FORM_CACHE')
 const cookie=sessionCookie(auth.headers)
 const token=await readIssuedToken(cookie)
 check(typeof token==='string'&&token.length<=8192&&jwt.test(token),'ISSUED_SESSION')
 const session=await req('/api/v1/session','GET',{Authorization:'Bearer '+token})
 const actor=session.status===200?await session.json():null
 // Only a positively verified and exact non-Maker QA actor can be signed out.
 check(actor?.id===expectedId&&actor.role==='admin'&&actor.effectiveRole==='admin'&&actor.owner===false,'EXACT_SIGNED_ADMIN')
 try{
  const read=await req('/api/migration/view-data','POST',{Cookie:cookie,'Content-Type':'application/json'},
   JSON.stringify({id:'portal-preference',args:[]}))
  check(read.status===200&&Object.hasOwn((await read.json())?.value??{},'lastPortal'),'SIGNED_COOKIE_READ')
  check(await verifyHeadUnchanged()===true,'UNCHANGED_HEAD')
 }finally{
  check(await endOnlyThisSession(token)===true,'LOCAL_TEST_SESSION_LOGOUT')
 }
 return {nativeAdminForm:true,exactSignedHead:true,separateFromMaker:true,signedCookieRead:true,
  headSeatUnchanged:true,onlyIssuedSessionRevoked:true}
}
