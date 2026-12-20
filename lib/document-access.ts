import type { Tables } from '../types/crew-database.ts'

export type DocumentAudience = 'employee' | 'responsible' | 'admin'
export type EventDocumentKind = 'briefing' | 'safety' | 'map' | 'procedure' | 'permit' | 'technical' | 'crew'

export interface EventDocumentAccess {
  audiences: readonly DocumentAudience[]
  eventId?: string | null
  workplaceId?: string | null
  offlineCritical?: boolean
}

const ROLE_RANK: Record<DocumentAudience, number> = { employee: 1, responsible: 2, admin: 3 }

export function canAccessEventDocument(role: DocumentAudience, access: EventDocumentAccess): boolean {
  return access.audiences.some((audience) => ROLE_RANK[role] >= ROLE_RANK[audience])
}

export function shouldCacheDocumentOffline(access: EventDocumentAccess): boolean {
  return access.offlineCritical === true
}

/** Treat a malformed snapshot as unavailable, not as an empty document list. */
export function confirmedEventDocumentRows(rows:unknown):rows is Tables<'event_documents'>[]{
 return Array.isArray(rows)&&rows.every(row=>row&&typeof row==='object'&&
  typeof row.id==='string'&&typeof row.event_id==='string'&&
  (row.workplace_id===null||typeof row.workplace_id==='string')&&
  typeof row.title==='string'&&(row.description==null||typeof row.description==='string')&&
  typeof row.storage_path==='string'&&typeof row.file_name==='string'&&
  typeof row.is_active==='boolean')
}
