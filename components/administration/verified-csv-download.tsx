'use client'

import {useEffect,useRef,useState,type MouseEvent,type ReactNode} from 'react'

type Copy={unavailable:string;loading:string;empty?:string;tooLarge?:string}

export function VerifiedCsvDownload({href,filename,emptyError,timeoutMs,className,copy,children}:{
 href:string;filename:string;emptyError?:string;timeoutMs:number;className:string;copy:Copy;children:ReactNode
}){
 const current=useRef<AbortController|null>(null)
 const [state,setState]=useState<'idle'|'loading'|'unavailable'|'empty'|'tooLarge'>('idle')
 useEffect(()=>()=>{current.current?.abort();current.current=null},[])

 async function download(click:MouseEvent<HTMLAnchorElement>){
  click.preventDefault()
  if(current.current)return
  const controller=new AbortController()
  current.current=controller
  const timer=window.setTimeout(()=>controller.abort(),timeoutMs)
  setState('loading')
  let result:'idle'|'unavailable'|'empty'|'tooLarge'='unavailable'
  try{
   const response=await fetch(href,{cache:'no-store',redirect:'error',signal:controller.signal})
   if(response.status===413&&copy.tooLarge){
    result='tooLarge'
   }else if(response.status===422&&copy.empty&&emptyError){
    if((await response.json())?.error===emptyError)result='empty'
   }else if(response.ok&&response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()==='text/csv'&&
    response.headers.get('content-disposition')==='attachment; filename="'+filename+'"'){
    const file=await response.blob()
    if(current.current===controller&&!controller.signal.aborted&&file.size>0){
     const url=URL.createObjectURL(file)
     const link=document.createElement('a')
     link.href=url
     link.download=filename
     document.body.append(link)
     try{link.click()}finally{link.remove();window.setTimeout(()=>URL.revokeObjectURL(url),1000)}
     result='idle'
    }
   }
  }catch{/* No JSON or transport diagnostics belong in the downloaded document. */}
  finally{
   window.clearTimeout(timer)
   if(current.current===controller){current.current=null;setState(result)}
  }
 }
 return <div className="space-y-1">
  <a href={href} className={className+" inline-block"} onClick={download} aria-busy={state==='loading'}>{children}</a>
  {state!=='idle'&&<p data-no-translate className="text-sm text-muted-foreground" role={state==='loading'?'status':'alert'}>{copy[state]}</p>}
 </div>
}
