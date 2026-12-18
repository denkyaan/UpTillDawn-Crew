import {useEffect,useState,type ReactNode} from 'react'
import {Navigate} from 'react-router-dom'
import {createClient} from '../compat/crew-client'
import {shouldRedirectIncident} from './incident-access-decision'

// The original incidents source page redirects a non-admin to /events when
// there is no active event, or when neither an active shift nor current work
// context authorizes access. Keep exactly the same predicates at the router
// boundary: asynchronous source-page redirects may never commit while its
// parent AppLayout is suspended. No role comes from browser storage/claims.
export function IncidentAccessRedirect({userId,isAdmin,children,loading}:{
 userId:string;isAdmin:boolean;children:ReactNode;loading:ReactNode
}){
 const [redirect,setRedirect]=useState<boolean|null>(isAdmin?false:null)
 useEffect(()=>{
  if(isAdmin){setRedirect(false);return}
  const controller=new AbortController()
  setRedirect(null)
  const now=new Date().toISOString(),db=createClient()
  // Identical authenticated Supabase queries and filters to the original
  // app/(app)/incidents/page.tsx. The database enforces RLS on all three.
  const {signal}=controller
  const timer=setTimeout(()=>{controller.abort();setRedirect(false)},4200)
  void Promise.all([
   db.from('events').select('id').lte('start_at',now).gte('end_at',now).neq('status','archived').abortSignal(signal),
   db.from('shifts').select('event_id').eq('user_id',userId)
    .neq('status','cancelled').neq('response_status','declined')
    .lte('scheduled_start',now).gte('scheduled_end',now).abortSignal(signal),
   db.rpc('upt_current_work_context').abortSignal(signal),
  ]).then(reads=>{
   if(!signal.aborted)setRedirect(shouldRedirectIncident(...reads))
  },()=>{
   if(!signal.aborted)setRedirect(false)
  }).finally(()=>clearTimeout(timer))
  return ()=>{clearTimeout(timer);controller.abort()}
 },[userId,isAdmin])
 if(redirect)return <Navigate to="/events" replace/>
 if(redirect===null)return <>{loading}</>
 return <>{children}</>
}
