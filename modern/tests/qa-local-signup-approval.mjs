import {randomUUID} from 'node:crypto'
import {setTimeout as delay} from 'node:timers/promises'
import {createClient} from '@supabase/supabase-js'
import {MAIN_ORIGIN} from '../src/api/runtime-scope.ts'

const db='http://127.0.0.1:54321',mail='http://127.0.0.1:54324',original='http://127.0.0.1:3000'
const auth={persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}
const uuid=/^[a-z0-9]{8}(?:-[a-z0-9]{4}){3}-[a-z0-9]{12}$/i
const check=(ok,name)=>{if(!ok)throw Error('SIGNUP_QA_'+name)}
const harmlessRedirect=(response,origin,path)=>{
 const value=response.headers.get('location')
 if(!value||![302,303,307,308].includes(response.status))return false
 const u=new URL(value,origin)
 return (u.origin===origin||origin===original&&u.origin==='http://localhost:3000')&&
  u.pathname===path&&!u.username&&!u.password&&!u.hash
}
export function localSignupCallback(html,origin){
 for(const match of html.matchAll(/href=["']([^"']+)["']/gi)){
  let u
  try{u=new URL(match[1].replace(/&amp;/g,'&'))}catch{continue}
  const tok=u.searchParams.get('token_hash')
  if(u.origin===origin&&u.pathname==='/auth/callback'&&!u.hash&&!u.username&&!u.password&&
   u.searchParams.size===2&&u.searchParams.get('type')==='signup'&&/^[A-Za-z0-9_-]{20,256}$/.test(tok??''))return u
 }
 return null
}
// Only the test harness owns this transport. The Worker stays under the
// existing fetch guard and never gets a route to the mailbox.
export function localSignupMailbox(transport){
 return async function read(path){
  const u=new URL(path,mail)
  const search=u.pathname==='/api/v1/search'&&u.searchParams.size===1&&
   /^to:local-signup-(?:original|standalone)-[a-f0-9-]{36}@bots\.uptilldawn\.test$/.test(u.searchParams.get('query')??'')
  const message=/^\/api\/v1\/message\/[A-Za-z0-9_-]{6,128}$/.test(u.pathname)&&!u.search
  check(u.origin===mail&&!u.username&&!u.password&&!u.hash&&(search||message),'MAIL_SCOPE')
  const r=await transport(u,{method:'GET',redirect:'error',signal:AbortSignal.timeout(3000)})
  check(r.ok,'LOCAL_MAILBOX');return r.json()
 }
}
export async function proveLocalSignupApproval({origin,backend,dispatch,mailTransport,expectedRuntime=null}){
 const env=process.env
 check(env.UPT_DISPOSABLE_SIGNUP_MAIL==='1'&&env.NEXT_PUBLIC_SUPABASE_URL===db&&env.BOT_SUPABASE_URL===db&&
  env.BOT_DB_URL==='postgresql://postgres:postgres@127.0.0.1:54322/postgres'&&
  (backend==='original'&&origin===original||backend==='standalone'&&origin===MAIN_ORIGIN),'SCOPE')
 const json=localSignupMailbox(mailTransport)
 const service=env.BOT_SERVICE_ROLE_KEY,anon=env.NEXT_PUBLIC_SUPABASE_ANON_KEY
 check(service&&anon&&service!==anon,'KEY_SCOPE')
 const email='local-signup-'+backend+'-'+randomUUID()+'@bots.uptilldawn.test'
 const password=randomUUID().replaceAll('-','')+'-Aa1!'
 const admin=createClient(db,service,{auth})
 const send=(path,values)=>{
  const form=new FormData()
  for(const [k,v]of Object.entries(values))form.set(k,v)
  return dispatch(new Request(origin+path,{method:'POST',redirect:'manual',body:form,
   headers:{Origin:origin,'Sec-Fetch-Site':'same-origin'}}))
 }
 let id,stage='FORM'
 try{
  const signup=await send('/api/auth/account-action',{_action:'signUp',email,password,confirm_password:password,full_name:'Local signup QA'})
  const result=await signup.json()
  if(typeof result.userId==='string'&&uuid.test(result.userId))id=result.userId
  check(signup.status===200&&result.success===true&&result.redirectTo==='/verify-email'&&id,'FORM')
  if(expectedRuntime)check(signup.headers.get('x-uptilldawn-auth-runtime')===expectedRuntime,'FORM_RUNTIME')
  stage='PENDING_EMAIL'
  const readUser=async()=>{
   const r=await admin.auth.admin.getUserById(id)
   check(!r.error&&r.data.user?.id===id&&r.data.user?.email===email,'EXACT_USER')
   return r.data.user
  }
  check(!(await readUser()).email_confirmed_at,'PENDING_EMAIL')
  const login=()=>send('/api/auth/portal-login',{email,password,portal:'staff'})
  const before=await login()
  check((await before.json()).code==='email_not_confirmed','LOGIN_BEFORE_EMAIL')
  stage='LOCAL_MAILBOX'
  let callback
  for(let i=0;i<24&&!callback;i++){
   const list=await json('/api/v1/search?query='+encodeURIComponent('to:'+email))
   const hits=(list.messages??[]).filter(m=>m.To?.some(to=>to.Address===email))
   check(hits.length<=1,'MAIL_DUPLICATE')
   if(hits[0]){
    const id=hits[0].ID
    check(typeof id==='string'&&/^[A-Za-z0-9_-]{6,128}$/.test(id),'MAIL_ID')
    const message=await json('/api/v1/message/'+id)
    check(message.To?.some(to=>to.Address===email),'MAIL_RECIPIENT')
    callback=localSignupCallback(message.HTML??'',origin)
    check(callback,'MAIL_CALLBACK_ORIGIN')
   }
   if(!callback)await delay(400)
  }
  check(callback,'MAIL_MISSING')
  stage='CALLBACK'
  const verified=await dispatch(new Request(callback,{redirect:'manual'}))
  check(harmlessRedirect(verified,origin,'/pending-approval'),'CALLBACK_REDIRECT')
  check(Boolean((await readUser()).email_confirmed_at),'EMAIL_VERIFIED')
  const repeated=await dispatch(new Request(callback,{redirect:'manual'}))
  check(harmlessRedirect(repeated,origin,'/verify-email'),'CALLBACK_REPLAY')
  stage='ADMIN_APPROVAL_GATE'
  const pending=await login()
  check((await pending.json()).redirectTo==='/pending-approval','BEFORE_APPROVAL')
  const approve=await admin.from('profiles').update({approved:true}).eq('id',id)
   .eq('approved',false).eq('role','staff').select('id,approved,role').single()
  check(!approve.error&&approve.data?.id===id&&approve.data?.approved===true&&approve.data?.role==='staff','APPROVAL_FIXTURE')
  const after=await login(),accepted=await after.json()
  check(after.status===200&&accepted.success===true&&accepted.redirectTo==='/'&&
   after.headers.getSetCookie().some(line=>/^[^=]+-auth-token(?:\.\d+)?=[^;\s]+/.test(line)),'AFTER_APPROVAL')
  return {backend,ownSignup:true,localSmtpMessageReceived:true,canonicalCallback:true,tokenOneUse:true,
   pendingApprovalEnforced:true,staffLoginAfterApproval:true,externalMailDelivered:false,hostedCallbackVerified:false}
 }catch(error){
  if(/^SIGNUP_QA_[A-Z_]{1,60}$/.test(error?.message??''))throw error
  throw Error('SIGNUP_QA_'+stage)
 }finally{
  if(id){
   const current=await admin.auth.admin.getUserById(id)
   check(!current.error&&current.data.user?.id===id&&current.data.user?.email===email,'CLEANUP_SCOPE')
   check(!(await admin.auth.admin.deleteUser(id)).error,'CLEANUP')
   const gone=await admin.auth.admin.getUserById(id)
   check(gone.error?.status===404&&!gone.data?.user,'CLEANUP_VERIFY')
  }
 }
}
