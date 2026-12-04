/**
 * Deterministic reference for the own-register workflow. Not a payment handler,
 * camera reader or permission boundary. Live use requires authoritative payment
 * evidence and atomic persistence/locking of this version at the server.
 */
export const barMenus=['softs','strongs','food'] as const
export type BarMenu=typeof barMenus[number]
type Tender='cash'|'paypal_qr'
type Product={id:string;quantity:number;menu:BarMenu|'merch';price:number}
type Line={productId:string;quantity:number}
type Proof={ref:string;method:Tender;currency:'EUR';paidCents:number}
type Operation=
 |{eventId:string;id:string;kind:'issue';quantity:number;payment:Proof}
 |{eventId:string;id:string;kind:'serve';collected:number;lines:Line[]}
 |{eventId:string;id:string;kind:'merch';lines:Line[];payment:Proof}
type Recorded={signature:string;version:number}
export type RegisterSnapshot={
 eventId:string;mode:'own'|'eventpay';version:number;tokenPriceCents:number;
 paperAvailable:number;paperIssued:number;paperCollected:number;
 products:Product[];
 operations:ReadonlyMap<string,Recorded>;paymentRefs:ReadonlySet<string>;
}
type RegisterContext={eventId:string;station:'tokens'|'bar'|'merch'}
type ErrorCode='event'|'disabled'|'station'|'invalid'|'retry_conflict'|'payment_reused'|'payment_amount'|'stock'|'voucher_count'|'version'
export type PreparedOperation=
 |{ok:false;reason:ErrorCode}
 |{ok:true;status:'already_recorded';version:number}
 |{ok:true;status:'prepared';expectedVersion:number;next:RegisterSnapshot}
const stationFor={issue:'tokens',serve:'bar',merch:'merch'} as const
const identifier=(s:string)=>typeof s==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,99}$/.test(s)
const integer=(n:number,min:number,max:number)=>Number.isSafeInteger(n)&&n>=min&&n<=max
const fail=(reason:ErrorCode):PreparedOperation=>({ok:false,reason})
const stock=1_000_000_000
/** In-person cash rounding over 5 cents, per order, not per line. */
export function expectedTenderTotal(grossCents:number, tender:Tender):number{
 if(!integer(grossCents,0,stock))throw Error('Invalid order total')
 return tender==='cash'&&grossCents>5?Math.floor((grossCents+2)/5)*5:grossCents
}
export function preparePaperRegisterOperation(
 current:RegisterSnapshot, context:RegisterContext, operation:Operation, expectedVersion:number,
):PreparedOperation{
 if(current.eventId!==context.eventId||current.eventId!==operation.eventId)return fail('event')
 if(current.mode!=='own')return fail('disabled')
 if(stationFor[operation.kind]!==context.station)return fail('station')
 if(!identifier(operation.id)||!integer(current.version,0,stock-1)||
    !integer(current.paperAvailable,0,stock)||!integer(current.paperIssued,0,stock)||
    !integer(current.paperCollected,0,current.paperIssued))return fail('invalid')
 const lines=operation.kind==='issue'?[]:operation.lines
 if(operation.kind!=='issue'&&(!lines.length||lines.length>100||
    !lines.every(line=>identifier(line.productId)&&integer(line.quantity,1,1000))||
    new Set(lines.map(line=>line.productId)).size!==lines.length))return fail('invalid')
 if(operation.kind==='issue'&&!integer(operation.quantity,1,1000))return fail('invalid')
 if(operation.kind==='serve'&&!integer(operation.collected,1,100_000))return fail('invalid')
 const payment=operation.kind==='serve'?null:operation.payment
 if(operation.kind!=='serve'&&(!payment||payment.currency!=='EUR'||!identifier(payment.ref)||!integer(payment.paidCents,0,stock)||
   (payment.method!=='cash'&&payment.method!=='paypal_qr')))return fail('invalid')
 const canonical=[...lines].sort((a,b)=>a.productId.localeCompare(b.productId)).map(row=>[row.productId,row.quantity])
 const signature=JSON.stringify([operation.kind,operation.kind==='issue'?operation.quantity:operation.kind==='serve'?operation.collected:null,
   canonical,payment?[payment.ref,payment.method,payment.paidCents]:null])
 const previous=current.operations.get(operation.id)
 if(previous)return previous.signature===signature
  ?{ok:true,status:'already_recorded',version:previous.version}:fail('retry_conflict')
 if(expectedVersion!==current.version)return fail('version')
 if(payment&&current.paymentRefs.has(payment.ref))return fail('payment_reused')
 let paperAvailable=current.paperAvailable,paperIssued=current.paperIssued,paperCollected=current.paperCollected
 let products=current.products
 if(operation.kind==='issue'){
  if(operation.quantity>paperAvailable||!integer(paperIssued+operation.quantity,0,stock))return fail('stock')
  if(!integer(current.tokenPriceCents,1,stock))return fail('invalid')
  const gross=operation.quantity*current.tokenPriceCents
  if(!integer(gross,1,stock)||operation.payment.paidCents!==expectedTenderTotal(gross,operation.payment.method))return fail('payment_amount')
  paperAvailable-=operation.quantity
  paperIssued+=operation.quantity
 }else{
  const productsById=new Map(products.map(product=>[product.id,product]))
  if(productsById.size!==products.length)return fail('invalid')
  const spent=new Map(lines.map(line=>[line.productId,line.quantity]))
  let total=0
  for(const [productId,quantity] of spent){
   const product=productsById.get(productId)
   if(!product||!integer(product.price,1,stock)||!integer(product.quantity,0,stock)||
      (operation.kind==='serve'?!(barMenus as readonly string[]).includes(product.menu):product.menu!=='merch'))return fail('invalid')
   if(quantity>product.quantity)return fail('stock')
   total+=quantity*product.price
   if(!integer(total,1,stock))return fail('invalid')
  }
  if(operation.kind==='serve'){
   if(total!==operation.collected||operation.collected>paperIssued-paperCollected)return fail('voucher_count')
   paperCollected+=operation.collected
  }else if(operation.payment.paidCents!==expectedTenderTotal(total,operation.payment.method))return fail('payment_amount')
  products=products.map(item=>spent.has(item.id)?{...item,quantity:item.quantity-spent.get(item.id)!}:item)
 }
 const version=current.version+1,operations=new Map(current.operations),paymentRefs=new Set(current.paymentRefs)
 operations.set(operation.id,{signature,version})
 if(payment)paymentRefs.add(payment.ref)
 return {ok:true,status:'prepared',expectedVersion:current.version,next:{
  ...current,version,paperAvailable,paperIssued,paperCollected,products,operations,paymentRefs,
 }}
}
