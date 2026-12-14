'use client'

import { useId, useState } from 'react'
import { showSaveSuccess } from '@/lib/client-save-success'
import { humanizeAppError } from '@/lib/client-error-message'
import { guestlistFieldCopy } from '@/lib/events/guestlist-scope-copy'
import type { SupportedUiLocale } from '@/lib/locale-preferences'

export function GuestlistImportForm({eventId,locale='nl'}:{eventId:string;locale?:SupportedUiLocale}){
  const fields=guestlistFieldCopy[locale],helpId=useId()
  const [busy,setBusy]=useState(false)
  const [message,setMessage]=useState('')

  async function submit(formData:FormData){
    if(busy)return
    setBusy(true);setMessage('')
    try{
      formData.set('event_id',eventId)
      const response=await fetch('/api/guestlist/import',{method:'POST',body:formData})
      const payload=await response.json().catch(()=>null) as {inserted?:number;duplicates?:number;supplemented?:number;error?:string}|null
      if(!response.ok){
        setMessage(humanizeAppError(payload?.error||'Guestlist kon niet worden geïmporteerd.'))
        return
      }
      setMessage(`Import klaar · ${payload?.inserted||0} nieuw · ${payload?.duplicates||0} bestaand · ${payload?.supplemented||0} aangevuld`)
      showSaveSuccess()
      window.location.reload()
    }catch(error){
      setMessage(humanizeAppError(error))
    }finally{
      setBusy(false)
    }
  }

  return <form action={submit} className="grid gap-2">
    <label className="grid gap-1 text-sm font-semibold">{fields.file}
      <input
        type="file"
        aria-describedby={helpId}
        name="file"
        required
        accept=".pdf,.docx,.xlsx,.xls,.xlsm,.xlsb,.ods,.odt,.numbers,.csv,.txt,.jpg,.jpeg,.png,.webp,application/pdf,text/csv,text/plain,image/jpeg,image/png,image/webp"
        className="rounded-lg border bg-background p-3 font-normal"
      />
    </label>
    <p id={helpId} className="text-xs text-muted-foreground">{fields.fileHelp}</p>
    <button disabled={busy} className="rounded-xl border px-4 py-3 font-bold">{busy?'IMPORTEREN…':'DOCUMENT IMPORTEREN'}</button>
    {message&&<p className="rounded-lg border p-2 text-sm">{message}</p>}
  </form>
}
