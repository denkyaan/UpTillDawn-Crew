'use client'

import { useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { operationalWriteOutcome } from '@/lib/crew-operational-write-receipt'
import { withRequestDeadline } from '@/lib/request-deadline'
import { enqueue } from '@/lib/crew-queue'
import { createClient } from '@/lib/supabase/crew-client'

import type { SupportedUiLocale } from '@/lib/locale-preferences'
import { statuses, taskCopy } from '@/lib/crew-task-copy'

const recheckCopy={
 nl:['Taakwijziging niet bevestigd. Controleer eerst de status.','Status controleren'],
 en:['Task change unconfirmed. Check its status first.','Check status'],
 fr:['Modification de la tâche non confirmée. Vérifiez d’abord son statut.','Vérifier le statut'],
 de:['Aufgabenänderung nicht bestätigt. Prüfe zuerst den Status.','Status prüfen'],
} as const
const taskOutcome = { confirm: 'confirmError', status: 'statusError' } as const

export function TaskControls({
  id,
  userId,
  confirmed,
  locale,
  onSaved,
}: {
  id: string
  userId: string
  confirmed: boolean
  locale: SupportedUiLocale
  onSaved?: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<'confirmError' | 'statusError' | null>(null)
  const request = useRef(false)
  const review = useRef(false)
  const [unconfirmed,setUnconfirmed]=useState(false)
  const router = useRouter()
  const s = useMemo(() => createClient(), [])
  const copy = taskCopy[locale]

  async function run(status?: typeof statuses[number]) {
    if (request.current||review.current) return
    request.current = true
    setBusy(true)
    setError(null)
    try {
      if (!status||navigator.onLine) {
        const response=await withRequestDeadline(10_000,signal=>(status
          ?s.rpc('upt_update_task_status',{p_assignment:id,p_status:status})
          :s.rpc('upt_confirm_task_assignment',{p_assignment:id})).retry(false).abortSignal(signal)).catch(()=>null)
        const outcome=operationalWriteOutcome(response,id)
        if(outcome==='unconfirmed'){
          review.current=true;setUnconfirmed(true);return
        }
        if(outcome==='rejected'){setError(status?taskOutcome.status:taskOutcome.confirm);return}
      } else {
        await enqueue(userId, 'task', { assignment_id: id, status })
      }
      onSaved?.()
      router.refresh()
    } catch {
      setError(status ? taskOutcome.status : taskOutcome.confirm)
    } finally {
      request.current = false
      setBusy(false)
    }
  }

  const notice=unconfirmed?<div className="w-full space-y-2 text-sm">
    <p role="alert">{recheckCopy[locale][0]}</p><a href="" className="inline-flex rounded-lg border px-3 py-2">{recheckCopy[locale][1]}</a>
  </div>:error?<p role="alert" className="w-full text-sm text-red-400">{copy[error]}</p>:null

  if (!confirmed) {
    return <div data-no-translate className="mt-3 space-y-2">
      <p className="rounded-lg border border-amber-500/50 bg-amber-500/10 p-3 text-sm font-semibold">
        {copy.waiting}
      </p>
      <button
        data-action="task-confirm"
        disabled={busy||unconfirmed}
        className="rounded-lg bg-violet-600 p-3 font-bold text-white disabled:opacity-50"
        onClick={() => void run()}
      >
        {copy.confirm}
      </button>
      {notice}
    </div>
  }

  return <div data-no-translate className="mt-3 flex flex-wrap gap-2">
    {statuses.map((status, index) => <button
      key={status}
      data-action={`task-status-${status.toLowerCase().replaceAll(' ','-')}`}
      disabled={busy||unconfirmed}
      className="rounded-lg border p-3"
      onClick={() => void run(status)}
    >
      {copy.names[index]}
    </button>)}
    {notice}
  </div>
}
