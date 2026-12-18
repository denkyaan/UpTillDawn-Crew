import {cache} from 'react'
import {createClient} from '@/lib/supabase/crew-server'
import type {PortalAssignment} from '@/lib/portal-access'

const unavailable={data:[] as PortalAssignment[],error:true} as const
const portals=['events','promotion','administration']
const roles=['event_staff','event_responsible','promoter','administrative_staff','admin']
function validAssignment(value:unknown):value is PortalAssignment{
 const row=value as PortalAssignment|null
 return Boolean(row&&portals.includes(row.portal)&&roles.includes(row.role)&&typeof row.approved==='boolean'&&
  (row.revoked_at===null||typeof row.revoked_at==='string'))
}

/** One bounded membership read per authenticated React request. */
export const currentPortalAssignments=cache(async()=>{
 const controller=new AbortController()
 let timer:ReturnType<typeof setTimeout>|undefined
 try{
  return await Promise.race([
   new Promise<typeof unavailable>(resolve=>{
    timer=setTimeout(()=>{resolve(unavailable);controller.abort()},4000)
   }),
   (async()=>{
    const supabase=await createClient()
    if(controller.signal.aborted)return unavailable
    const {data,error}=await supabase.rpc('upt_my_portal_assignments').abortSignal(controller.signal)
    if(error||!Array.isArray(data))return unavailable
    const assignments=(data as unknown[]).filter(validAssignment)
    return data.length&&!assignments.length?unavailable:{data:assignments,error:null}
   })(),
  ])
 }catch{return unavailable}
 finally{clearTimeout(timer)}
})
