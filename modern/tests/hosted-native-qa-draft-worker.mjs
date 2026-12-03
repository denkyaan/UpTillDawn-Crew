// Alternate entry point for the specific private QA write experiment. The
// standalone application Worker is not changed or published by this test.
import app from '../src/api/worker.ts'
import {sourceReadSession} from '../src/api/native-main-reads.ts'
import {MAIN_ORIGIN,MAIN_QA_DATABASE} from '../src/api/runtime-scope.ts'
import {readBoundedFormData} from '../../lib/bounded-form-data.ts'
import {hostedStaffFixtureEmail} from './hosted-native-staff-proof.mjs'
import {inspectQaBookingRequest,inspectQaDraftRequest,qaDraftScope} from './hosted-native-qa-draft-boundary.mjs'
const deny=()=>Response.json({error:'private_qa_scope_denied'},{status:403,headers:{'Cache-Control':'private, no-store'}})
export default {
 async fetch(request,env,ctx){
  const u=new URL(request.url)
  if(u.origin!==MAIN_ORIGIN||u.search||u.hash||env.SUPABASE_URL!==MAIN_QA_DATABASE||
   env.UPT_MIGRATION_RUNTIME_TARGET!=='main-standalone'||env.UPT_MIGRATION_NATIVE_AUTH_ENABLED!=='true'||
   env.UPT_MIGRATION_ALLOW_WRITES!=='true'||env.UPT_MIGRATION_EMAIL_CALLBACK_READY!=='false'||
   env.UPT_MIGRATION_OAUTH_ENABLED!=='false'||env.UPT_MIGRATION_SCANNING_ENABLED!=='false'||
   env.MAIN_AUTH_RUNTIME||env.MAIN_AUTH||env.RESEND_API_KEY)return deny()
  try{
   const scope=qaDraftScope({run:env.QA_RUN,attempt:env.QA_ATTEMPT,userId:env.QA_USER_ID,start:env.QA_START})
   if(u.pathname==='/api/auth/portal-login'&&request.method==='POST'){
    const form=await readBoundedFormData(request.clone(),4096)
    if(Array.from(form.keys()).sort().join(',')!=='email,password,portal'||form.get('portal')!=='administration'||
      form.get('email')!==hostedStaffFixtureEmail(env.QA_RUN,env.QA_ATTEMPT,'administration'))return deny()
    return app.fetch(request,env,ctx)
   }
   if(u.pathname==='/api/v1/session'&&request.method==='GET'){
    const result=await app.fetch(request,env,ctx)
    if(!result.ok)return result
    const row=await result.clone().json()
    return row.id===scope.userId&&row.role==='staff'&&row.owner===false?result:deny()
   }
   const actor=await sourceReadSession(request,env)
   if(!actor.ok||actor.identity.id!==scope.userId||actor.identity.role!=='staff'||actor.identity.is_owner)return deny()
   if(u.pathname==='/api/migration/view-data'&&request.method==='POST'){
    const body=await request.clone().text()
    if(body!==JSON.stringify({id:'portal-preference',args:[]}))return deny()
   }else if(u.pathname==='/api/auth/account-action'&&request.method==='POST'){
    const form=await readBoundedFormData(request.clone(),4096)
    if(Array.from(form.keys()).join(',')!=='_action'||form.get('_action')!=='signOut')return deny()
   }else{
    const lookup=async where=>{
     let q=actor.db.from('events').select('id,created_by,status,name')
     for(const [field,value]of Object.entries(where))q=q.eq(field,value)
     const {data,error}=await q.maybeSingle()
     if(error)throw Error('QA_DRAFT_FIXTURE_LOOKUP')
     return data
    }
    const lookupBooking=async where=>{
     let q=actor.db.from('admin_artist_bookings').select('id,event_id,created_by,status,artist_name')
     for(const [field,value]of Object.entries(where))q=q.eq(field,value)
     const {data,error}=await q.maybeSingle()
     if(error)throw Error('QA_BOOKING_FIXTURE_LOOKUP')
     return data
    }
    if(!await inspectQaDraftRequest(request,scope,actor.identity,lookup)&&
       !await inspectQaBookingRequest(request,scope,actor.identity,lookup,lookupBooking))return deny()
   }
   return app.fetch(request,env,ctx)
  }catch{return deny()}
 }
}
