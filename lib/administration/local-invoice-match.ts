export type LocalInvoiceCandidate={id:string;reference:string|null}
type InvoiceMatch={state:"not_found"|"ambiguous"}|{state:"suggestion";id:string;reference:string}
const label=/^(?:factuurnummer|factuur\s*(?:nr\.?|nummer)|invoice\s*(?:no\.?|number|#)|(?:numéro|n[°ºo]\.?)[\s:]+(?:de\s+)?facture|facture\s+n[°ºo\.]\.?|rechnungs(?:nummer|[- ]?nr\.?))\s*[:#]?\s*(.+)$/iu
const allowedRef=/^[\p{L}\p{N}][\p{L}\p{N}\/._-]{2,63}$/u
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const normalized=(value:string)=>value.normalize("NFKC").trim().toUpperCase()

// Only the existing, authorized finance list is considered. Never infer a
// number from unlabeled dates, payment references or OCR ambiguities.
export function matchLocalInvoice(text:string,candidates:readonly LocalInvoiceCandidate[]):InvoiceMatch{
 const references=new Set<string>()
 for(const line of text.slice(0,60000).split(/\r?\n/,300)){
  const value=label.exec(line.normalize("NFKC").trim())?.[1]?.trim()
  if(value&&allowedRef.test(value)&&/\p{N}/u.test(value))references.add(normalized(value))
  if(references.size>1)return {state:"ambiguous"}
 }
 const reference=references.values().next().value
 if(!reference)return {state:"not_found"}
 const visible=candidates.slice(0,100).filter(row=>uuid.test(row.id)&&row.reference&&normalized(row.reference)===reference)
 if(visible.length>1)return {state:"ambiguous"}
 const row=visible[0]
 if(!row?.reference)return {state:"not_found"}
 return {state:"suggestion",id:row.id,reference:row.reference}
}
