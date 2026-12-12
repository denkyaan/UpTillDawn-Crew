'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/crew-client'

import type { SupportedUiLocale } from '@/lib/locale-preferences'

const incidentCopy = {
  nl: { acknowledge: 'ERKENNEN', resolve: 'OPGELOST', done: 'Opgelost', acknowledged: 'Incident erkend.', resolved: 'Incident opgelost.', failed: 'Actie kon niet worden bevestigd.' },
  en: { acknowledge: 'ACKNOWLEDGE', resolve: 'MARK RESOLVED', done: 'Resolved', acknowledged: 'Incident acknowledged.', resolved: 'Incident resolved.', failed: 'Could not confirm the action.' },
  fr: { acknowledge: 'ACCUSER RÉCEPTION', resolve: 'MARQUER COMME RÉSOLU', done: 'Résolu', acknowledged: 'Réception de l’incident confirmée.', resolved: 'Incident résolu.', failed: 'Impossible de confirmer l’action.' },
  de: { acknowledge: 'BESTÄTIGEN', resolve: 'ALS GELÖST MARKIEREN', done: 'Gelöst', acknowledged: 'Vorfall bestätigt.', resolved: 'Vorfall gelöst.', failed: 'Die Aktion konnte nicht bestätigt werden.' },
} as const

const incidentOutcome = { ack: 'acknowledged', done: 'resolved', error: 'failed' } as const

export function IncidentControls({ id, status, resolved, locale }: { id: string; status: string; resolved: boolean; locale: SupportedUiLocale }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<'acknowledged' | 'resolved' | 'failed' | null>(null)
  const request = useRef(false)
  const copy = incidentCopy[locale]

  async function run(kind: 'acknowledge' | 'resolve') {
    if (request.current) return
    request.current = true
    setBusy(true)
    setMessage(null)
    try {
      const s = createClient()
      const result = kind === 'acknowledge'
        ? await s.rpc('upt_acknowledge_incident', { p_incident: id })
        : await s.rpc('upt_resolve_incident', { p_incident: id })
      if (result.error) throw result.error
      setMessage(kind === 'acknowledge' ? incidentOutcome.ack : incidentOutcome.done)
      router.refresh()
    } catch {
      setMessage(incidentOutcome.error)
    } finally {
      request.current = false
      setBusy(false)
    }
  }

  if (resolved) return <p data-no-translate className="mt-3 text-sm text-emerald-300">{copy.done}</p>

  return <div data-no-translate className="mt-3 space-y-2">
    <div className="flex flex-wrap gap-2">
      {status === 'open' && <button disabled={busy} className="rounded-lg border px-3 py-2 font-semibold" onClick={() => void run('acknowledge')}>{copy.acknowledge}</button>}
      <button disabled={busy} className="rounded-lg bg-emerald-700 px-3 py-2 font-semibold text-white" onClick={() => void run('resolve')}>{copy.resolve}</button>
    </div>
    {message && <p role={message === 'failed' ? 'alert' : 'status'} className="text-sm text-muted-foreground">{copy[message]}</p>}
  </div>
}
