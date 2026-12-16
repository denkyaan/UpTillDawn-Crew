export type RequestKind = 'start' | 'stop'
export type MissingItem = { id: string; title: string }
export type QrAttendanceResult =
  | { action: 'outside_window'; nextStart: string | null }
  | { action: 'confirm_required'; kind: 'shift' | 'briefings'; items: MissingItem[] }
  | { action: 'early_reason_required' }
  | { action: 'contact'; kind: RequestKind }
  | { action: 'remote_required'; kind: RequestKind; noResponsible: boolean }
  | { action: 'pending'; kind: RequestKind }
  | { action: 'requested'; kind: RequestKind; reviewer: 'responsible' | 'admin'; early: boolean }

const uuid = (value: unknown): value is string => typeof value === 'string' &&
  /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value)

export function parseQrAttendance(value: unknown): QrAttendanceResult {
  const invalid = () => { throw new Error('invalid_qr_status') }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid()
  const row = value as Record<string, unknown>
  const kind = row.kind
  if (row.action === 'outside_window') {
    const nextStart = row.next_start
    if (nextStart === null) return { action: row.action, nextStart: null }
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

