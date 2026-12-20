import {PlatformOperationFailure} from './platform-operation-receipts.ts'

const articleId=/^(?:[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$/i
function optionalId(value:FormDataEntryValue|null){
 if(value===null||value==='')return null
 if(typeof value==='string'&&articleId.test(value))return value
 throw new PlatformOperationFailure('rejected',true)
}

function requiredText(value:FormDataEntryValue|null,max:number){
 const text=typeof value==='string'?value.trim():''
 if(!text||text.length>max)throw new PlatformOperationFailure('rejected',true)
 return text
}

/** Validate the form before any request checks or writes its scope. The
 * shared parser also runs in builds that install only Worker dependencies. */
export function knowledgeArticleInput(form:FormData){
 return {
  event:optionalId(form.get('event_id')),workplace:optionalId(form.get('workplace_id')),
  title:requiredText(form.get('title'),200),body:requiredText(form.get('body'),20000),
  category:String(form.get('category')||'').trim().slice(0,120)||null,
  offline_critical:form.get('offline_critical')==='on',
 }
}
