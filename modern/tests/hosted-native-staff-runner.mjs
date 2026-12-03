import {WorkflowEntrypoint} from 'cloudflare:workers'
import {createServerClient,parseCookieHeader} from '@supabase/ssr'
import {MAIN_QA_DATABASE} from '../src/api/runtime-scope.ts'
import {inspectHostedNativeStaff,hostedStaffFixtureEmail} from './hosted-native-staff-proof.mjs'
export default {fetch:()=>new Response(null,{status:404})}
export class PrivateStaffAuthentication extends WorkflowEntrypoint {
 async run(_event,step){
  return step.do('private-staff-auth',{retries:{limit:0,delay:'1 second'},timeout:'35 seconds'},async()=>{
   try{
    const {STAFF_RUN:run,STAFF_ATTEMPT:attempt,STAFF_ID:id,QA_PORTAL:portal,QA_PASSWORD:password,QA_PUBLIC_KEY:pub}=this.env
    const readIssuedToken=async cookie=>{
     // Only deserialize the current signed cookie here, and fail closed on
     // any refresh attempt. The app Worker verifies the token's identity.
     const client=createServerClient(MAIN_QA_DATABASE,pub,{
      global:{fetch:async()=>{throw Error('HOSTED_NATIVE_STAFF_UNEXPECTED_REFRESH')}},
      cookies:{getAll:()=>parseCookieHeader(cookie),setAll:()=>{}}
     })
     const {data,error}=await client.auth.getSession()
     if(error)throw Error('HOSTED_NATIVE_STAFF_COOKIE_DECODE')
     return data?.session?.access_token
    }
    const proof=await inspectHostedNativeStaff({binding:this.env.STANDALONE,run,attempt,
     id,password,email:hostedStaffFixtureEmail(run,attempt,portal),readIssuedToken,portal})
    return JSON.stringify(proof)
   }catch(error){
    const tag=String(error?.message??'')
    return JSON.stringify({failure:/^HOSTED_NATIVE_STAFF_[A-Z_]{1,60}$/.test(tag)?tag:'HOSTED_NATIVE_STAFF_UNEXPECTED'})
   }
  })
 }
}
