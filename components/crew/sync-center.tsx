'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useAuth } from '@/lib/providers'
import { activeUiLocale, LANGUAGE_APPLIED_EVENT, type SupportedUiLocale } from '@/lib/locale-preferences'
import { withRequestDeadline } from '@/lib/request-deadline'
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

// Only these routes need this copy; keep it out of the shared app shell.
const queueCopy = {
  nl: ["Lokale wachtrij controleren…", "De lokale wachtrij kon niet worden gecontroleerd. De status van acties en bestanden is onbekend.", "Lokale wachtrij herladen"],
  fr: ["Vérification de la file locale…", "Impossible de vérifier la file locale. L’état des actions et des fichiers est inconnu.", "Recharger la file locale"],
  en: ["Checking the local queue…", "The local queue could not be checked. The status of actions and files is unknown.", "Reload local queue"],
  de: ["Lokale Warteschlange wird geprüft…", "Die lokale Warteschlange konnte nicht geprüft werden. Der Status von Aktionen und Dateien ist unbekannt.", "Lokale Warteschlange neu laden"],
} as const
const pendingSyncCopy = {
  nl: "Synchronisatie geprobeerd. Onbevestigde acties en bestanden blijven in de wachtrij.",
  fr: "Synchronisation tentée. Les actions et fichiers non confirmés restent dans la file.",
  en: "Synchronization attempted. Unconfirmed actions and files remain in the queue.",
  de: "Synchronisierung versucht. Unbestätigte Aktionen und Dateien bleiben in der Warteschlange.",
} as const

export function SyncCenter() {
  const { user } = useAuth()
  return user?.id?<AccountSyncCenter key={user.id} userId={user.id}/>:null
}

function AccountSyncCenter({userId}:{userId:string}) {
  const [snapshot, setSnapshot] = useState<{available:boolean;ops:QueuedOperation[];uploads:QueuedUpload[]} | null>(null)
  const readSequence = useRef(0)
  const invalidatePendingReads = useCallback(() => { readSequence.current++ }, [])
  const [locale, setLocale] = useState<SupportedUiLocale>('nl')
  useEffect(() => {
    const apply = () => setLocale(activeUiLocale())
    apply()
    window.addEventListener(LANGUAGE_APPLIED_EVENT, apply)
    return () => window.removeEventListener(LANGUAGE_APPLIED_EVENT, apply)
  }, [])
  const [checking, unavailable, reload] = queueCopy[locale]
  const [online, setOnline] = useState(true)
  const [busy, setBusy] = useState(false)
  const activeAction = useRef(false)
  const [message, setMessage] = useState('')

  const refresh = useCallback(async () => {
    const read = ++readSequence.current
    try {
      const [ops, uploads] = await withRequestDeadline(3_000, () => Promise.all([queued(userId), queuedUploads(userId)]))
      if (read !== readSequence.current) return null
      const confirmedSnapshot = {available:true,ops,uploads}
      setSnapshot(confirmedSnapshot)
      return confirmedSnapshot
    } catch {
      if (read === readSequence.current) setSnapshot(previous => ({
        available:false,ops:previous?.ops??[],uploads:previous?.uploads??[],
      }))
      return null
    }
  }, [userId])

  useEffect(() => {
    const update = () => { void refresh() }
    const network = () => { setOnline(navigator.onLine); update() }
    const first = window.setTimeout(() => setOnline(navigator.onLine), 0)
    update()
    window.addEventListener('crew-queue-change', update)
    window.addEventListener('online', network)
    window.addEventListener('offline', network)
    return () => {
      invalidatePendingReads()
      window.clearTimeout(first)
      window.removeEventListener('crew-queue-change', update)
      window.removeEventListener('online', network)
      window.removeEventListener('offline', network)
    }
  }, [refresh, invalidatePendingReads])

  const authenticatedUserId=userId
  const {ops=[],uploads=[]}=snapshot??{}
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

  async function reloadLocalQueue() {
    if (!beginAction()) return
    try { await refresh() } finally { endAction() }
  }

  async function retry() {
    if (!snapshot?.available || !beginAction()) return
    try {
      await synchronize(authenticatedUserId)
      const confirmedSnapshot = await refresh()
      if (!confirmedSnapshot) return
      setMessage(confirmedSnapshot.ops.length || confirmedSnapshot.uploads.length
        ? pendingSyncCopy[activeUiLocale()]
        : 'Synchronisatie opnieuw uitgevoerd. Alleen serverbevestigde acties zijn verwijderd uit de wachtrij.')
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
    if (!snapshot?.available || activeAction.current) return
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
      setSnapshot(previous => previous ? {
        ...previous,
        ops:kind==='operation'?previous.ops.filter(row=>row.id!==id):previous.ops,
        uploads:kind==='upload'?previous.uploads.filter(row=>row.id!==id):previous.uploads,
      } : previous)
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
        {snapshot?.available && <p className="text-sm text-muted-foreground">{ops.length} actie(s) + {uploads.length} bestand(en) wachten op serverbevestiging.</p>}
      </div>
      <button disabled={busy || !online || !snapshot?.available || !total} onClick={retry} className="rounded-xl bg-violet-600 px-4 py-3 font-bold">OPNIEUW SYNCHRONISEREN</button>
    </div>

    {!snapshot && <p className="rounded-xl border p-4" role="status">{checking}</p>}
    {snapshot?.available===false && <div className="rounded-xl border border-amber-500 p-4">
      <p role="alert">{unavailable}</p>
      <button type="button" disabled={busy} onClick={() => void reloadLocalQueue()} className="mt-3 rounded-lg border px-3 py-2 font-semibold">{reload}</button>
    </div>}
    {snapshot?.available && !total && <p className="rounded-xl border p-4">Geen openstaande synchronisatieacties of bestanden.</p>}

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
      <button disabled={busy || !snapshot?.available} onClick={() => void discard('operation', op.id)} className="mt-3 rounded-lg border border-red-500/50 px-3 py-2 text-sm text-red-300">Definitief uit wachtrij verwijderen</button>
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
      <button disabled={busy || !snapshot?.available} onClick={() => void discard('upload', upload.id)} className="mt-3 rounded-lg border border-red-500/50 px-3 py-2 text-sm text-red-300">Bestand definitief verwijderen</button>
    </article>)}

    {message && <p role="status" className="rounded-xl border p-4">{message}</p>}
    <p className="text-xs text-muted-foreground">Pauze- en werkplekacties blijven geordend. Start- en stopuren verlopen via QR. URGENT- en chatmedia blijven als Blob in IndexedDB bewaard tot upload en serverbewerking bevestigd zijn.</p>
  </div>
}
