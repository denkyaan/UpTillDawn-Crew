import {z} from 'zod'
import {workplaceCapacityIsValid} from '../../../lib/workplace-capacity.ts'

const instant=z.string().datetime({offset:true})
const count=z.coerce.number().int().min(0).max(10000)
const optionalText=(form:FormData,key:string)=>String(form.get(key)??'').trim()

function parseWorkplaceForm(form:FormData,creating:boolean){
 const input=z.object({
  id:z.string().uuid(),name:z.string().trim().min(1).max(200),
  start:instant,end:instant,order:count.nullable(),min:count,target:count,max:count.nullable(),
 }).safeParse({
  id:form.get(creating?'event_id':'workplace_id'),name:form.get('name'),
  start:form.get('default_shift_start'),end:form.get('default_shift_end'),
  order:optionalText(form,'sort_order')||(creating?null:0),min:optionalText(form,'minimum_staff')||0,
  target:optionalText(form,'target_staff')||0,max:optionalText(form,'maximum_staff')||null,
 })
 if(!input.success)return {code:'workplace_edit_invalid'} as const
 const v=input.data
 if(Date.parse(v.end)<=Date.parse(v.start))return {code:'workplace_edit_dates'} as const
 if(!workplaceCapacityIsValid({workplaceId:v.id,minimumStaff:v.min,targetStaff:v.target,maximumStaff:v.max}))
  return {code:'workplace_edit_capacity'} as const
 return {id:v.id.toLowerCase(),values:{
  name:v.name,description:optionalText(form,'description').slice(0,1000)||null,
  sort_order:v.order,default_shift_start:v.start,default_shift_end:v.end,
  minimum_staff:v.min,target_staff:v.target,maximum_staff:v.max,is_active:form.get('is_active')==='on',
 }}
}

export function parseWorkplaceUpdate(form:FormData){
 const input=parseWorkplaceForm(form,false)
 return !input.values?{code:input.code}:{id:input.id,values:{...input.values,sort_order:input.values.sort_order??0}}
}

export function parseWorkplaceCreation(form:FormData){
 const input=parseWorkplaceForm(form,true)
 return !input.values?{code:input.code}:{event:input.id,values:{...input.values,is_active:true}}
}
