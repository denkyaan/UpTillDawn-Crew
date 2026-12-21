/**
 * Imported provider and bank CSV records are claims; a settlement requires
 * independent Admin review and atomic SQL authorization.
 */
export type SettlementTransaction={
 id:string;provider:'eventix'|'sumup';event_id:string;
 transaction_id:string;status:'paid'|'refunded';amount_cents:number
}
export type SettlementPreview={
 provider:'eventix'|'sumup';eventId:string;transactionCount:number;
 providerNetCents:number;feeCents:number;payoutCents:number
}
const maxCents=99_999_999_999
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export function parseCents(value:unknown):number|null{
 if(typeof value!=='string'&&typeof value!=='number')return null
 const text=String(value)
 if(!/^(0|[1-9]\d{0,10})$/.test(text))return null
 const n=Number(text)
 return Number.isSafeInteger(n)&&n<=maxCents?n:null
}
export function parseEuroFee(value:string):number|null{
 if(!/^(?:0|[1-9]\d{0,8})(?:[.,]\d{1,2})?$/.test(value.trim()))return null
 const [units,sub='']=value.trim().replace(',','.').split('.')
 const cents=Number(units)*100+Number(sub.padEnd(2,'0'))
 return Number.isSafeInteger(cents)&&cents<=maxCents?cents:null
}
export function previewProviderSettlement(rows:readonly SettlementTransaction[],feeCents:number):SettlementPreview|null{
 if(rows.length<1||rows.length>500||!Number.isSafeInteger(feeCents)||feeCents<0||feeCents>maxCents)return null
 const first=rows[0]
 if(!first||!uuid.test(first.event_id)||!['eventix','sumup'].includes(first.provider))return null
 let net=0
 const ids=new Set<string>()
 for(const row of rows){
  const id=typeof row?.id==='string'?row.id.toLowerCase():''
  if(!uuid.test(id)||ids.has(id)||row.provider!==first.provider||row.event_id!==first.event_id
    ||!['paid','refunded'].includes(row.status)
    ||!Number.isSafeInteger(row.amount_cents)||row.amount_cents<=0||row.amount_cents>maxCents)return null
  ids.add(id)
  net+=row.status==='refunded'?-row.amount_cents:row.amount_cents
  if(!Number.isSafeInteger(net))return null
 }
 if(net<=0||net>maxCents||feeCents>=net)return null
 return {provider:first.provider,eventId:first.event_id,transactionCount:rows.length,
  providerNetCents:net,feeCents,payoutCents:net-feeCents}
}

/** Equal row counts are not evidence that the submitted records were read. */
export function hasExactSettlementSources(statementId:string,bank:unknown,ids:readonly unknown[],rows:unknown):boolean{
 if(!bank||typeof bank!=='object'||Array.isArray(bank)||!Array.isArray(rows)||rows.length!==ids.length)return false
 const bankId=(bank as Record<string,unknown>).id
 if(typeof bankId!=='string'||bankId.toLowerCase()!==statementId.toLowerCase())return false
 const remaining=new Set<string>()
 for(const id of ids){
  if(typeof id!=='string'||!uuid.test(id)||remaining.has(id.toLowerCase()))return false
  remaining.add(id.toLowerCase())
 }
 for(const row of rows){
  if(!row||typeof row!=='object'||Array.isArray(row)||typeof row.id!=='string'||!remaining.delete(row.id.toLowerCase()))return false
 }
 return remaining.size===0
}

export type SettlementBankCredit={
 id:string;booked_on:string;transaction_id:string;amount_cents:number;payment_reference:string
}
export type SettlementReviewScope={
 bank:SettlementBankCredit;transactions:readonly SettlementTransaction[]
}

/** HTTP success alone does not confirm the exact attempted reconciliation. */
export function confirmsProviderSettlement(value:unknown,expected:SettlementPreview):boolean{
 if(!value||typeof value!=='object')return false
 const row=value as Record<string,unknown>
 return typeof row.id==='string'&&uuid.test(row.id)&&row.provider===expected.provider&&row.eventId===expected.eventId&&
  row.transactions===expected.transactionCount&&parseCents(row.providerNetCents)===expected.providerNetCents&&
  parseCents(row.feeCents)===expected.feeCents&&parseCents(row.payoutCents)===expected.payoutCents
}

export function reviewProviderSettlement(scope:SettlementReviewScope,register:{
 bankStatements:readonly SettlementBankCredit[];transactions:readonly SettlementTransaction[];
 settlements:readonly {bank_statement_id?:string}[];canApprove:boolean
}):'matched'|'review'|'changed'{
 const settled=register.settlements.filter(row=>row?.bank_statement_id===scope.bank.id)
 if(settled.length)return settled.length===1?'matched':'changed'
 const banks=register.bankStatements.filter(row=>row?.id===scope.bank.id)
 const [bank]=banks
 if(!register.canApprove||banks.length!==1||bank.amount_cents!==scope.bank.amount_cents||bank.booked_on!==scope.bank.booked_on||
  bank.transaction_id!==scope.bank.transaction_id||bank.payment_reference!==scope.bank.payment_reference)return 'changed'
 const selected=new Set(scope.transactions.map(row=>row.id))
 const current=new Map<string,SettlementTransaction>()
 for(const row of register.transactions){
  if(!row||!selected.has(row.id))continue
  if(current.has(row.id))return 'changed'
  current.set(row.id,row)
 }
 return scope.transactions.every(previous=>{
  const row=current.get(previous.id)
  return row&&row.provider===previous.provider&&row.event_id===previous.event_id&&row.status===previous.status&&
   row.amount_cents===previous.amount_cents&&row.transaction_id===previous.transaction_id
 })?'review':'changed'
}
