import {MAIN_ORIGIN} from '../src/api/runtime-scope.ts'
import {qaDraftAction,qaDraftBody} from './hosted-native-qa-draft-boundary.mjs'
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const check=(condition,tag)=>{if(!condition)throw Error('HOSTED_NATIVE_DRAFT_'+tag)}
export async function inspectHostedQaDraft({binding,scope,cookie,lookupOwnedDraft}){
 async function apply(eventId){
  const res=await binding.fetch(new Request(MAIN_ORIGIN+'/api/migration/actions',{
   method:'POST',redirect:'manual',headers:{Origin:MAIN_ORIGIN,'Sec-Fetch-Site':'same-origin',
    Cookie:cookie,'X-UpTillDawn-Action-Hint':qaDraftAction},body:qaDraftBody(scope,eventId)
  }))
  check(res.status===200,'ACTION_HTTP')
  const result=await res.json()
  check(result?.redirect==='/portals/administration/modules/events'||result?.refresh===true,'ACTION_RESULT')
 }
 check(await lookupOwnedDraft({name:scope.name,created_by:scope.userId})===null,'ALREADY_EXISTS')
 await apply()
 const initial=await lookupOwnedDraft({name:scope.name,created_by:scope.userId})
 check(uuid.test(initial?.id??'')&&initial.created_by===scope.userId&&initial.status==='draft'&&initial.name===scope.name,'CREATE_NOT_PERSISTED')
 await apply(initial.id)
 const edited=await lookupOwnedDraft({id:initial.id,created_by:scope.userId})
 check(edited?.id===initial.id&&edited.created_by===scope.userId&&edited.status==='draft'&&edited.name===scope.edited,'UPDATE_NOT_PERSISTED')
 return {nativeDraftCreated:true,nativeDraftEdited:true,remainingUnpublished:true}
}

// CI control-plane cleanup, never executed from either hosted Worker. Scope
// and predicates require this exact owner, unpublished draft and fixture name.
export async function cleanHostedQaDraft(service,scope){
 const names=[scope.name,scope.edited]
 const find=()=>service.from('events').select('id,created_by,status,name').in('name',names).eq('created_by',scope.userId)
 const before=await find()
 check(!before.error&&Array.isArray(before.data)&&before.data.length<=1,'CLEANUP_SCOPE')
 for(const row of before.data){
  check(uuid.test(row.id)&&row.created_by===scope.userId&&row.status==='draft'&&names.includes(row.name),'CLEANUP_SCOPE')
  const gone=await service.from('events').delete().eq('id',row.id).eq('name',row.name)
   .eq('status','draft').eq('created_by',scope.userId).select('id')
  check(!gone.error&&gone.data?.length===1&&gone.data[0].id===row.id,'CLEANUP_FAILED')
 }
 const residual=await find()
 check(!residual.error&&residual.data?.length===0,'CLEANUP_RESIDUAL')
 return true
}
