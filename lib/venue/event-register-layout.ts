export type SavedLayout={id:string;name:string;isDefault:boolean}
export type EventLayoutStatus={id:string;generation?:string;name:string;state:'pending'|'copied'|'conflict';pending:{name:string;stockName:string|null;state:'pending'|'ambiguous'}[]}
const layoutGeneration=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i
export const layoutRecord=(value:unknown):value is Record<string,unknown>=>typeof value==='object'&&value!==null&&!Array.isArray(value)
export function readLayoutOptions(value:unknown):SavedLayout[]{
 if(!Array.isArray(value)||!value.every(row=>layoutRecord(row)&&typeof row.id==='string'&&row.id.trim()===row.id&&
   row.id.length>0&&typeof row.name==='string'&&row.name.trim()&&typeof row.isDefault==='boolean')||
  new Set(value.map(row=>row.id)).size!==value.length||value.filter(row=>row.isDefault).length>1)
  throw Error('invalid layout options')
 return value as SavedLayout[]
}

export function readLayoutStatus(value:unknown):EventLayoutStatus|null{
 // Only an explicit SQL null confirms there is no selection. A truncated
 // success response cannot make a pending selection replaceable.
 if(value===null)return null
 if(!layoutRecord(value)||typeof value.id!=='string'||!value.id||typeof value.name!=='string'||
  (value.generation!==undefined&&(typeof value.generation!=='string'||!layoutGeneration.test(value.generation)))||
  (value.state!=='pending'&&value.state!=='copied'&&value.state!=='conflict')||
  !Array.isArray(value.pending)||!value.pending.every(item=>layoutRecord(item)&&typeof item.name==='string'&&
   (item.stockName===null||typeof item.stockName==='string')&&(item.state==='pending'||item.state==='ambiguous'))||
  (value.state!=='pending'&&value.pending.length!==0))throw Error('invalid layout status')
 return value as EventLayoutStatus
}
