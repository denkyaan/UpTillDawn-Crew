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

/** Only an explicit database rejection authorizes telling the operator that
 * the ticket batch was not imported. A lost or unfamiliar response may have
 * arrived after the import committed. */
export function ticketSalesImportFailure(code:unknown):{error:string;status:number}{
 if(code==='23505')return {error:'conflicting_sale',status:409}
 if(code==='42501')return {error:'import_rejected',status:403}
 if(code==='P0001'||code==='22023'||code==='23503'||code==='23514')
  return {error:'import_rejected',status:422}
 return {error:'invalid_import_result',status:503}
}
