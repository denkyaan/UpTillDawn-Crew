"use client"

import {useEffect,useRef,useState,type MouseEvent,type ReactNode} from 'react'

const messages={
 nl:{unavailable:'Loonexport tijdelijk niet beschikbaar.',empty:'Dit evenement heeft geen goedgekeurde uren om te exporteren.',loading:'Loonexport voorbereiden…'},
 fr:{unavailable:'Export de paie temporairement indisponible.',empty:'Aucune heure approuvée à exporter pour cet événement.',loading:'Préparation de l’export de paie…'},
 en:{unavailable:'Payroll export temporarily unavailable.',empty:'This event has no approved hours to export.',loading:'Preparing payroll export…'},
 de:{unavailable:'Lohnexport vorübergehend nicht verfügbar.',empty:'Für diese Veranstaltung gibt es keine genehmigten Stunden zum Exportieren.',loading:'Lohnexport wird vorbereitet…'},
} as const

export function PayrollDownload({event,locale,className,children}:{event:string;locale:keyof typeof messages;className:string;children:ReactNode}){
 const href='/api/administration/payroll/export?event='+encodeURIComponent(event)
 const filename='approved-payroll-'+event+'.csv'
 const current=useRef<AbortController|null>(null)
 const [state,setState]=useState<'idle'|'loading'|'unavailable'|'empty'>('idle')
 useEffect(()=>()=>{current.current?.abort();current.current=null},[])

 async function download(click:MouseEvent<HTMLAnchorElement>){
  click.preventDefault()
  if(current.current)return
  const controller=new AbortController()
  current.current=controller
  const timer=window.setTimeout(()=>controller.abort(),8000)
  setState('loading')
  let result:'idle'|'unavailable'|'empty'='unavailable'
  try{
   const response=await fetch(href,{cache:'no-store',redirect:'error',signal:controller.signal})
   if(response.status===422){
    if((await response.json())?.error==='no_approved_timesheets')result='empty'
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
  }catch{/* No JSON or transport diagnostics belong in the staff interface. */}
  finally{
   window.clearTimeout(timer)
   if(current.current===controller){current.current=null;setState(result)}
  }
 }
 const copy=messages[locale]
 return <div className="space-y-1">
  <a href={href} className={className+" inline-block"} onClick={download} aria-busy={state==='loading'}>{children}</a>
  {state!=='idle'&&<p data-no-translate className="text-sm text-muted-foreground" role={state==='loading'?'status':'alert'}>{copy[state]}</p>}
 </div>
}
