import assert from 'node:assert/strict'
import app from '../src/api/worker.ts'
import {MAIN_ORIGIN,MAIN_QA_DATABASE} from '../src/api/runtime-scope.ts'

export const testEnvironment={
 SUPABASE_URL:MAIN_QA_DATABASE,SUPABASE_ANON_KEY:'sb_publishable_signed_register_fixture',
 UPT_MIGRATION_RUNTIME_TARGET:'main-standalone',UPT_MIGRATION_NATIVE_AUTH_ENABLED:'true',
 UPT_MIGRATION_ALLOW_WRITES:'true',UPT_STAFF_REGISTER_HTTP_ENABLED:'true',UPT_STAFF_REGISTER_RUNTIME:'main',
}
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
export async function withSignedStaffWorker({actor,testEvent,lookupIdentity,replayRpc},exercise){
 const configured={...testEnvironment,UPT_STAFF_REGISTER_MAIN_TEST_EVENT:testEvent,UPT_STAFF_REGISTER_MAIN_TEST_OPERATOR:actor}
 const {token,cookie}=staffCookie(actor)
 const original=globalThis.fetch
 const calls=[]
 globalThis.fetch=async (input,init)=>{
  const req=new Request(input,init)
  const u=new URL(req.url)
  assert.equal(u.origin,MAIN_QA_DATABASE,'no external traffic is permitted')
  assert.equal(req.method,'POST','Supabase always uses a user-bound POST to these fixed functions')
  assert.equal(req.headers.get('authorization'),'Bearer '+token)
  assert.equal(req.headers.get('apikey'),testEnvironment.SUPABASE_ANON_KEY)
  calls.push(u.pathname)
  if(u.pathname==='/rest/v1/rpc/upt_current_session_context')return Response.json(await lookupIdentity())
  assert.equal(u.pathname,'/rest/v1/rpc/upt_own_register_staff_transport')
  try{return Response.json(await replayRpc(await req.json()))}
  catch(error){
   if(error instanceof TypeError)throw error // Fetch-level failure: the response never reached the app.
   return Response.json({message:'fixture checkout unavailable',code:'42501'},{status:403})
  }
 }
 const call=(path,{body,cookies=cookie,origin=MAIN_ORIGIN,env=configured,extra={}}={})=>
  app.request(new Request(origin+'/api/crew/register/'+path,{
   method:body===undefined?'GET':'POST',
   headers:{Cookie:cookies,'Sec-Fetch-Site':'same-origin',...(body===undefined?{}:{Origin:origin,'Content-Type':'application/json'}),...extra},
   ...(body===undefined?{}:{body:JSON.stringify(body)}),
  }),{},env)
 try{return await exercise({call,calls,configured})}finally{globalThis.fetch=original}
}
