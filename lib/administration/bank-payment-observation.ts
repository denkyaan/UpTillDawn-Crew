import {validInvoiceDate} from './invoice-filter-validation.ts'

type Read={data:unknown;error:unknown}|null
type Payment={id:string;amount:number|string;paid_on:string}
type Reminder={id:string;status:'draft'|'approved'|'cancelled';subject:string;recipient_email:string}
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

function record(value:unknown):value is Record<string,unknown>{
 return Boolean(value)&&typeof value==='object'&&!Array.isArray(value)
}
function confirmedSample<T extends {id:string}>(result:Read,valid:(row:unknown)=>row is T):T[]|null{
 if(!result||result.error!==null||!Array.isArray(result.data)||result.data.length>50)return null
 const ids=new Set<string>(),rows:T[]=[]
 for(const row of result.data){
  if(!valid(row))return null
  const id=row.id.toLowerCase()
  if(ids.has(id))return null
  ids.add(id)
  rows.push(row)
 }
 return rows
}
export function confirmedBankPayments(result:Read){
 return confirmedSample(result,(row):row is Payment=>record(row)
  &&typeof row.id==='string'&&uuid.test(row.id)
  &&(typeof row.amount==='number'||typeof row.amount==='string')
  &&/^\d{1,13}(?:\.\d{1,2})?$/.test(String(row.amount))&&Number(row.amount)>0
  &&Boolean(validInvoiceDate(row.paid_on)))
}
export function confirmedBankReminders(result:Read){
 return confirmedSample(result,(row):row is Reminder=>record(row)
  &&typeof row.id==='string'&&uuid.test(row.id)
  &&(row.status==='draft'||row.status==='approved'||row.status==='cancelled')
  &&typeof row.subject==='string'&&row.subject.trim().length>0
  &&typeof row.recipient_email==='string'&&row.recipient_email.trim().length>=3)
}
