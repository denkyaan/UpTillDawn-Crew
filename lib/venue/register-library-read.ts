export type RegisterLayoutSummary={id:string;name:string;revision:number;isDefault:boolean}

export function readRegisterLayoutSummary(input:unknown):RegisterLayoutSummary|null{
 if(!input||typeof input!=='object'||Array.isArray(input))return null
 const {id,name,revision,isDefault}=input as Record<string,unknown>
 if(typeof id!=='string'||!id||id.length>100||id.trim()!==id||
    typeof name!=='string'||!name.trim()||name.trim()!==name||name.length>80||
    typeof revision!=='number'||!Number.isSafeInteger(revision)||revision<1||typeof isDefault!=='boolean')return null
 return {id,name,revision,isDefault}
}

/** An inconsistent library must not become an editable, apparently empty one. */
export function readRegisterLayoutLibrary(input:unknown):RegisterLayoutSummary[]|null{
 if(!Array.isArray(input))return null
 const summaries:RegisterLayoutSummary[]=[]
 const ids=new Set<string>()
 let defaultSeen=false
 for(const value of input){
  const summary=readRegisterLayoutSummary(value)
  if(!summary||ids.has(summary.id)||summary.isDefault&&defaultSeen)return null
  ids.add(summary.id)
  if(summary.isDefault)defaultSeen=true
  summaries.push(summary)
 }
 return summaries
}
