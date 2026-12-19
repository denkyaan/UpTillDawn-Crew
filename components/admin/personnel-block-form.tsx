'use client'

import {useRef,useState} from 'react'
import {PendingSubmitButton} from '@/components/ui/pending-submit-button'
import {crewConfirmationCopy} from '@/lib/crew/crew-confirmation-copy'
import type {SupportedUiLocale} from '@/lib/locale-preferences'

const labels={
 nl:{block:'Blokkeren',unblock:'Deblokkeren',check:'Status controleren',saving:'Bezig…'},
 fr:{block:'Bloquer',unblock:'Débloquer',check:'Vérifier le statut',saving:'En cours…'},
 en:{block:'Block',unblock:'Unblock',check:'Check status',saving:'Working…'},
 de:{block:'Sperren',unblock:'Entsperren',check:'Status prüfen',saving:'Wird verarbeitet…'},
} as const

export function PersonnelBlockForm({userId,blocked,reasonLabel,reasonHelp,locale,save}:{
 userId:string;blocked:boolean;reasonLabel:string;reasonHelp:string;locale:SupportedUiLocale;save:(form:FormData)=>Promise<void>
}){
 const [reason,setReason]=useState('')
 const [unknown,setUnknown]=useState(false)
 const receipt=useRef<'ready'|'pending'|'unknown'>('ready')
 const t=labels[locale]
 const reasonId='crew-block-reason-'+userId
 return <form data-no-translate className={blocked?'':'grid gap-2'} action={async form=>{
  if(receipt.current!=='ready')return
  receipt.current='pending'
  try{await save(form);setReason('');receipt.current='ready'}
  catch{receipt.current='unknown';setUnknown(true)}
 }}>
  <input type="hidden" name="user_id" value={userId}/>
  <input type="hidden" name="blocked" value={blocked?'false':'true'}/>
  {!blocked&&<div className="grid gap-1 text-sm">
   <label htmlFor={reasonId}>{reasonLabel}</label>
   <input id={reasonId} name="reason" maxLength={1000} value={reason} onChange={event=>setReason(event.target.value)} aria-describedby={reasonId+'-help'} className="rounded-lg border bg-background p-2"/>
   <p id={reasonId+'-help'} className="text-xs text-muted-foreground">{reasonHelp}</p>
  </div>}
  <PendingSubmitButton disabled={unknown} pendingLabel={t.saving} className={blocked?'rounded-lg border border-emerald-500/50 px-4 py-2 font-semibold text-emerald-600':'rounded-lg border border-amber-500/60 px-4 py-2 font-semibold text-amber-600'}>{blocked?t.unblock:t.block}</PendingSubmitButton>
  {unknown&&<div className="space-y-1 text-sm"><p role="alert">{crewConfirmationCopy[locale]}</p><a href="" className="underline">{t.check}</a></div>}
 </form>
}
