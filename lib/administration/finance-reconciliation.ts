export type FinanceReconciliation = {
 outstandingCents:number
 overpaymentCents:number
 issues:string[]
}
export function reconcileFinanceInvoice(grossCents:number,paidCents:number,creditedCents:number,status:string):FinanceReconciliation{
 if(![grossCents,paidCents,creditedCents].every(value=>Number.isSafeInteger(value)&&value>=0))
  throw new Error('Invalid financial cents')
 const settledCents=paidCents+creditedCents
 if(!Number.isSafeInteger(settledCents))throw new Error('Financial total overflow')
 const outstandingCents=Math.max(0,grossCents-settledCents)
 const overpaymentCents=Math.max(0,settledCents-grossCents)
 const issues:string[]=[]
 if(overpaymentCents>0)issues.push('overpayment')
 if(status==='paid'&&outstandingCents>0)issues.push('marked_paid_with_balance')
 if(['approved','issued'].includes(status)&&grossCents>0&&outstandingCents===0)issues.push('settled_but_not_marked_paid')
 if(settledCents>0){
  const invalidSettlement=invalidFinanceSettlementIssue(status)
  if(invalidSettlement)issues.push(invalidSettlement)
 }
 return {outstandingCents,overpaymentCents,issues}
}

export function invalidFinanceSettlementIssue(status:string){
 return status==='draft'||status==='review'?'unapproved_document_has_settlement':status==='void'?'void_document_has_settlement':null
}

/** Convert a Postgres numeric monetary amount to exact integer cents. Fail closed
 * for missing values, fractional cents, negatives and unsafe JS magnitudes. */
export function financialAmountCents(value:unknown):number{
 const raw=typeof value==='number'?String(value):value
 if(typeof raw!=='string'||!/^(?:0|[1-9]\d{0,12})(?:\.\d{1,2})?$/.test(raw))
  throw new Error('Invalid financial monetary amount')
 const [whole,fraction='']=raw.split('.')
 const cents=Number(whole)*100+Number(fraction.padEnd(2,'0'))
 if(!Number.isSafeInteger(cents))throw new Error('Financial total overflow')
 return cents
}
/** Payment form bounds apply after exact decimal-to-cent conversion. */
export function financialPaymentCents(text:string):number{
 const cents=financialAmountCents(text)
 if(cents<1||cents>99_999_999_900)throw new Error('Financial payment amount out of range')
 return cents
}
export function totalFinancialCents(amounts:readonly unknown[]):number{
 let cents=0
 for(const amount of amounts){
  cents+=financialAmountCents(amount)
  if(!Number.isSafeInteger(cents))throw new Error('Financial total overflow')
 }
 return cents
}
