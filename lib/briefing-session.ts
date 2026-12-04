type BriefingSession = {
 id: string
 approved: boolean
 account_blocked: boolean
 effective_role: string | null
}

export function canImportBriefing(actorId: string, rows: readonly BriefingSession[] | null): boolean {
 const actor=rows?.find(row=>row.id===actorId)
 return actor?.approved===true&&actor.account_blocked===false&&
  (actor.effective_role==='admin'||actor.effective_role==='responsible_lead')
}
