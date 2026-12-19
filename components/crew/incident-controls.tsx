'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/crew-client'

import { operationalWriteOutcome } from '@/lib/crew-operational-write-receipt'
import { withRequestDeadline } from '@/lib/request-deadline'
import type { SupportedUiLocale } from '@/lib/locale-preferences'

const incidentCopy = {
  nl: { acknowledge: 'ERKENNEN', resolve: 'OPGELOST', done: 'Opgelost', acknowledged: 'Incident erkend.', failed: 'Actie kon niet worden bevestigd.' },
  en: { acknowledge: 'ACKNOWLEDGE', resolve: 'MARK RESOLVED', done: 'Resolved', acknowledged: 'Incident acknowledged.', failed: 'Could not confirm the action.' },
  fr: { acknowledge: 'ACCUSER RÉCEPTION', resolve: 'MARQUER COMME RÉSOLU', done: 'Résolu', acknowledged: 'Réception de l’incident confirmée.', failed: 'Impossible de confirmer l’action.' },
  de: { acknowledge: 'BESTÄTIGEN', resolve: 'ALS GELÖST MARKIEREN', done: 'Gelöst', acknowledged: 'Vorfall bestätigt.', failed: 'Die Aktion konnte nicht bestätigt werden.' },
} as const

const incidentRecheckCopy={
  nl:['Actie niet bevestigd. Controleer eerst de status.','Status controleren'],
  en:['Action not confirmed. Check the status first.','Check status'],
  fr:['Action non confirmée. Vérifiez d’abord le statut.','Vérifier le statut'],
  de:['Aktion nicht bestätigt. Prüfe zuerst den Status.','Status prüfen'],
} as const
const incidentActionDeadlineMs=10_000
const incidentOutcome={ack:'acknowledged',error:'failed'} as const

export function IncidentControls({ id, status, resolved, locale }: { id: string; status: string; resolved: boolean; locale: SupportedUiLocale }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [needsRecheck, setNeedsRecheck] = useState(false)
  const [receipt, setReceipt] = useState<'acknowledge' | 'resolve' | null>(null)
  const [message, setMessage] = useState<'acknowledged' | 'failed' | null>(null)
  const request = useRef(false)
  const copy = incidentCopy[locale]
  const [unconfirmed,checkStatus]=incidentRecheckCopy[locale]

  async function run(kind: 'acknowledge' | 'resolve') {
    if (request.current||needsRecheck||resolved||receipt==='resolve'||(kind==='acknowledge'&&(status!=='open'||receipt==='acknowledge'))) return
    request.current = true
    setBusy(true)
    setMessage(null)
    try {
      const s = createClient()
      const result=await withRequestDeadline(incidentActionDeadlineMs,signal=>(kind==='acknowledge'
        ?s.rpc('upt_acknowledge_incident',{p_incident:id})
        :s.rpc('upt_resolve_incident',{p_incident:id})).retry(false).abortSignal(signal))
      const outcome=operationalWriteOutcome(result,null)
      if(outcome==='unconfirmed'){
        setNeedsRecheck(true)
        return
      }
      if(outcome==='rejected'){setMessage(incidentOutcome.error);return}
      // A confirmed action remains applied while the shared incident view refreshes.
      setReceipt(kind)
      if(kind==='acknowledge')setMessage(incidentOutcome.ack)
      router.refresh()
    } catch {
      setNeedsRecheck(true)
    } finally {
      request.current = false
      setBusy(false)
    }
  }

  if (resolved||receipt==='resolve') return <p role="status" data-no-translate className="mt-3 text-sm text-emerald-300">{copy.done}</p>

  return <div data-no-translate className="mt-3 space-y-2">
    <div className="flex flex-wrap gap-2">
      {status === 'open' && receipt!=='acknowledge' && <button disabled={busy||needsRecheck} className="rounded-lg border px-3 py-2 font-semibold" onClick={() => void run('acknowledge')}>{copy.acknowledge}</button>}
      <button disabled={busy||needsRecheck} className="rounded-lg bg-emerald-700 px-3 py-2 font-semibold text-white" onClick={() => void run('resolve')}>{copy.resolve}</button>
    </div>
    {needsRecheck&&<div data-incident-action-recheck className="space-y-2">
      <p role="alert" className="text-sm text-muted-foreground">{unconfirmed}</p>
      <a href="" className="inline-flex rounded-lg border px-3 py-2">{checkStatus}</a>
    </div>}
    {message && <p role={message === 'failed' ? 'alert' : 'status'} className="text-sm text-muted-foreground">{copy[message]}</p>}
  </div>
}
