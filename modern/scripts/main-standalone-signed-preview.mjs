// Fixed disposable Main QA identities only; no real user, provisioning, email,
// provider operations or app writes. Credentials and read identities stay in
// memory and are not logged or returned as evidence.
import {MAIN_ORIGIN,MAIN_QA_DATABASE} from '../src/api/runtime-scope.ts'

export const mainPreviewQaAccounts=Object.freeze([
 'e2e-head-admin@uptilldawn.test','e2e-admin@uptilldawn.test',
 'e2e-right-hand@uptilldawn.test','e2e-responsible@uptilldawn.test',
 'e2e-staff@uptilldawn.test','e2e-promotion@uptilldawn.test',
 'e2e-administration@uptilldawn.test'
])
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const jwt=/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/
const check=(condition,code)=>{if(!condition)throw Error('MAIN_SIGNED_PREVIEW_'+code)}

export async function makeSignedMainPreviewSessions({database,publishableKey,password,createClient,fetchImpl=fetch}={}){
 check(database===MAIN_QA_DATABASE&&typeof publishableKey==='string'&&publishableKey.startsWith('sb_publishable_')&&
  typeof password==='string'&&password.length>=24&&typeof createClient==='function','QA_ONLY')
 const opened=[],references=[],userIds=new Set(),sessionIds=new Set()
 let closed=false
 async function close(){
  if(closed)return
  closed=true
  let failures=0
  for(const client of opened){
   try{const response=await client.auth.signOut({scope:'local'});if(response?.error)failures++}catch{failures++}
  }
  opened.length=0
  references.length=0
  check(failures===0,'CLEANUP_INCOMPLETE')
 }
 try{
  for(const email of mainPreviewQaAccounts){
   const client=createClient(database,publishableKey,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}})
   const {data,error}=await client.auth.signInWithPassword({email,password})
   if(data?.session)opened.push(client)
   const id=data?.user?.id,token=data?.session?.access_token
   check(!error&&uuid.test(id??'')&&typeof token==='string'&&token.length<=8192&&jwt.test(token),'QA_LOGIN')
   let claim
   try{claim=JSON.parse(Buffer.from(token.split('.')[1],'base64url').toString('utf8'))}catch{check(false,'SESSION_SHAPE')}
   check(claim?.sub===id&&uuid.test(claim?.session_id??'')&&!userIds.has(id)&&!sessionIds.has(claim.session_id),'DISTINCT_ACCOUNTS')
   const source=await client.rpc('upt_current_session_context').abortSignal(AbortSignal.timeout(7000))
   const row=source?.data?.[0]
   check(!source.error&&source.data.length===1&&row.id===id&&row.approved===true&&row.account_blocked===false&&
    ['staff','responsible_lead','admin'].includes(row.role)&&
    (row.effective_role===null||['staff','responsible_lead','admin'].includes(row.effective_role))&&typeof row.is_owner==='boolean','REFERENCE_SCOPE')
   userIds.add(id)
   sessionIds.add(claim.session_id)
   references.push({token,identity:{id,role:row.role,effectiveRole:row.effective_role,owner:row.is_owner}})
  }
 }catch(error){await close();throw error}
 return {close,async read({origin,worker,version}={}){
  check(!closed&&origin===MAIN_ORIGIN&&worker==='uptilldawn-main'&&uuid.test(version??''),'CLOUD_TARGET')
  check(references.length===7&&userIds.size===7&&sessionIds.size===7,'DISTINCT_ACCOUNTS')
  // Only the exact existing Main host receives the tokens, not the control
  // plane or any redirects. The installed preview denies all app mutations.
  const gate=worker+'="'+version+'"'
  let total=0
  for(const {token,identity} of references){
   const response=await fetchImpl(origin+'/api/v1/session',{
    method:'GET',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(7000),
    headers:{Accept:'application/json',Authorization:'Bearer '+token,'Cloudflare-Workers-Version-Overrides':gate}
   })
   check(response.status===200&&/\bno-store\b/.test(response.headers.get('cache-control')??''),'HOSTED_READ')
   const row=await response.json()
   check(row&&Object.keys(row).length===4&&Object.entries(identity).every(([k,v])=>row[k]===v),'IDENTITY_DIVERGED')
   total++
  }
  return {hostedSignedAccounts:total,distinctSessions:sessionIds.size,sourceRoleFlagsVerified:true,businessWrites:0,productionTouched:false}
 }}
}
