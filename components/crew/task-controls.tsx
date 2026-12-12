'use client'

import { useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { enqueue } from '@/lib/crew-queue'
import { createClient } from '@/lib/supabase/crew-client'

import type { SupportedUiLocale } from '@/lib/locale-preferences'
import { statuses, taskCopy } from '@/lib/crew-task-copy'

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
  const router = useRouter()
  const s = useMemo(() => createClient(), [])
  const copy = taskCopy[locale]

  async function run(status?: typeof statuses[number]) {
    if (request.current) return
    request.current = true
    setBusy(true)
    setError(null)
    try {
      if (!status) {
        const { error } = await s.rpc('upt_confirm_task_assignment', { p_assignment: id })
        if (error) throw error
      } else if (navigator.onLine) {
        const { error } = await s.rpc('upt_update_task_status', { p_assignment: id, p_status: status })
        if (error) throw error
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

  if (!confirmed) {
    return <div data-no-translate className="mt-3 space-y-2">
      <p className="rounded-lg border border-amber-500/50 bg-amber-500/10 p-3 text-sm font-semibold">
        {copy.waiting}
      </p>
      <button
        data-action="task-confirm"
        disabled={busy}
        className="rounded-lg bg-violet-600 p-3 font-bold text-white disabled:opacity-50"
        onClick={() => void run()}
      >
        {copy.confirm}
      </button>
      {error && <p role="alert" className="text-sm text-red-400">{copy[error]}</p>}
    </div>
  }

  return <div data-no-translate className="mt-3 flex flex-wrap gap-2">
    {statuses.map((status, index) => <button
      key={status}
      data-action={`task-status-${status.toLowerCase().replaceAll(' ','-')}`}
      disabled={busy}
      className="rounded-lg border p-3"
      onClick={() => void run(status)}
    >
      {copy.names[index]}
    </button>)}
    {error && <p role="alert" className="w-full text-sm text-red-400">{copy[error]}</p>}
  </div>
}
