/** A successful transport alone does not establish a complete invoice page. */
export function confirmInvoiceRegisterPage<T>(
 observation:{data:T[]|null;count:number|null;error:unknown}|null,
 offset:number,pageSize:number,
):{data:T[];count:number}|null{
 if(!observation||observation.error||!Array.isArray(observation.data))return null
 const {data,count}=observation
 if(typeof count!=='number'||!Number.isSafeInteger(count)||count<0||
  data.length!==Math.min(pageSize,Math.max(0,count-offset)))return null
 const seen=new Set<string>()
 for(const item of data){
  if(item===null||typeof item!=='object'||Array.isArray(item))return null
  const row=item as Record<string,unknown>
  if(typeof row.id!=='string'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(row.id)||seen.has(row.id)||
   (row.kind!=='sales_invoice'&&row.kind!=='purchase_invoice')||
   typeof row.status!=='string'||row.status.length===0||
   (typeof row.gross_amount!=='number'&&!(
    typeof row.gross_amount==='string'&&/^-?\d+(?:\.\d+)?$/.test(row.gross_amount)
   ))||!Number.isFinite(Number(row.gross_amount))||
   (row.currency!==null&&(typeof row.currency!=='string'||!/^[A-Z]{3}$/.test(row.currency))))return null
  for(const field of ['document_number','due_date','issue_date']){
   if(row[field]!==null&&typeof row[field]!=='string')return null
  }
  seen.add(row.id)
 }
 return {data,count}
}
