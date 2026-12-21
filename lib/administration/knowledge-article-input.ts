import {checklistFormCheckbox,checklistFormText} from '../crew/checklist-form-fields.ts'
import {PlatformOperationFailure} from './platform-operation-receipts.ts'

const articleId=/^(?:[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$/i
function optionalId(value:string|null){
 if(value===null||value==='')return null
 if(articleId.test(value))return value
 throw new Error('Invalid article selection')
}

function requiredText(value:string|null,max:number){
 const text=value?.trim()??''
 if(!text||text.length>max)throw new Error('Invalid article text')
 return text
}

/** Validate the form before any request checks or writes its scope. The
 * shared parser also runs in builds that install only Worker dependencies. */
export function knowledgeArticleInput(form:FormData){
 try{
  const category=checklistFormText(form,'category')?.trim()||null
  if(category!==null&&category.length>120)throw new Error('Invalid article category')
  return {
   event:optionalId(checklistFormText(form,'event_id')),
   workplace:optionalId(checklistFormText(form,'workplace_id')),
   title:requiredText(checklistFormText(form,'title'),200),
   body:requiredText(checklistFormText(form,'body'),20000),
   category,
   offline_critical:checklistFormCheckbox(form,'offline_critical'),
  }
 }catch{throw new PlatformOperationFailure('rejected',true)}
}
