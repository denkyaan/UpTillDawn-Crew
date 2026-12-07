type Balance={paid_cents:string;credited_cents:string;outstanding_cents:string}
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/
const cents=(value:unknown):value is string=>typeof value==='string'&&/^(?:0|[1-9][0-9]{0,18})$/.test(value)&&BigInt(value)<=BigInt('9223372036854775807')
const object=(value:unknown):value is Record<string,unknown>=>Boolean(value)&&typeof value==='object'&&!Array.isArray(value)

/** A same-length RPC response is not evidence that each requested invoice
 * was returned. Accept only one complete row per exact document. */
export function parseDocumentBalanceEvidence(ids:readonly string[],raw:unknown):Map<string,Balance>|null{
 if(!Array.isArray(raw)||raw.length!==ids.length||ids.length>500||ids.some(id=>!uuid.test(id)))return null
 const expected=new Set(ids)
 if(expected.size!==ids.length)return null
 const balances=new Map<string,Balance>()
 for(const row of raw){
  if(!object(row)||typeof row.id!=='string'||!expected.delete(row.id)||
   !cents(row.paid_cents)||!cents(row.credited_cents)||!cents(row.outstanding_cents))return null
  balances.set(row.id,{paid_cents:row.paid_cents,credited_cents:row.credited_cents,outstanding_cents:row.outstanding_cents})
 }
 return expected.size===0?balances:null
}
