const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const isId=(value:unknown):value is string=>typeof value==='string'&&value.length===36&&uuid.test(value)
const sameId=(value:unknown,expected:string)=>isId(value)&&value.toLowerCase()===expected.toLowerCase()
export type BankReviewIntent={action:'post';documentId:string}|{action:'link';paymentId:string}|{action:'ignore';statementId:string}

/** False flags are valid only on an idempotent response with the matching IDs. */
export function verifiedBankReviewReceipt(data:unknown,expected:BankReviewIntent){
 if(!data||typeof data!=='object'||Array.isArray(data))return null
 const {created,linked,ignored,documentId,paymentId,statementId}=data as Record<string,unknown>
 if(expected.action==='post'){
  if(typeof created!=='boolean'||!isId(paymentId)||!sameId(documentId,expected.documentId))return null
  return {created,paymentId,documentId}
 }
 if(expected.action==='link'){
  if(typeof linked!=='boolean'||!isId(documentId)||!sameId(paymentId,expected.paymentId))return null
  return {linked,paymentId,documentId}
 }
 if(typeof ignored!=='boolean'||!sameId(statementId,expected.statementId))return null
 return {ignored,statementId}
}
