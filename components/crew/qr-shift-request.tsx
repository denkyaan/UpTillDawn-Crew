'use client'

import Link from 'next/link'
import { useEffect, useMemo, useRef, useState } from 'react'
import { createClient } from '@/lib/supabase/crew-client'
import { humanizeAppError } from '@/lib/client-error-message'
import { activeUiLocale, LANGUAGE_APPLIED_EVENT, type SupportedUiLocale } from '@/lib/locale-preferences'
import { operationalClock } from '@/lib/events/operational-clock'
import { qrAttendanceCopy } from '@/lib/qr-attendance-copy'

type RequestKind = 'start' | 'stop'
type MissingItem = { id: string; title: string }
type Result =
  | { action: 'outside_window'; nextStart: string | null }
  | { action: 'confirm_required'; kind: 'shift' | 'briefings'; items: MissingItem[] }
  | { action: 'early_reason_required' }
  | { action: 'contact'; kind: RequestKind }
  | { action: 'remote_required'; kind: RequestKind; noResponsible: boolean }
  | { action: 'pending'; kind: RequestKind }
  | { action: 'requested'; kind: RequestKind; reviewer: 'responsible' | 'admin'; early: boolean }

const uuid = (value: unknown): value is string => typeof value === 'string' &&
  /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value)

function parseAttendance(value: unknown): Result {
  const invalid = () => { throw new Error('invalid_qr_status') }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid()
  const row = value as Record<string, unknown>
  const kind = row.kind
  if (row.action === 'outside_window') {
    const nextStart = row.next_start
    if (nextStart == null) return { action: row.action, nextStart: null }
    if (typeof nextStart === 'string' && Number.isFinite(Date.parse(nextStart))) return { action: row.action, nextStart }
  }
  if (row.action === 'confirm_required' && (kind === 'shift' || kind === 'briefings')) {
    if (!Array.isArray(row.items) || !row.items.length) return invalid()
    if (kind === 'shift' && (row.items.length !== 1 || row.items[0]?.id !== row.shift_id)) return invalid()
    if (kind === 'briefings' && (!uuid(row.event_id) || row.count !== row.items.length)) return invalid()
    const seen = new Set<string>()
    const items = row.items.map(item => {
      if (!item || !uuid(item.id) || typeof item.title !== 'string' || seen.has(item.id)) return invalid()
      seen.add(item.id)
      return { id: item.id, title: item.title }
    })
    return { action: row.action, kind, items }
  }
  if (row.action === 'early_reason_required' && uuid(row.shift_id)) return { action: row.action }
  if (kind === 'start' || kind === 'stop') {
    if (row.action === 'contact' && uuid(row.shift_id)) return { action: row.action, kind }
    if (row.action === 'remote_required' && (uuid(row.shift_id) || (kind === 'stop' && row.shift_id === null)) &&
        ((row.reviewer === 'admin' && row.no_responsible === true) ||
         (row.reviewer === 'responsible' && row.no_responsible == null))) {
      return { action: row.action, kind, noResponsible: row.no_responsible === true }
    }
    if (row.action === 'pending' && uuid(row.request_id)) return { action: row.action, kind }
    if (row.action === 'requested' && uuid(row.request_id) && (row.reviewer === 'admin' || row.reviewer === 'responsible')) {
      if (kind === 'start' && typeof row.early !== 'boolean') return invalid()
      return { action: row.action, kind, reviewer: row.reviewer, early: row.early === true }
    }
  }
  return invalid()
}

async function bounded<T>(start: (signal: AbortSignal) => PromiseLike<T>): Promise<T> {
  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      Promise.resolve(start(controller.signal)),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error('QR request timeout'))
          controller.abort()
        }, 15_000)
      }),
    ])
  } finally {
    clearTimeout(timer)
  }
}

export default function QrShiftRequest({ initialLocale = 'nl' }: { initialLocale?: SupportedUiLocale } = {}) {
  const s = useMemo(() => createClient(), [])
  const [locale, setLocale] = useState(initialLocale)
  const [result, setResult] = useState<Result | null>(null)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [uncertain, setUncertain] = useState<RequestKind | null>(null)
  const lock = useRef(false)
  const t = qrAttendanceCopy[locale]
  const recoveredPending = result?.action === 'pending' && result.kind === uncertain
  const mustCheck = uncertain !== null && !recoveredPending

  useEffect(() => {
    const sync = () => setLocale(activeUiLocale())
    sync()
    window.addEventListener(LANGUAGE_APPLIED_EVENT, sync)
    return () => window.removeEventListener(LANGUAGE_APPLIED_EVENT, sync)
  }, [])

  useEffect(() => {
    let active = true
    void (async () => {
      try {
        const response = await bounded(signal => s.rpc('upt_qr_request').abortSignal(signal))
        if (response.error) throw response.error
        const data = parseAttendance(response.data)
        if (data.action === 'requested') throw new Error('invalid_qr_status')
        if (active) setResult(data)
      } catch {
        if (active) setError('unavailable')
      } finally {
        if (active) setBusy(false)
      }
    })()
    return () => { active = false }
  }, [s])

  async function perform(options: { contact?: boolean; remote?: true; item?: MissingItem; itemKind?: 'shift' | 'briefings'; recovery?: true } = {}) {
    if (lock.current || busy || (!options.recovery && (mustCheck || error))) return
    lock.current = true
    const maySubmit = !options.recovery && (options.contact === true || options.remote === true) &&
      (result?.action === 'contact' || result?.action === 'remote_required') ? result.kind : null
    setBusy(true)
    setError(null)
    setResult(null)
    try {
      if (options.item && options.itemKind) {
        const item = options.item
        const confirmation = await bounded(signal => (options.itemKind === 'shift'
          ? s.rpc('upt_confirm_shift', { p_shift: item.id })
          : s.rpc('upt_acknowledge_briefing', { p_briefing: item.id })).abortSignal(signal))
        if (confirmation.error) throw confirmation.error
      }
      // Recovery may include the draft reason but never a contact decision or remote submission.
      const { data, error: responseError } = await bounded(signal => s.rpc('upt_qr_request', {
        p_contact_confirmed: options.recovery ? undefined : options.contact,
        p_remote: !options.recovery && options.remote === true,
        p_early_reason: reason.trim() || undefined,
      }).abortSignal(signal))
      if (responseError) throw responseError
      const checked = parseAttendance(data)
      if ((checked.action === 'requested' || checked.action === 'pending') && maySubmit && checked.kind !== maySubmit) {
        throw new Error('invalid_qr_status')
      }
      // A status-only request must never be shown as a new submission.
      if (checked.action === 'requested' && !maySubmit) throw new Error('invalid_qr_status')
      setResult(checked)
    } catch (failure) {
      if (maySubmit) setUncertain(maySubmit)
      const message = humanizeAppError(failure, locale)
      // Use the generic localized hint unless this is an established sign-in/access failure.
      setError(/jwt|unauthorized|forbidden|not authenticated|permission denied/i.test(
        failure && typeof failure === 'object' && 'message' in failure ? String(failure.message) : '',
      ) ? message : 'unavailable')
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  return <main className="mx-auto max-w-lg space-y-5 p-6 pb-28" aria-busy={busy}>
    <h1 className="text-3xl font-black">{t.title}</h1>
    {busy && <p role="status">{t.loading}</p>}

    {!busy && (error || mustCheck) && <section role="alert" className="space-y-3 rounded-xl border border-red-500 p-4">
      <p>{mustCheck ? (result ? t.unresolved : t.uncertain) : error === 'unavailable' ? t.unavailable : error}</p>
      <button type="button" className="rounded-lg border px-3 py-2" onClick={() => perform({ recovery: true })}>{t.retry}</button>
      <Link className="ml-3 underline" href="/operations">{t.openHours}</Link>
    </section>}

    {!busy && !error && !mustCheck && result?.action === 'outside_window' && <section className="rounded-2xl border p-5">
      <h2 className="font-bold">{t.outside}</h2>
      <p className="mt-2">{result.nextStart ? t.nextOutside : t.noNext}</p>
      {result.nextStart && <p className="mt-2">{t.start}: <time dateTime={result.nextStart}>{operationalClock(result.nextStart,locale)}</time></p>}
      <Link className="mt-4 inline-block underline" href="/operations">{t.openHours}</Link>
    </section>}

    {!busy && !error && !mustCheck && result?.action === 'confirm_required' && <section className="space-y-3 rounded-2xl border border-amber-500 p-5">
      <div>
        <h2 className="font-bold">{t.confirm}</h2>
        <p className="mt-2">{result.kind === 'shift' ? t.shift : t.briefings}</p>
      </div>
      {result.items.map(item => <div key={item.id} className="rounded-xl border p-3">
        <p className="font-semibold">{result.kind === 'shift' ? t.assigned : item.title}</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <Link className="rounded-lg border px-3 py-2 text-sm" href={result.kind === 'shift' ? '/shifts' : '/briefings'}>{t.open}</Link>
          <button type="button" data-action={`qr-confirm-${result.kind}`}
            className="rounded-lg bg-violet-600 px-3 py-2 text-sm font-bold text-white"
            onClick={() => perform({ item, itemKind: result.kind })}>{t.acknowledge}</button>
        </div>
      </div>)}
    </section>}

    {!busy && !error && !mustCheck && result?.action === 'early_reason_required' && <section className="space-y-3 rounded-2xl border p-5">
      <h2 className="font-bold">{t.earlyTitle}</h2>
      <p id="qr-early-hint">{t.early}</p>
      <label htmlFor="qr-early-reason">{t.reason}</label>
      <textarea id="qr-early-reason" aria-describedby="qr-early-hint"
        className="min-h-28 w-full rounded-xl border bg-transparent p-3"
        value={reason} onChange={event => setReason(event.target.value)} />
      <button type="button" disabled={!reason.trim()} onClick={() => perform()}
        className="w-full rounded-xl bg-violet-600 p-4 font-bold text-white disabled:opacity-50">{t.next}</button>
    </section>}

    {!busy && !error && !mustCheck && result?.action === 'contact' && <section className="space-y-4 rounded-2xl border p-5">
      <h2 className="text-xl font-bold">{t.contact}</h2>
      <p>{result.kind === 'stop' ? t.contactStop : t.contactStart}</p>
      <p className="font-bold">{t.contactQuestion}</p>
      <div className="grid grid-cols-2 gap-3">
        <button type="button" data-action="qr-contact-yes" onClick={() => perform({ contact: true })} className="rounded-xl bg-violet-600 p-4 font-bold text-white">{t.yes}</button>
        <button type="button" data-action="qr-contact-no" onClick={() => perform({ contact: false })} className="rounded-xl border p-4 font-bold">{t.no}</button>
      </div>
    </section>}

    {!busy && !error && !mustCheck && result?.action === 'remote_required' && <section className="space-y-4 rounded-2xl border p-5">
      <h2 className="font-bold">{t.remote}</h2>
      <p>{result.noResponsible ? t.remoteAdmin : t.remoteLead}</p>
      <button type="button" data-action="qr-remote-request" onClick={() => perform({ contact: false, remote: true })}
        className="w-full rounded-xl bg-violet-600 p-4 font-bold text-white">{t.remote}</button>
    </section>}

    {!busy && !error && !mustCheck && (result?.action === 'pending' || result?.action === 'requested') && <section
      className={`rounded-2xl border p-5 ${result.action === 'pending' ? 'border-amber-500' : 'border-emerald-500'}`}>
      <h2 className="font-bold">{result.action === 'pending' ? t.pending : t.sent}</h2>
      <p className="mt-2">{result.kind === 'stop' ? t.pendingStop : t.pendingStart}</p>
      {result.action === 'requested' && <p className="mt-2">{result.reviewer === 'admin' ? t.byAdmin : t.byLead}</p>}
      {result.kind === 'stop' && <p className="mt-2">{t.timer}</p>}
      {result.action === 'requested' && result.kind === 'start' && result.early && <p className="mt-2">{t.earlyTimer}</p>}
      <Link className="mt-4 inline-block underline" href="/operations">{t.openHours}</Link>
    </section>}
  </main>
}
