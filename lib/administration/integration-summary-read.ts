import {isIntegrationProvider,type IntegrationSummary} from './integration-credentials.ts'

/** One authoritative metadata row per provider; no connection secrets leave this boundary. */
export function verifiedIntegrationSummaries(receipt:{data:unknown;error:unknown}):IntegrationSummary[]|null{
 if(receipt?.error!==null||!Array.isArray(receipt.data)||receipt.data.length>100)return null
 const providers=new Set<string>()
 const rows:IntegrationSummary[]=[]
 for(const value of receipt.data){
  if(!value||typeof value!=='object'||Array.isArray(value))return null
  const {provider,updated_at,updated_by}=value as Record<string,unknown>
  if(!isIntegrationProvider(provider)||providers.has(provider)||typeof updated_at!=='string'||!updated_at.trim())return null
  providers.add(provider)
  rows.push({provider,updated_at,updated_by:typeof updated_by==='string'?updated_by:null})
 }
 return rows
}
