'use client'

import {useRef,useState,type FormEvent,type ReactNode} from 'react'
import {useRouter} from 'next/navigation'
import {withRequestDeadline} from '@/lib/request-deadline'
import {financeDraftAttemptField,type FinanceDraftAttemptResult} from '@/lib/administration/finance-draft-attempt'
import type {SupportedUiLocale} from '@/lib/locale-preferences'

const copy={
 nl:['Opslaan is niet bevestigd. Je invoer blijft staan. Je kunt hetzelfde concept opnieuw bevestigen zonder een dubbel concept te maken.','Hetzelfde concept opnieuw bevestigen','Concept opgeslagen.'],
 fr:['L’enregistrement n’est pas confirmé. Votre saisie est conservée. Vous pouvez reconfirmer le même brouillon sans créer de doublon.','Reconfirmer le même brouillon','Brouillon enregistré.'],
 en:['Saving was not confirmed. Your entries are kept. You can reconfirm the same draft without creating a duplicate.','Reconfirm the same draft','Draft saved.'],
 de:['Das Speichern wurde nicht bestätigt. Deine Eingaben bleiben erhalten. Du kannst denselben Entwurf ohne Duplikat erneut bestätigen.','Denselben Entwurf erneut bestätigen','Entwurf gespeichert.'],
} as const

export function FinanceDraftCreateForm({createAction,locale,children,canSave,saveLabel,errorLabel}:{
 createAction:(input:FormData)=>Promise<FinanceDraftAttemptResult|void>;locale:SupportedUiLocale;children:ReactNode;canSave:boolean;saveLabel:string;errorLabel:string
}){
 const router=useRouter()
 const running=useRef(false),attempt=useRef<FormData|null>(null)
 const [state,setState]=useState<'ready'|'busy'|FinanceDraftAttemptResult>('ready')
 const [warning,retry,saved]=copy[locale]

 async function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault()
  if(running.current||(!canSave&&!attempt.current))return
  const form=event.currentTarget,previous=attempt.current
  const data=previous??new FormData(form)
  if(!previous)data.set(financeDraftAttemptField,crypto.randomUUID())
  attempt.current=data
  running.current=true
  setState('busy')
  try{
   const result=await withRequestDeadline(13_000,()=>createAction(data))
   if(result==='saved'){
    form.reset()
    attempt.current=null
    setState('saved')
    router.refresh()
   }else if(result==='rejected'&&!previous){
    attempt.current=null
    setState('rejected')
   }else setState('unconfirmed')
  }catch{setState('unconfirmed')}
  finally{running.current=false}
 }
 return <form action={createAction as (input:FormData)=>Promise<void>} onSubmit={submit} className="grid gap-3 sm:grid-cols-2" data-finance-draft-create>
  <fieldset className="contents" disabled={state==='busy'||state==='unconfirmed'}>{children}</fieldset>
  <button type="submit" disabled={state==='busy'||(!canSave&&state!=='unconfirmed')} className="rounded-lg bg-violet-600 px-4 py-3 font-semibold text-white disabled:opacity-50">
   {state==='unconfirmed'?retry:saveLabel}
  </button>
  {state==='unconfirmed'&&<p role="alert" className="text-sm text-amber-500 sm:col-span-2">{warning}</p>}
  {state==='rejected'&&<p role="alert" className="text-sm text-red-400 sm:col-span-2">{errorLabel}</p>}
  {state==='saved'&&<p role="status" className="text-sm sm:col-span-2">{saved}</p>}
 </form>
}
