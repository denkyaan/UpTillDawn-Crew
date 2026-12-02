// Prove real Supabase recovery-token consumption and password reset without a
// real mailbox, hosted account, e-mail provider, or deployed Worker mutation.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {createClient} from '@supabase/supabase-js'
import {parseCookieHeader} from '@supabase/ssr'

const local='http://127.0.0.1:54321'
const postgres='postgresql://postgres:postgres@127.0.0.1:54322/postgres'

function setCookies(jar,response){
 for(const line of response.headers.getSetCookie()){
  for(const entry of parseCookieHeader(line.split(';',1)[0])){
   if(!entry.value||/;\s*Max-Age=0(?:;|$)/i.test(line))jar.delete(entry.name)
   else jar.set(entry.name,entry.value)
  }
 }
}
const isAuth=name=>/^sb-[a-z0-9]+-auth-token(?:\.\d+)?$/i.test(name)
const cookieHeader=jar=>[...jar].map(([name,value])=>name+'='+encodeURIComponent(value)).join('; ')
const auth={persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}
const pwd=()=>randomUUID().replaceAll('-','')+'-Aa1!'

export async function proveRecoveryCallback({origin,backend,dispatch,expectedRuntime=null}){
 assert.equal(process.env.NEXT_PUBLIC_SUPABASE_URL,local)
 assert.equal(process.env.BOT_SUPABASE_URL,local)
 assert.equal(process.env.BOT_DB_URL,postgres)
 assert.ok((backend==='original'&&origin==='http://127.0.0.1:3000')||
  (backend==='standalone'&&origin==='https://uptilldawn-main.uptilldawn.workers.dev'))
 const service=process.env.BOT_SERVICE_ROLE_KEY
 const anon=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
 assert.ok(service&&anon&&service!==anon)
 const admin=createClient(local,service,{auth})
 const publicClient=createClient(local,anon,{auth})
 const email='local-recovery-'+backend+'-'+randomUUID()+'@bots.uptilldawn.test'
 const initial=pwd(),updated=pwd(),jar=new Map()
 let stage='fixture-create',id
 try{
  const fresh=await admin.auth.admin.createUser({email,password:initial,email_confirm:true})
  if(fresh.error||!fresh.data.user?.id)throw Error('RECOVERY_FIXTURE_CREATE_FAILED')
  id=fresh.data.user.id
  stage='generate-one-use-token'
  // Supabase creates a real token record but this endpoint does not send mail.
  const link=await admin.auth.admin.generateLink({type:'recovery',email})
  const token=link.data?.properties?.hashed_token
  assert.ok(!link.error&&typeof token==='string'&&token.length>20)
  const callback=new URL('/auth/callback',origin)
  callback.searchParams.set('next','/auth/reset-password')
  callback.searchParams.set('type','recovery')
  callback.searchParams.set('token_hash',token)
  stage='consume-callback'
  const first=await dispatch(new Request(callback,{redirect:'manual'}))
  assert.ok([302,303,307,308].includes(first.status))
  assert.equal(first.headers.get('location'),origin+'/auth/reset-password')
  if(expectedRuntime)assert.equal(first.headers.get('x-uptilldawn-auth-runtime'),expectedRuntime)
  setCookies(jar,first)
  assert.ok([...jar.keys()].some(isAuth))
  stage='reject-replayed-token'
  const repeated=await dispatch(new Request(callback,{redirect:'manual'}))
  assert.equal(repeated.headers.get('location'),origin+'/forgot-password?error=invalid_or_expired')
  assert.equal(repeated.headers.getSetCookie().some(line=>/^[^=]+-auth-token(?:\.\d+)?=[^;\s]+/.test(line)),false)
  stage='update-password'
  const fields=new FormData()
  for(const [name,value] of Object.entries({_action:'updatePassword',password:updated,confirm_password:updated}))fields.set(name,value)
  const changed=await dispatch(new Request(origin+'/api/auth/account-action',{method:'POST',
   body:fields,headers:{Origin:origin,'Sec-Fetch-Site':'same-origin',Cookie:cookieHeader(jar)},redirect:'manual'}))
  assert.equal(changed.status,200)
  const result=await changed.json()
  assert.equal(result.success===true,true)
  setCookies(jar,changed)
  assert.ok(![...jar.keys()].some(isAuth),'RESET_MUST_CLEAR_THE_RECOVERY_SESSION')
  stage='verify-new-and-old-passwords'
  const old=await publicClient.auth.signInWithPassword({email,password:initial})
  assert.equal(old.error?.code,'invalid_credentials')
  const current=await publicClient.auth.signInWithPassword({email,password:updated})
  assert.equal(!current.error&&current.data.user?.id===id,true)
  await publicClient.auth.signOut({scope:'local'})
  return {backend,ownFixture:true,tokenOneUse:true,passwordChanged:true,sessionCleared:true,
   newPasswordSignedIn:true,actualEmailDelivered:false,hostedCallbackVerified:false}
 }catch{throw Error('RECOVERY_FAILED_'+stage.toUpperCase().replaceAll('-','_'))}
 finally{
  if(id){
   const deleted=await admin.auth.admin.deleteUser(id)
   if(deleted.error)throw Error('RECOVERY_FIXTURE_CLEANUP_FAILED')
  }
 }
}
