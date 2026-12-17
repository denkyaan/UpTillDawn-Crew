import type {ChecklistKind} from '../checklists.ts'

type Row=Record<string,unknown>
const object=(value:unknown):value is Row=>typeof value==="object"&&value!==null&&!Array.isArray(value)
const text=(value:unknown):value is string=>typeof value==="string"&&value.trim().length>0
const kind=(value:unknown):value is ChecklistKind=>value==="opening"||value==="closing"||value==="safety"||value==="custom"
const nullableText=(value:unknown)=>value===null||typeof value==="string"
const validIdRows=(input:unknown,rowOk:(row:Row)=>boolean)=>{
 if(!Array.isArray(input))return false
 const ids=new Set<string>()
 return input.every(row=>{
  if(!object(row)||!text(row.id)||ids.has(row.id)||!rowOk(row))return false
  ids.add(row.id)
  return true
 })
}

export function validOperationalChecklists(input:unknown):boolean{
 return validIdRows(input,row=>text(row.event_id)&&text(row.workplace_id)&&kind(row.kind)&&text(row.title)&&
  (row.status==="open"||row.status==="completed")&&(row.description===undefined||nullableText(row.description)))
}

export function validOperationalChecklistTemplates(input:unknown):boolean{
 return validIdRows(input,row=>(row.catalog_workplace_id===null||text(row.catalog_workplace_id))&&kind(row.kind)&&text(row.title))
}

export function validOperationalChecklistItems(input:unknown):boolean{
 return validIdRows(input,row=>text(row.label)&&typeof row.required==="boolean"&&typeof row.requires_photo==="boolean"&&
  (row.completed_at===null||(text(row.completed_at)&&Number.isFinite(Date.parse(row.completed_at))))&&
  (row.completed_by===null||text(row.completed_by))&&(row.photo_path===null||text(row.photo_path)))
}
