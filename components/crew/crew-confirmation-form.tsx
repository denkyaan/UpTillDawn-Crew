"use client"

import {useState,type ReactNode} from "react"
import {useFormStatus} from "react-dom"
import {crewConfirmationCopy} from "@/lib/crew/crew-confirmation-copy"

function ConfirmationFields({children}:{children:ReactNode}){
 const {pending}=useFormStatus()
 return <fieldset disabled={pending} aria-busy={pending} className="contents">{children}</fieldset>
}

export function CrewConfirmationForm({action,locale,children,className}:{
 action:(data:FormData)=>Promise<unknown>|void;locale:keyof typeof crewConfirmationCopy;children:ReactNode;className?:string
}){
 const [unconfirmed,setUnconfirmed]=useState(false)
 async function save(data:FormData){
  setUnconfirmed(false)
  try{await action(data)}catch{setUnconfirmed(true)}
 }
 return <form action={save} className={className}>
  <ConfirmationFields>{children}</ConfirmationFields>
  {unconfirmed&&<p role="alert" className="mt-2 text-sm text-amber-600 dark:text-amber-400">{crewConfirmationCopy[locale]}</p>}
 </form>
}
