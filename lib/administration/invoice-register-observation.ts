import {validInvoiceDate} from './invoice-filter-validation.ts'

/** A successful transport alone does not establish a complete invoice page. */
export function confirmInvoiceRegisterPage<T>(
 observation:{data:T[]|null;count:number|null;error:unknown}|null,
 offset:number,pageSize:number,
):{data:T[];count:number}|null{
 if(observation?.error!==null||!Array.isArray(observation.data))return null
 const {data,count}=observation
 if(typeof count!=='number'||!Number.isSafeInteger(count)||count<0||
  data.length!==Math.min(pageSize,Math.max(0,count-offset)))return null
 const seen=new Set<string>()
 for(const item of data){
  if(item===null||typeof item!=='object'||Array.isArray(item))return null
  const row=item as Record<string,unknown>
  if(typeof row.id!=='string'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(row.id)||seen.has(row.id.toLowerCase())||
   (row.kind!=='sales_invoice'&&row.kind!=='purchase_invoice')||
   typeof row.status!=='string'||!row.status.trim()||
   (typeof row.gross_amount!=='number'&&!(
    typeof row.gross_amount==='string'&&/^-?\d+(?:\.\d+)?$/.test(row.gross_amount)
   ))||!Number.isFinite(Number(row.gross_amount))||
   (row.currency!==null&&(typeof row.currency!=='string'||!/^[A-Z]{3}$/.test(row.currency))))return null
  if(row.document_number!==null&&typeof row.document_number!=='string')return null
  for(const field of ['due_date','issue_date']){
   if(row[field]!==null&&!validInvoiceDate(row[field]))return null
  }
  seen.add(row.id.toLowerCase())
 }
 return {data,count}
}

/** Document summaries may also contain non-invoice records or a draft with no amount yet. */
export function confirmFinancialDocumentSample<T extends {id:string;kind:string;status:string;gross_amount:unknown;due_date:unknown}>(
 observation:{data:T[]|null;error:unknown}|null,
){
 if(observation?.error!==null||!Array.isArray(observation.data)||observation.data.length>50)return null
 const seen=new Set<string>()
 for(const row of observation.data){
  if(!row||typeof row.id!=='string'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(row.id)||
   typeof row.kind!=='string'||!row.kind.trim()||typeof row.status!=='string'||!row.status.trim()||
   (row.gross_amount!==null&&(typeof row.gross_amount!=='number'&&typeof row.gross_amount!=='string'||
    !/^-?\d+(?:\.\d+)?$/.test(String(row.gross_amount))||!Number.isFinite(Number(row.gross_amount))))||
   (row.due_date!==null&&!validInvoiceDate(row.due_date)))return null
  const key=row.id.toLowerCase()
  if(seen.has(key))return null
  seen.add(key)
 }
 return observation.data
}
