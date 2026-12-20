const quantityPattern=/^(?:0|[1-9]\d{0,8})(?:\.\d{1,3})?$/
const unitPricePattern=/^(?:0|[1-9]\d{0,8})(?:\.\d{1,4})?$/
const vatPattern=/^(?:0|[1-9]\d{0,8})(?:\.\d{1,2})?$/

/** Reject ambiguous values instead of accepting the first of multiple fields. */
export function invoiceLineFormText(fd:FormData,key:string){
 const values=fd.getAll(key)
 return values.length===1&&typeof values[0]==='string'?values[0].trim():''
}

/** Match the documented form and PostgreSQL precision. Do not silently round. */
export function parseInvoiceLineForm(fd:FormData){
 const field=(key:string)=>invoiceLineFormText(fd,key)
 const description=field('description')
 const rawQuantity=field('quantity'),rawPrice=field('unit_price'),rawVat=field('vat_rate')
 if(!description||description.length>500||!quantityPattern.test(rawQuantity)||
    !unitPricePattern.test(rawPrice)||!vatPattern.test(rawVat))return null
 const quantity=Number(rawQuantity),unit_price=Number(rawPrice),vat_rate=Number(rawVat)
 if(quantity<=0||quantity>100000||unit_price>999999999||vat_rate>100)return null
 return {description,quantity,unit_price,vat_rate}
}
