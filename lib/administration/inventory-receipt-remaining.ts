type ReceiptEntry={line_id:string;quantity:unknown}

function numeric(value:unknown){
 return typeof value==='number'||typeof value==='string'&&value.trim()!==''?Number(value):NaN
}

export function countInventoryReceiptUnits(rows:readonly ReceiptEntry[],lineIds:readonly string[]){
 const allowed=new Set(lineIds), totals=new Map<string,number>()
 for(const row of rows){
  const qty=numeric(row.quantity)
  const total=(totals.get(row.line_id)??0)+qty
  if(!allowed.has(row.line_id)||!Number.isSafeInteger(qty)||qty<1||qty>100000||!Number.isSafeInteger(total))return null
  totals.set(row.line_id,total)
 }
 return totals
}

export function inventoryReceiptRemaining(purchasedValue:unknown,received:number){
 const purchased=numeric(purchasedValue)
 if(!Number.isFinite(purchased)||purchased<=0||purchased>Number.MAX_SAFE_INTEGER||!Number.isSafeInteger(received)||received<0||received>purchased)return {state:'unavailable'} as const
 const left=purchased-received
 if(left===0)return {state:'complete'} as const
 if(left<1)return {state:'fractional'} as const
 return {state:'available',max:Math.min(Math.floor(left),100000)} as const
}
