// An opaque cookie reference is resolved only by the fixed, owner-checked
// server RPC bridge. The HttpOnly God credential never enters browser code.
import {invokeOriginalRead} from '../original/transport'
export async function cookies(includePortal=false,snapshot?:string){
 const values=(snapshot??document.cookie).split(';').flatMap(part=>{
  const i=part.indexOf('='),name=part.slice(0,i).trim()
  return i>0&&name&&(!includePortal||name!=='uptilldawn-last-portal')?[{name,value:part.slice(i+1)}]:[]
 })
 if(includePortal){
  // A last-used badge is only decoration. A failed preference must not
  // block the already authorized choices or substitute a browser value.
  const preference=await invokeOriginalRead('portal-preference',[]).catch(()=>null)
  const last=preference&&typeof preference==='object'&&'lastPortal' in preference?preference.lastPortal:null
  if(last==='events'||last==='promotion'||last==='administration')values.push({name:'uptilldawn-last-portal',value:last})
 }
 return {get:(name:string)=>name==='uptilldawn-god-session'?{name,value:'server-managed-god-session'}:values.find(c=>c.name===name),getAll:()=>values,set:()=>{throw Error('Server cookies require the original server action')}}
}
