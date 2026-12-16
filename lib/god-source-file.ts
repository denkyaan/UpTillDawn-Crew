/** GitHub's text response is usable only when its bytes and receipt agree. */
export function readGodSourceFile(value:unknown,path:string,maxBytes:number){
 if(!value||typeof value!=='object'||Array.isArray(value))return {status:'unconfirmed'} as const
 const file=value as Record<string,unknown>
 if(typeof file.size!=='number'||!Number.isSafeInteger(file.size)||file.size<0||
    typeof file.sha!=='string'||!/^[a-f0-9]{40}$/.test(file.sha)||
    file.path!==path)return {status:'unconfirmed'} as const
 if(file.size>maxBytes||file.encoding==='none')return {status:'unsupported'} as const
 if(file.encoding!=='base64'||typeof file.content!=='string'||
    file.content.length>Math.ceil(maxBytes/3)*4+Math.ceil(maxBytes/20)+4)return {status:'unconfirmed'} as const
 const base64=file.content.replace(/[\r\n]/g,'')
 if(base64.length!==Math.ceil(file.size/3)*4)return {status:'unconfirmed'} as const
 try{
  const raw=atob(base64)
  if(raw.length!==file.size||btoa(raw)!==base64)return {status:'unconfirmed'} as const
  const text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(Uint8Array.from(raw,c=>c.charCodeAt(0)))
  if(text.includes('\u0000'))return {status:'unsupported'} as const
  return {status:'confirmed',path,sha:file.sha,content:text} as const
 }catch{return {status:'unconfirmed'} as const}
}
