import {isContractArchivePath} from './contract-archive.ts'

type LedgerRow={
 document_id:string
 document_version:number
 status:string
 envelope_id:string|null
 signed_pdf_path:string|null
}

const statuses=new Set(['draft','sent','completed','rejected','cancelled'])
const envelopeId=/^[A-Za-z0-9_-]{1,128}$/
const record=(value:unknown):value is Record<string,unknown>=>Boolean(value)&&typeof value==='object'&&!Array.isArray(value)

function observedRow(row:Record<string,unknown>,id:string,version:number):LedgerRow|null{
 const {status,envelope_id,signed_pdf_path}=row
 if(row.document_version!==version||typeof status!=='string'||!statuses.has(status))return null
 if(envelope_id!==null&&(typeof envelope_id!=='string'||!envelopeId.test(envelope_id)))return null
 if(envelope_id===null&&status!=='draft')return null
 if(signed_pdf_path!==null&&(status!=='completed'||envelope_id===null||typeof signed_pdf_path!=='string'||
    !signed_pdf_path.startsWith('artist/'+id+'/v'+version+'/signed-')||!isContractArchivePath(signed_pdf_path)))return null
 return {document_id:id,document_version:version,status,envelope_id,signed_pdf_path}
}

/** An unconfirmed or ambiguous row cannot label a signed archive as present.
 * Independently confirmed versions remain available when another one fails. */
export function observeArtistSigningHistory(receipt:{data:unknown;error:unknown},approved:ReadonlyMap<string,number>){
 if(receipt?.error!==null||!Array.isArray(receipt.data))return {rows:[],incomplete:true}
 const versions=new Map<string,LedgerRow|null>()
 let incomplete=false
 for(const value of receipt.data){
  if(!record(value)||typeof value.document_id!=='string'){incomplete=true;continue}
  const id=value.document_id,version=approved.get(id)
  if(version===undefined){incomplete=true;continue}
  const row=versions.has(id)?null:observedRow(value,id,version)
  if(!row)incomplete=true
  versions.set(id,row)
 }
 return {rows:[...versions.values()].filter((row):row is LedgerRow=>row!==null),incomplete}
}
