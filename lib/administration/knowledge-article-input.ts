import {z} from 'zod'
import {PlatformOperationFailure} from './platform-operation-receipts.ts'

const articleFields=z.object({
 event:z.string().uuid().nullable(),
 workplace:z.string().uuid().nullable(),
 title:z.string().trim().min(1).max(200),
 body:z.string().trim().min(1).max(20000),
})

/** Validate the form before any request checks or writes its scope. */
export function knowledgeArticleInput(form:FormData){
 const result=articleFields.safeParse({
  event:form.get('event_id')||null,workplace:form.get('workplace_id')||null,
  title:form.get('title'),body:form.get('body'),
 })
 if(!result.success)throw new PlatformOperationFailure('rejected',true)
 return {...result.data,category:String(form.get('category')||'').trim().slice(0,120)||null,
  offline_critical:form.get('offline_critical')==='on'}
}
