import type {ConnectionProvider,ConnectionState} from './provider-connection-check'

export type ProviderProbeStatus=ConnectionState|'reauthorization'
export function providerProbeStatus(provider:ConnectionProvider,httpStatus:number,payload:unknown):ProviderProbeStatus{
 if(!payload||typeof payload!=='object'||Array.isArray(payload))return 'unavailable'
 const row=payload as Record<string,unknown>
 if(httpStatus===409&&(provider==='sumup'||provider==='peppol')&&row.error==='provider_reauthorization_required')return 'reauthorization'
 if(httpStatus!==200||row.scope!==(provider==='banking'?'bank_accounts_read_only':'credentials_only'))return 'unavailable'
 const state=row.status
 if(state==='connected'||state==='not_configured'||state==='unauthorized'||state==='unavailable')return state
 return state==='needs_account_access'&&provider==='banking'?state:'unavailable'
}
