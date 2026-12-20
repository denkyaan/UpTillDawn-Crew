import {inventoryFormValue} from '../crew/inventory-form-fields.ts'

const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

export function inventoryPurchaseQuantity(value:string|null):number|null{
 const raw=value?.trim()??''
 if(!/^\d+$/.test(raw))return null
 const count=Number(raw)
 return Number.isSafeInteger(count)&&count>=1&&count<=100000?count:null
}

export function inventoryPurchaseFields(form:FormData){
 const request=inventoryFormValue(form,'request'),line=inventoryFormValue(form,'line'),item=inventoryFormValue(form,'item')
 const quantity=inventoryPurchaseQuantity(inventoryFormValue(form,'quantity'))
 if(!request||!line||!item||![request,line,item].every(value=>uuid.test(value))||quantity===null)
  throw new Error('Invalid receipt')
 return {p_request:request,p_line:line,p_item:item,p_quantity:quantity}
}

type BatchRow={line:string;item:string;quantity:number}

export function inventoryPurchaseBatchFields(form:FormData):{request:string;document:string;rows:BatchRow[];check:boolean}{
 const request=inventoryFormValue(form,'request'),document=inventoryFormValue(form,'document')
 const raw=inventoryFormValue(form,'rows'),intent=inventoryFormValue(form,'intent'),confirm=inventoryFormValue(form,'confirm')
 const check=intent==='check'
 if((intent!==null&&!check)||(!check&&confirm!=='yes')||
  !request||!uuid.test(request)||!document||!uuid.test(document)||!raw||raw.length>16000)
  throw new Error('Invalid batch')
 const rows:unknown=JSON.parse(raw)
 if(!Array.isArray(rows)||rows.length<1||rows.length>50)throw new Error('Invalid receipt rows')
 const seen=new Set<string>()
 for(const row of rows){
  if(!row||typeof row!=='object'||Array.isArray(row)||
   typeof row.line!=='string'||typeof row.item!=='string'||
   !uuid.test(row.line)||!uuid.test(row.item)||
   !Number.isSafeInteger(row.quantity)||row.quantity<1||row.quantity>100000)
   throw new Error('Invalid receipt row')
  const line=row.line.toLowerCase()
  if(seen.has(line))throw new Error('Duplicate receipt line')
  seen.add(line)
 }
 return {request,document,rows,check}
}
