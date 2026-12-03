import {WorkflowEntrypoint} from 'cloudflare:workers'
import {createServerClient,parseCookieHeader} from '@supabase/ssr'
import {createClient} from '@supabase/supabase-js'
import {MAIN_QA_DATABASE} from '../src/api/runtime-scope.ts'
import {inspectHostedNativeStaff,hostedStaffFixtureEmail} from './hosted-native-staff-proof.mjs'
import {inspectHostedQaDraft} from './hosted-native-qa-draft-proof.mjs'
import {qaDraftScope} from './hosted-native-qa-draft-boundary.mjs'
import {inspectHostedQaRecovery} from './hosted-native-qa-recovery-proof.mjs'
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
    if(this.env.QA_RECOVERY_MODE==='true'){
     if(portal!=='staff'||typeof this.env.QA_RECOVERY!=='string')throw Error('HOSTED_NATIVE_RECOVERY_SCOPE')
     const {recoverySecret,newPassword}=JSON.parse(this.env.QA_RECOVERY)
     return JSON.stringify(await inspectHostedQaRecovery({binding:this.env.STANDALONE,run,attempt,
      id,password,recoverySecret,newPassword,readIssuedToken}))
    }
    const duringSigned=this.env.QA_WRITE_DRAFT==='true'?async({cookie,token})=>{
     if(portal!=='administration')throw Error('HOSTED_NATIVE_DRAFT_ROLE')
     const scope=qaDraftScope({run,attempt,userId:id,start:this.env.QA_START})
     const client=createClient(MAIN_QA_DATABASE,pub,{global:{headers:{Authorization:'Bearer '+token}},
      auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}})
     const lookupOwnedDraft=async where=>{
      let query=client.from('events').select('id,created_by,status,name')
      for(const [field,value]of Object.entries(where))query=query.eq(field,value)
      const {data,error}=await query.maybeSingle()
      if(error)throw Error('HOSTED_NATIVE_DRAFT_LOOKUP')
      return data
     }
     const lookupOwnedBooking=async where=>{
      let query=client.from('admin_artist_bookings').select('id,event_id,created_by,status,artist_name,fee_amount,rider_notes,internal_notes,agency_contact_id')
      for(const [field,value]of Object.entries(where))query=query.eq(field,value)
      const {data,error}=await query.maybeSingle()
      if(error)throw Error('HOSTED_NATIVE_DRAFT_BOOKING_LOOKUP')
      return data
     }
     return inspectHostedQaDraft({binding:this.env.STANDALONE,scope,cookie,lookupOwnedDraft,lookupOwnedBooking})
    }:null
    const proof=await inspectHostedNativeStaff({binding:this.env.STANDALONE,run,attempt,
     id,password,email:hostedStaffFixtureEmail(run,attempt,portal),readIssuedToken,portal,duringSigned})
    return JSON.stringify(proof)
   }catch(error){
    const tag=String(error?.message??'')
    return JSON.stringify({failure:/^HOSTED_NATIVE_(?:STAFF|DRAFT|RECOVERY)_[A-Z_0-9]{1,60}$/.test(tag)?tag:'HOSTED_NATIVE_STAFF_UNEXPECTED'})
   }
  })
 }
}
