import {signedReadAccess} from '../god-session-check.ts'

type ReadCheck=Parameters<typeof signedReadAccess>[0]

/** Do not prepare a download without two authoritative signed confirmations. */
export async function administrativeExportAccess(approved:ReadCheck,administrator:ReadCheck,signal?:AbortSignal){
 const results=await Promise.all([signedReadAccess(approved,signal),signedReadAccess(administrator,signal)])
 if(results.includes('expired'))return 'denied'
 return results.every(result=>result==='active')?'allowed':'unavailable'
}
