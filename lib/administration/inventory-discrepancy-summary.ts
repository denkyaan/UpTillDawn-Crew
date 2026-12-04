type SummaryGroup = {
  eventId: string | null
  eventName: string | null
  items: string
  missing: string
  damaged: string
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const isCount = (value: unknown): value is string =>
  typeof value === "string" && /^(?:0|[1-9]\d{0,19})$/.test(value)

const isOptionalText = (value: unknown): value is string | null =>
  value === null || typeof value === "string"

export function readAdministrationInventorySummary(value: unknown): {
  totalItems: string
  groups: SummaryGroup[]
} | null {
  if (!isObject(value) || !isCount(value.total_items) || !Array.isArray(value.groups)) return null

  let counted = BigInt(0)
  const seen = new Set<string | null>()
  const groups: SummaryGroup[] = []
  for (const row of value.groups as unknown[]) {
    if (!isObject(row) || !isOptionalText(row.event_id) || !isOptionalText(row.event_name) ||
        !isCount(row.items) || row.items === "0" || !isCount(row.missing) || !isCount(row.damaged) ||
        seen.has(row.event_id)) return null
    counted += BigInt(row.items)
    seen.add(row.event_id)
    groups.push({ eventId: row.event_id, eventName: row.event_name, items: row.items, missing: row.missing, damaged: row.damaged })
  }
  return counted === BigInt(value.total_items) ? { totalItems: value.total_items, groups } : null
}
