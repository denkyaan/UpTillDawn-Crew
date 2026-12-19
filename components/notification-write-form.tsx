"use client"

import {useEffect,useRef,useState,type ReactNode} from "react"
import {useFormStatus} from "react-dom"
import {crewConfirmationCopy} from "@/lib/crew/crew-confirmation-copy"

const retry={nl:"Opnieuw proberen",fr:"Réessayer",en:"Try again",de:"Erneut versuchen"} as const

function WriteFields({children,unconfirmed}:{children:ReactNode;unconfirmed:boolean}){
 const {pending}=useFormStatus()
 return <fieldset disabled={pending||unconfirmed} aria-busy={pending} className="contents">{children}</fieldset>
}

export function NotificationWriteForm({action,locale,children,className,label}:{
 action:(data:FormData)=>void|Promise<void>
 locale:keyof typeof retry
 children:ReactNode
 className?:string
 label?:string
}){
 const [unconfirmed,setUnconfirmed]=useState(false)
 const submission=useRef<'ready'|'pending'|'unconfirmed'>('ready')
 const retryLink=useRef<HTMLAnchorElement>(null)
 useEffect(()=>{if(unconfirmed)retryLink.current?.focus()},[unconfirmed])
 async function apply(data:FormData){
  // React's pending fieldset is visual feedback, not a synchronous submit guard.
  if(submission.current!=='ready')return
  submission.current='pending'
  try{
   await action(data)
   submission.current='ready'
  }catch{
   submission.current='unconfirmed'
   setUnconfirmed(true)
  }
 }

 return <form action={apply} className={className} aria-label={label}>
  <WriteFields unconfirmed={unconfirmed}>{children}</WriteFields>
  {unconfirmed&&<div className="basis-full space-y-2" data-no-translate>
   <p role="alert" className="text-sm text-amber-600 dark:text-amber-400">{crewConfirmationCopy[locale]}</p>
   <a ref={retryLink} href="" className="inline-flex rounded-lg border px-3 py-2 text-sm font-semibold">{retry[locale]}</a>
  </div>}
 </form>
}
