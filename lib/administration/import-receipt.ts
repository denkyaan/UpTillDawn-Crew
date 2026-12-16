const receiptId=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

type ExpectedReceipt={kind:'ticket-sales'}|{kind:'invoice-lines';documentId:string}|{kind:'bank-statement'}

/** Do not present an import as confirmed without a receipt for its full input. */
export function verifiedImportReceipt(data:unknown,rowCount:number,expected:ExpectedReceipt){
 if(!data||typeof data!=='object'||Array.isArray(data)||!Number.isSafeInteger(rowCount)||rowCount<1)return null
 const {id,documentId,inserted,skipped}=data as Record<string,unknown>
 if(expected.kind==='ticket-sales'&&(typeof id!=='string'||!receiptId.test(id)))return null
 if(expected.kind==='invoice-lines'&&documentId!==expected.documentId)return null
 if(typeof inserted!=='number'||typeof skipped!=='number'||!Number.isSafeInteger(inserted)||!Number.isSafeInteger(skipped)||
   inserted<0||skipped<0||inserted+skipped!==rowCount)return null
 return {inserted,skipped}
}
