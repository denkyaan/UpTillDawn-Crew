'use client'

import { useEffect, useRef, useState } from 'react'
import { useAuth } from '@/lib/providers'
import { activeUiLocale } from '@/lib/locale-preferences'
import { translateCrewExtraUi } from '@/lib/ui-translation-catalog-crew-extra'
import {
  discardQueuedOperation,
  discardQueuedUpload,
  queued,
  queuedUploads,
  synchronize,
  type QueuedOperation,
  type QueuedUpload,
} from '@/lib/crew-queue'

const labels: Record<string,string> = {
  start_work: 'WERK STARTEN',
  start_break: 'PAUZE STARTEN',
  stop_break: 'PAUZE STOPPEN',
  stop_work: 'WERK STOPPEN',
  transition: 'WERKPLEKOVERGANG',
  task: 'TAAKSTATUS',
  message: 'CHATBERICHT',
  incident: 'URGENT MELDING',
  checklist_item: 'CHECKLISTPUNT',
  guestlist_checkin: 'GUESTLIST CHECK-IN',
  sale: 'VERKOOP',
  incident_photo: 'URGENT FOTO',
  chat_photo: 'CHATFOTO',
}

export function SyncCenter() {
  const { user } = useAuth()
  const userId = user?.id
  const [ops, setOps] = useState<QueuedOperation[]>([])
  const [uploads, setUploads] = useState<QueuedUpload[]>([])
  const [online, setOnline] = useState(true)
  const [busy, setBusy] = useState(false)
  const activeAction = useRef(false)
  const [message, setMessage] = useState('')

  async function refresh() {
    if (!userId) return
    const [nextOps, nextUploads] = await Promise.all([queued(userId), queuedUploads(userId)])
    setOps(nextOps)
    setUploads(nextUploads)
  }

  useEffect(() => {
    if (!userId) return
    let alive = true
    const update = () => {
      void Promise.all([queued(userId), queuedUploads(userId)]).then(([nextOps, nextUploads]) => {
        if (!alive) return
        setOps(nextOps)
        setUploads(nextUploads)
      }).catch(() => {})
    }
    const network = () => { setOnline(navigator.onLine); update() }
    const first=window.setTimeout(()=>setOnline(navigator.onLine),0)
    update()
    window.addEventListener('crew-queue-change', update)
    window.addEventListener('online', network)
    window.addEventListener('offline', network)
    return () => {
      alive = false
      window.clearTimeout(first)
      window.removeEventListener('crew-queue-change', update)
      window.removeEventListener('online', network)
      window.removeEventListener('offline', network)
    }
  }, [userId])

  if (!userId) return null
  const authenticatedUserId: string = userId

  const total = ops.length + uploads.length

  function beginAction() {
    if (activeAction.current) return false
    activeAction.current = true
    setBusy(true)
    setMessage('')
    return true
  }

  function endAction() {
    activeAction.current = false
    setBusy(false)
  }

  async function retry() {
    if (!beginAction()) return
    try {
      await synchronize(authenticatedUserId)
      await refresh()
      setMessage('Synchronisatie opnieuw uitgevoerd. Alleen serverbevestigde acties zijn verwijderd uit de wachtrij.')
    } catch (error) {
      const reason = error instanceof Error ? error.message : ''
      setMessage(reason.includes('SESSION_MISMATCH')
        ? 'Je sessie is gewijzigd. Meld je opnieuw aan; acties en bestanden blijven lokaal bewaard.'
        : 'Synchronisatie werd onderbroken. Acties en bestanden blijven lokaal bewaard.')
    } finally {
      endAction()
    }
  }

  async function discard(kind: 'operation' | 'upload', id: string) {
    if (activeAction.current) return
    const question = kind === 'operation'
      ? 'Deze actie is nog niet door de server bevestigd. Definitief verwijderen?'
      : 'Dit bestand is mogelijk nog NIET door de server verwerkt. Definitief lokaal verwijderen?'
    if (!window.confirm(translateCrewExtraUi(question, activeUiLocale())) || !beginAction()) return
    try {
      // The local write resolves only after its transaction commits. The
      // queue-change listener refreshes the full list independently.
      const removed = kind === 'operation'
        ? await discardQueuedOperation(authenticatedUserId, id)
        : await discardQueuedUpload(authenticatedUserId, id)
      if (kind === 'operation') setOps(rows => rows.filter(row => row.id !== id))
      else setUploads(rows => rows.filter(row => row.id !== id))
      setMessage(removed
        ? kind === 'operation'
          ? 'Actie expliciet verwijderd uit de lokale wachtrij.'
          : 'Bestand expliciet verwijderd uit de lokale wachtrij.'
        : 'Dit item staat niet meer in de lokale wachtrij.')
    } catch {
      setMessage('Verwijderen kon niet worden bevestigd. Probeer opnieuw.')
    } finally {
      endAction()
    }
  }

  return <div className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4">
      <div>
        <p className="font-bold">{online ? 'VERBONDEN' : 'NIET VERBONDEN'}</p>
        <p className="text-sm text-muted-foreground">{ops.length} actie(s) + {uploads.length} bestand(en) wachten op serverbevestiging.</p>
      </div>
      <button disabled={busy || !online || !total} onClick={retry} className="rounded-xl bg-violet-600 px-4 py-3 font-bold">OPNIEUW SYNCHRONISEREN</button>
    </div>

    {!total && <p className="rounded-xl border p-4">Geen openstaande synchronisatieacties of bestanden.</p>}

    {ops.map(op => <article key={op.id} className={`rounded-xl border p-4 ${op.error ? 'border-amber-500' : ''}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-bold">{labels[op.type] || op.type}</h2>
          <p className="text-sm text-muted-foreground">Lokaal bewaard: {new Date(op.createdAt).toLocaleString('nl-BE')} · pogingen: {op.attempts}</p>
        </div>
        <span className="rounded-full border px-2 py-1 text-xs font-bold">{op.error ? 'CONTROLE NODIG' : 'WACHTEND'}</span>
      </div>
      {op.error && <p className="mt-3 rounded-lg bg-amber-500/10 p-3 text-sm">{op.error}</p>}
      <details className="mt-3">
        <summary className="cursor-pointer text-sm underline">Technische actiedetails</summary>
        <pre className="mt-2 max-h-52 overflow-auto rounded-lg border p-3 text-xs">{JSON.stringify(op.payload, null, 2)}</pre>
      </details>
      <button disabled={busy} onClick={() => void discard('operation', op.id)} className="mt-3 rounded-lg border border-red-500/50 px-3 py-2 text-sm text-red-300">Definitief uit wachtrij verwijderen</button>
    </article>)}

    {uploads.map(upload => <article key={upload.id} className={`rounded-xl border p-4 ${upload.error ? 'border-amber-500' : ''}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-bold">{labels[upload.kind]}</h2>
          <p className="text-sm text-muted-foreground">{(upload.blob.size / 1024 / 1024).toFixed(1)} MB · lokaal bewaard {new Date(upload.createdAt).toLocaleString('nl-BE')} · pogingen: {upload.attempts}</p>
        </div>
        <span className="rounded-full border px-2 py-1 text-xs font-bold">{upload.error ? 'CONTROLE NODIG' : 'WACHTEND'}</span>
      </div>
      {upload.error && <p className="mt-3 rounded-lg bg-amber-500/10 p-3 text-sm">{upload.error}</p>}
      <button disabled={busy} onClick={() => void discard('upload', upload.id)} className="mt-3 rounded-lg border border-red-500/50 px-3 py-2 text-sm text-red-300">Bestand definitief verwijderen</button>
    </article>)}

    {message && <p role="status" className="rounded-xl border p-4">{message}</p>}
    <p className="text-xs text-muted-foreground">Pauze- en werkplekacties blijven geordend. Start- en stopuren verlopen via QR. URGENT- en chatmedia blijven als Blob in IndexedDB bewaard tot upload en serverbewerking bevestigd zijn.</p>
  </div>
}
