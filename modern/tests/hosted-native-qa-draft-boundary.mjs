// Defense-in-depth gate for a future unrouted fixture Worker, not a feature
// flag, a production route, or a replacement for the application's own RLS.
import {readBoundedFormData} from '../../lib/bounded-form-data.ts'
import {encode,decode} from '../../lib/migration/wire.ts'
import {MAIN_ORIGIN} from '../src/api/runtime-scope.ts'
export const qaDraftAction='app/(app)/portals/administration/modules/[slug]/page.tsx#saveAdministrationEventDraft'
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const venue='Isolated QA draft only'
export function qaDraftScope({run,attempt,userId,start}){
 if(!/^\d{1,15}$/.test(run)||!/^\d{1,4}$/.test(attempt)||!uuid.test(userId)||typeof start!=='string')throw Error('QA_DRAFT_FIXTURE_SCOPE')
 const when=new Date(start)
 if(!Number.isFinite(when.getTime())||when.toISOString()!==start)throw Error('QA_DRAFT_FIXTURE_TIME')
 const name='UPT-QA-PRIVATE-'+run+'-'+attempt+' Draft'
 return {userId,name,edited:name+' Edited',venue,start,end:new Date(when.getTime()+3600000).toISOString()}
}
export function qaDraftBody(scope,eventId){
 const inner=new FormData()
 for(const [k,v]of Object.entries({name:eventId?scope.edited:scope.name,venue:scope.venue,start_at:scope.start,end_at:scope.end}))inner.set(k,v)
 if(eventId)inner.set('event_id',eventId)
 const form=new FormData()
 form.set('_id',qaDraftAction);form.set('_args',JSON.stringify(encode([inner],form)))
 return form
}
export async function inspectQaDraftRequest(request,scope,verifiedActor,lookupOwnedDraft){
 const url=new URL(request.url)
 if(url.origin!==MAIN_ORIGIN||url.pathname!=='/api/migration/actions'||url.search||
  request.method!=='POST'||request.headers.get('origin')!==MAIN_ORIGIN||
  request.headers.get('x-uptilldawn-action-hint')!==qaDraftAction||
  verifiedActor?.id!==scope.userId||verifiedActor.role!=='staff'||verifiedActor.is_owner!==false)return false
 let draft
 try{
  const form=await readBoundedFormData(request.clone(),4096)
  if(Array.from(form.keys()).sort().join(',')!=='_args,_id'||form.get('_id')!==qaDraftAction)return false
  const args=decode(JSON.parse(String(form.get('_args'))),form)
  if(!Array.isArray(args)||args.length!==1||!(args[0]instanceof FormData))return false
  draft=args[0]
 }catch{return false}
 const eventId=draft.get('event_id')
 if(Array.from(draft.keys()).sort().join(',')!==(eventId===null?'end_at,name,start_at,venue':'end_at,event_id,name,start_at,venue')||
  draft.get('venue')!==scope.venue||draft.get('start_at')!==scope.start||draft.get('end_at')!==scope.end)return false
 if(eventId===null){
  if(draft.get('name')!==scope.name)return false
  return await lookupOwnedDraft({name:scope.name,created_by:scope.userId})===null
 }
 if(typeof eventId!=='string'||!uuid.test(eventId)||draft.get('name')!==scope.edited)return false
 const row=await lookupOwnedDraft({id:eventId,created_by:scope.userId})
 return row?.id===eventId&&row.created_by===scope.userId&&row.status==='draft'&&row.name===scope.name
}
