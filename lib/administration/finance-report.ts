import {validInvoiceDate} from './invoice-filter-validation.ts'
/** Spreadsheet-safe UTF-8 CSV helpers for administrative finance exports. */
export function csvCell(value:unknown):string {
 const raw=String(value??'')
 const escaped=/^[\s]*[=+@-]/.test(raw)?"'"+raw:raw
 return '"'+escaped.replaceAll('"','""')+'"'
}
export function financeCsv(rows:readonly (readonly unknown[])[]):string {
 return '\uFEFF'+rows.map(row=>row.map(csvCell).join(';')).join('\r\n')+'\r\n'
}
/** Keep exact cents during serialization, even when euros cannot represent them. */
export function financialCsvAmount(cents:number):string {
 if(!Number.isSafeInteger(cents)||cents<0)throw Error('Invalid financial cents')
 const remainder=cents%100
 return (cents-remainder)/100+'.'+String(remainder).padStart(2,'0')
}
export function financialAging(dueDate:string|null, today:string):'not_due'|'overdue_1_30'|'overdue_31_60'|'overdue_61_plus'|'no_due_date' {
 if(!dueDate||!validInvoiceDate(dueDate)||!validInvoiceDate(today))return 'no_due_date'
 const days=Math.floor((Date.parse(today+'T00:00:00Z')-Date.parse(dueDate+'T00:00:00Z'))/86400000)
 if(!Number.isFinite(days))return 'no_due_date'
 return days<=0?'not_due':days<=30?'overdue_1_30':days<=60?'overdue_31_60':'overdue_61_plus'
}
