import assert from 'node:assert/strict'
import app from '../src/api/worker.ts'
import {MAIN_ORIGIN,MAIN_QA_DATABASE} from '../src/api/runtime-scope.ts'

export const testEnvironment={
 SUPABASE_URL:MAIN_QA_DATABASE,SUPABASE_ANON_KEY:'sb_publishable_signed_register_fixture',
 UPT_MIGRATION_RUNTIME_TARGET:'main-standalone',UPT_MIGRATION_NATIVE_AUTH_ENABLED:'true',
 UPT_MIGRATION_ALLOW_WRITES:'true',UPT_STAFF_REGISTER_HTTP_ENABLED:'true',UPT_STAFF_REGISTER_RUNTIME:'main',
}
export const fixturePilotExpiry=()=>new Date(Date.now()+60*60*1000).toISOString()
export const staffCookie=actor=>{
 const b64=value=>Buffer.from(JSON.stringify(value)).toString('base64url')
 const user={id:actor,email:'qa@example.invalid',aud:'authenticated',role:'authenticated',
  app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
 const expires_at=Math.floor(Date.now()/1000)+3600
 const token=b64({alg:'HS256'})+'.'+b64({sub:actor,exp:expires_at,role:'authenticated'})+'.fixture'
 return {token,cookie:'sb-npbjrtiolqperdgljnhi-auth-token=base64-'+b64({
  access_token:token,token_type:'bearer',refresh_token:'fixture-refresh',expires_at,expires_in:3600,user,
 })}
}
export async function withSignedStaffWorker({actor,testEvent,lookupIdentity,replayRpc,packed=false,disposable=false,operational=false},exercise){
 const configured=operational?{...testEnvironment,UPT_STAFF_REGISTER_RUNTIME:undefined,UPT_STAFF_REGISTER_HTTP_ENABLED:undefined,
  UPT_MAIN_OWN_REGISTER_ENABLED:'true'}:{...testEnvironment,UPT_STAFF_REGISTER_PILOT_EXPIRES_AT:fixturePilotExpiry(),
  UPT_STAFF_REGISTER_MAIN_TEST_EVENT:testEvent,UPT_STAFF_REGISTER_MAIN_TEST_OPERATOR:actor}
 const rpcName=operational?'upt_own_register_staff_operational':'upt_own_register_staff_transport'
 const {token,cookie}=staffCookie(actor)
 const original=globalThis.fetch
 const calls=[],violations=[]
 async function fixtureFetch(req){
  const u=new URL(req.url)
  if(u.origin!==MAIN_QA_DATABASE||req.method!=='POST'||req.headers.get('authorization')!=='Bearer '+token||
     req.headers.get('apikey')!==testEnvironment.SUPABASE_ANON_KEY||
     !['/rest/v1/rpc/upt_current_session_context','/rest/v1/rpc/'+rpcName].includes(u.pathname)){
   violations.push('non-fixture backend request')
   return Response.json({message:'Not an approved fixture request'},{status:503})
  }
  calls.push(u.pathname)
  if(u.pathname==='/rest/v1/rpc/upt_current_session_context')return Response.json(await lookupIdentity())
  try{return Response.json(await replayRpc(await req.json(),req.signal))}
  catch(error){
   if(error instanceof TypeError)throw error // Fetch-level failure: the response never reached the app.
   return Response.json({message:'fixture checkout unavailable',code:'42501'},{status:403})
  }
 }
 let runtime,disabledRuntime
 const request=(path,{body,cookies=cookie,origin=MAIN_ORIGIN,extra={},signal}={})=>
  new Request(origin+'/api/crew/register/'+path,{
   signal,method:body===undefined?'GET':'POST',
   headers:{Cookie:cookies,'Sec-Fetch-Site':'same-origin',...(body===undefined?{}:{Origin:origin,'Content-Type':'application/json'}),...extra},
   ...(body===undefined?{}:{body:JSON.stringify(body)}),
  })
 try{
  if(packed){
   const {openPackedStaffRegisterRuntime}=await import('./packed-staff-register-runtime.mjs')
   // The ordinary cashier is now enabled in the canonical release. Test
   // the closed route with that independent feature explicitly off as well
   // as no pilot activation, while keeping the exact packaged Worker.
   disabledRuntime=await openPackedStaffRegisterRuntime({
    SUPABASE_ANON_KEY:testEnvironment.SUPABASE_ANON_KEY,UPT_MAIN_OWN_REGISTER_ENABLED:'false',
   },fixtureFetch,disposable)
   const disabled=await disabledRuntime.call(request('active-register'))
   assert.equal(disabled.status,404)
   assert.deepEqual(calls,[],'packaged register with both entry points off must not call the DB')
   await disabledRuntime.close()
   disabledRuntime=null
   runtime=await openPackedStaffRegisterRuntime(configured,fixtureFetch,disposable)
  }else{
   globalThis.fetch=(input,init)=>fixtureFetch(new Request(input,init))
  }
  const call=(path,opts={})=>runtime?runtime.call(request(path,opts)):
   app.request(request(path,opts),{},opts.env??configured)
  return await exercise({call,calls,configured})
 }finally{
  globalThis.fetch=original
  await runtime?.close()
  await disabledRuntime?.close()
  assert.deepEqual(violations,[],'the runtime may only use the signed loopback stand-ins')
 }
}
