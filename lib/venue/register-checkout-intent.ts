import {expectedTenderTotal} from './paper-register.ts'
import {withRequestDeadline} from '../request-deadline.ts'

/**
 * Register transport contract. Not an active checkout or authorization
 * boundary. A future server must independently bind these identifiers to
 * the signed actor, lock the exact session, and derive all prices under lock.
 */
export type RegisterStation='tokens'|'bar'|'merch'
export type CheckoutScope={station:RegisterStation;eventId:string;workplaceId:string;workSessionId:string}
export type CheckoutReference=CheckoutScope&{requestId:string}
type CashLine={amountCents:number;quantity:number}
type ProductLine={tileId:string;quantity:number}
type PricedProductLine=ProductLine&{unitCents:number}
type PricedVoucherLine=ProductLine&{unitVouchers:number}
export type BarEcoMark={revision:number;returned:number}
export type RegisterOrder=
 |{station:'tokens';tariffRevision:number;receivedCents:number;tiles:CashLine[]}
 |{station:'bar';receivedHalfUnits:number;receivedHalfPieces:number;tiles:PricedVoucherLine[];ecoCup?:BarEcoMark}
 |{station:'merch';receivedCents:number;tiles:PricedProductLine[]}
export type CheckoutIntent=CheckoutReference&RegisterOrder
export type RegisterReceipt=CheckoutReference&{receiptId:string;barSummary?:{
 receivedHalfUnits:number;receivedHalfPieces?:number;ecoCup?:{eligible:number;returned:number;unitHalfUnits:number};lines:{tileId:string;label:string;quantity:number;unitHalfUnits:number}[]
};tokenSummary?:{grossCents:number;cashCents:number;vouchers:number;vouchersPerStrip:number};merchSummary?:{grossCents:number;cashCents:number;lines:{tileId:string;label:string;quantity:number;unitCents:number}[]}}
export type RegisterCheckoutResult=
 |{status:'confirmed';receipt:RegisterReceipt}
 |{status:'closed-unbooked';reference:CheckoutReference}
 |{status:'empty'|'busy'|'unavailable'|'unverified'|'pending'|'bad_input'|'previous-session'|'previous-session-closeable'|'tender-recovery'}
type Reply={status:'found';receipt:unknown}|{status:'closed-unbooked';closure:unknown}|{status:'absent'|'unavailable'}
export type RegisterCheckoutTransport={
 checkout:(intent:CheckoutIntent,signal:AbortSignal)=>Promise<Reply>;
 receipt:(ref:CheckoutReference,signal:AbortSignal)=>Promise<Reply>;
 closePreviousUnbooked?:true;
 closeUnbooked?:(ref:CheckoutReference,tenderClear:true,signal:AbortSignal)=>Promise<Reply>;
}
type RegisterStorage=Pick<Storage,'getItem'|'setItem'|'removeItem'>
type RegisterLocks=Pick<LockManager,'request'>
type PinnedCheckout={v:1;reference:CheckoutReference;receiptId:string|null}
const uuid=(value:unknown):value is string=>typeof value==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value)
const station=(value:unknown):value is RegisterStation=>value==='tokens'||value==='bar'||value==='merch'
const whole=(v:unknown,min:number,max:number):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=max
const row=(value:unknown):value is Record<string,unknown>=>Boolean(value)&&typeof value==='object'&&!Array.isArray(value)
const passive=(status:Exclude<RegisterCheckoutResult['status'],'confirmed'|'closed-unbooked'>):RegisterCheckoutResult=>({status})
const keys=(value:Record<string,unknown>,known:readonly string[])=>Object.keys(value).length===known.length&&known.every(k=>Object.hasOwn(value,k))

function identity(value:unknown):CheckoutReference|null{
 if(!row(value)||!station(value.station)||!uuid(value.eventId)||!uuid(value.workplaceId)||!uuid(value.workSessionId)||!uuid(value.requestId))return null
 return {station:value.station,eventId:value.eventId,workplaceId:value.workplaceId,workSessionId:value.workSessionId,requestId:value.requestId}
}
function barReceiptSummary(value:Record<string,unknown>):RegisterReceipt['barSummary']{
 if(!whole(value.redeemedHalfUnits,1,200_000)||!Array.isArray(value.lines)||value.lines.length<1||value.lines.length>100)return
 // Old voucher-only slips may omit these fields. A supplied cash or issuance
 // amount must always be zero, regardless of whether cup deposits were used.
 if([value.originalCents,value.cashCents,value.issuedVouchers].some(amount=>amount!==undefined&&amount!==0))return
 const pieces=value.receivedHalfPieces
 // Historical receipts may predate composition evidence; absence is not zero.
 if(pieces!==undefined&&(!whole(pieces,0,value.redeemedHalfUnits)||(value.redeemedHalfUnits-pieces)%2!==0))return
 const {cupEligible:eligible,cupReturned:returned,cupUnitHalfUnits:unitHalfUnits}=value
 let ecoCup:NonNullable<RegisterReceipt['barSummary']>['ecoCup']
 if(eligible!==undefined||returned!==undefined||unitHalfUnits!==undefined){
  if(!whole(eligible,0,1000)||!whole(returned,0,eligible)||!whole(unitHalfUnits,1,200_000)||
    value.originalCents!==0||value.cashCents!==0||value.issuedVouchers!==0)return
  ecoCup={eligible,returned,unitHalfUnits}
 }
 const lines:NonNullable<RegisterReceipt['barSummary']>['lines']=[]
 for(const item of value.lines){
  if(!row(item)||!keys(item,['tileId','label','quantity','unitHalfUnits'])||!uuid(item.tileId)||
   typeof item.label!=='string'||!item.label.trim()||item.label.length>160||
   !whole(item.quantity,1,1000)||!whole(item.unitHalfUnits,1,19_998))return
  lines.push({tileId:item.tileId,label:item.label,quantity:item.quantity,unitHalfUnits:item.unitHalfUnits})
 }
 if(new Set(lines.map(line=>line.tileId)).size!==lines.length||
  (ecoCup&&ecoCup.eligible>lines.reduce((count,line)=>count+line.quantity,0))||
  lines.reduce((total,line)=>total+line.quantity*line.unitHalfUnits,0)+
   (ecoCup?(ecoCup.eligible-ecoCup.returned)*ecoCup.unitHalfUnits:0)!==value.redeemedHalfUnits)return
 return {receivedHalfUnits:value.redeemedHalfUnits,...(pieces===undefined?{}:{receivedHalfPieces:pieces}),...(ecoCup?{ecoCup}:{}),lines}
}
function tokenReceiptSummary(value:Record<string,unknown>):RegisterReceipt['tokenSummary']{
 const {originalCents:grossCents,cashCents,issuedVouchers:vouchers,vouchersPerStrip,strips,looseVouchers,lines}=value
 if(!whole(grossCents,1,5_000_000)||!whole(cashCents,1,5_000_000)||cashCents!==expectedTenderTotal(grossCents,'cash')||
  !whole(vouchers,1,1000)||grossCents%vouchers!==0||!whole(vouchersPerStrip,1,1000)||
  strips!==Math.floor(vouchers/vouchersPerStrip)||looseVouchers!==vouchers%vouchersPerStrip||
  !whole(value.tariffRevision,1,2_147_483_647)||value.redeemedHalfUnits!==0||
  !Array.isArray(lines)||lines.length<1||lines.length>12)return
 const denominations=new Set<number>()
 let total=0
 for(const line of lines){
  if(!row(line)||!keys(line,['amountCents','quantity'])||!whole(line.amountCents,1,500_000)||
   !whole(line.quantity,1,999)||denominations.has(line.amountCents))return
  denominations.add(line.amountCents)
  total+=line.amountCents*line.quantity
 }
 if(total!==grossCents)return
 return {grossCents,cashCents,vouchers,vouchersPerStrip}
}
function merchReceiptSummary(value:Record<string,unknown>):RegisterReceipt['merchSummary']{
 const {originalCents:grossCents,cashCents}=value
 if(!whole(grossCents,1,5_000_000)||!whole(cashCents,1,5_000_000)||cashCents!==expectedTenderTotal(grossCents,'cash')||
  value.redeemedHalfUnits!==0||value.issuedVouchers!==0||!Array.isArray(value.lines)||value.lines.length<1||value.lines.length>100)return
 const lines:NonNullable<RegisterReceipt['merchSummary']>['lines']=[]
 for(const item of value.lines){
  if(!row(item)||!keys(item,['tileId','label','quantity','unitCents'])||!uuid(item.tileId)||
   typeof item.label!=='string'||!item.label.trim()||item.label.length>160||
   !whole(item.quantity,1,1000)||!whole(item.unitCents,1,5_000_000))return
  lines.push({tileId:item.tileId,label:item.label,quantity:item.quantity,unitCents:item.unitCents})
 }
 if(new Set(lines.map(line=>line.tileId)).size!==lines.length||
  lines.reduce((total,line)=>total+line.quantity*line.unitCents,0)!==grossCents)return
 return {grossCents,cashCents,lines}
}
const sameDesk=(a:CheckoutScope,b:CheckoutScope)=>a.station===b.station&&a.eventId===b.eventId&&a.workplaceId===b.workplaceId
const sameOrder=(a:CheckoutReference,b:CheckoutReference)=>sameDesk(a,b)&&a.workSessionId===b.workSessionId&&a.requestId===b.requestId

/** Server-side reply check before projecting the private receipt to the browser. */
export function validRegisterReceipt(input:unknown,ref:CheckoutReference){
 if(!row(input)||!uuid(input.receiptId))return false
 const actual=identity(input)
 if(!actual||!sameOrder(actual,ref))return false
 return Boolean(actual.station==='tokens'?tokenReceiptSummary(input):
  actual.station==='bar'?barReceiptSummary(input):merchReceiptSummary(input))
}

export function registerPendingKey(actorId:string,scope:CheckoutScope){
 if(!uuid(actorId)||!station(scope.station)||!uuid(scope.eventId)||!uuid(scope.workplaceId)||!uuid(scope.workSessionId))
  throw Error('Invalid register scope')
 // Deliberately persists across a shift change at the same desk for receipt
 // recovery only. The original session is immutable inside the reference.
 return ['upt-register-intent-v1',actorId,scope.station,scope.eventId,scope.workplaceId].join(':')
}

function parsePinnedCheckout(actorId:string,key:string,raw:string):PinnedCheckout{
  const value:unknown=JSON.parse(raw)
  if(!row(value)||value.v!==1||!keys(value,['v','reference','receiptId'])||!(value.receiptId===null||uuid(value.receiptId)))throw Error('Corrupt register reference')
  if(!row(value.reference)||!keys(value.reference,['station','eventId','workplaceId','workSessionId','requestId']))throw Error('Corrupt register scope')
  const reference=identity(value.reference)
  if(!reference||registerPendingKey(actorId,reference)!==key)throw Error('Mismatched register scope')
  return {v:1,reference,receiptId:value.receiptId}
}

export type EarlierRegisterScope={eventIds:readonly string[];active:CheckoutScope|null}

/** Limit local pointers to the signed page's visible events. Opening a
 * checkout excludes that desk's pointer; after a shift no desk is excluded.
 * A local pointer is not authorization: the RPC verifies its original actor. */
export function scanEarlierRegisterReceipts(actorId:string,scope:EarlierRegisterScope,storage:Pick<Storage,'length'|'key'|'getItem'>){
 if(!uuid(actorId))return {attempts:[],incomplete:false}
 const prefix='upt-register-intent-v1:'+actorId+':'
 const events=new Set(scope.eventIds.filter(uuid))
 const current=scope.active?registerPendingKey(actorId,scope.active):null
 if(events.size===0)return {attempts:[],incomplete:false}
 const found:PinnedCheckout[]=[]
 let incomplete=false
 let slots:number
 try{slots=storage.length}catch{return {attempts:[],incomplete:true}}
 for(let i=0;i<slots;i++){
  try{
   const key=storage.key(i)
   if(key===null){incomplete=true;continue}
   if(!key.startsWith(prefix)||key===current)continue
   const [kind,event,desk,extra]=key.slice(prefix.length).split(':')
   if(!station(kind)||!events.has(event)||!uuid(desk)||extra!==undefined)continue
   const raw=storage.getItem(key)
   if(raw===null){incomplete=true;continue}
   found.push(parsePinnedCheckout(actorId,key,raw))
  }catch{incomplete=true} // Keep other readable receipts; never repair or replay an unreadable pointer.
 }
 return {attempts:found.sort((a,b)=>a.reference.station.localeCompare(b.reference.station)||
  a.reference.workplaceId.localeCompare(b.reference.workplaceId)||a.reference.eventId.localeCompare(b.reference.eventId)),incomplete}
}
export function earlierRegisterAttempts(actorId:string,scope:EarlierRegisterScope,storage:Pick<Storage,'length'|'key'|'getItem'>){
 return scanEarlierRegisterReceipts(actorId,scope,storage).attempts
}

type RegisterDesk=Omit<CheckoutScope,'workSessionId'>
type EarlierTenderStorage=RegisterStorage&Pick<Storage,'length'|'key'>
const tenderFlag='upt-register-tender-v1:'
const intentFlag='upt-register-intent-v1:'
const deskSuffix=(actorId:string,desk:RegisterDesk)=>[actorId,desk.station,desk.eventId,desk.workplaceId].join(':')

/** No order is recoverable until an intent exists. Preserve the physical
 * warning separately, scoped to this signed actor and the visible event. */
export function scanEarlierUnsubmittedTenders(actorId:string,scope:EarlierRegisterScope,
 storage:Pick<EarlierTenderStorage,'length'|'key'|'getItem'>):{items:RegisterDesk[];incomplete:boolean}{
 if(!uuid(actorId))return {items:[],incomplete:false}
 const prefix=tenderFlag+actorId+':'
 const events=new Set(scope.eventIds.filter(uuid))
 const current=scope.active?tenderFlag+deskSuffix(actorId,scope.active):null
 if(!events.size)return {items:[],incomplete:false}
 const items:RegisterDesk[]=[]
 let incomplete=false
 let slots:number
 try{slots=storage.length}catch{return {items:[],incomplete:true}}
 for(let i=0;i<slots;i++){
  try{
   const key=storage.key(i)
   if(key===null){incomplete=true;continue}
   if(!key.startsWith(prefix)||key===current)continue
   const [kind,eventId,workplaceId,extra]=key.slice(prefix.length).split(':')
   if(!station(kind)||!events.has(eventId)||!uuid(workplaceId)||extra!==undefined)continue
   const desk={station:kind,eventId,workplaceId}
   // A submitted (even unreadable) pointer must never be treated as unsubmitted.
   if(storage.getItem(intentFlag+deskSuffix(actorId,desk))!==null)continue
   if(storage.getItem(key)==='1')items.push(desk)
   else incomplete=true
  }catch{incomplete=true}
 }
 return {items,incomplete}
}

/** Clear only an unsubmitted local marker; no checkout, stock, refund or receipt action. */
export async function resolveEarlierUnsubmittedTender(actorId:string,scope:EarlierRegisterScope,desk:RegisterDesk,
 storage:EarlierTenderStorage,locks:RegisterLocks|undefined,returned:boolean):Promise<boolean>{
 if(returned!==true||!locks)return false
 try{
  const suffix=deskSuffix(actorId,desk)
  const pinnedKey=intentFlag+suffix
  if(!scanEarlierUnsubmittedTenders(actorId,scope,storage).items.some(candidate=>deskSuffix(actorId,candidate)===suffix))return false
  return await withRequestDeadline(8_000,signal=>locks.request(pinnedKey+':physical-tender',{ifAvailable:true},held=>{
   if(!held||signal.aborted)return false
   return locks.request(pinnedKey,{ifAvailable:true},checkoutLock=>{
    if(!checkoutLock||signal.aborted||storage.getItem(pinnedKey)!==null||storage.getItem(tenderFlag+suffix)!=='1')return false
    storage.removeItem(tenderFlag+suffix)
    return storage.getItem(tenderFlag+suffix)===null
   })
  }))
 }catch{return false}
}

export function inspectEarlierRegisterReply(attempt:PinnedCheckout,reply:Reply){
 const {reference,receiptId}=attempt
 if(reply.status==='found'&&validRegisterReceipt(reply.receipt,reference)&&row(reply.receipt)&&
  uuid(reply.receipt.receiptId)&&(!receiptId||reply.receipt.receiptId===receiptId)){
  const value=reply.receipt
  return {status:'confirmed',receiptId:reply.receipt.receiptId,
   tokenSummary:reference.station==='tokens'?tokenReceiptSummary(value):undefined,
   barSummary:reference.station==='bar'?barReceiptSummary(value):undefined,
   merchSummary:reference.station==='merch'?merchReceiptSummary(value):undefined} as const
 }
 if(reply.status==='closed-unbooked'&&!receiptId&&row(reply.closure)&&reply.closure.status==='closed-unbooked'&&
  keys(reply.closure,['status','station','eventId','workplaceId','workSessionId','requestId'])){
  const actual=identity(reply.closure)
  if(actual&&sameOrder(reference,actual))return {status:'closed-unbooked'} as const
 }
 return {status:'unverified'} as const
}

export function prepareRegisterCheckout(scope:CheckoutScope,requestId:string,input:unknown):CheckoutIntent|null{
 const ref=identity({...scope,requestId})
 if(!ref||!row(input)||input.station!==ref.station||!Array.isArray(input.tiles))return null
 if(input.tiles.length<1||input.tiles.length>(ref.station==='tokens'?12:100))return null
 if(ref.station==='tokens'){
  if(!keys(input,['station','tariffRevision','receivedCents','tiles'])||
    !whole(input.tariffRevision,1,2147483647)||!whole(input.receivedCents,1,5_000_000))return null
  const lines:CashLine[]=[]
  for(const item of input.tiles){
   if(!row(item)||!keys(item,['amountCents','quantity'])||!whole(item.amountCents,1,500_000)||!whole(item.quantity,1,999))return null
   lines.push({amountCents:item.amountCents,quantity:item.quantity})
  }
  if(new Set(lines.map(x=>x.amountCents)).size!==lines.length)return null
  // The actual server must verify cash rounding and the configured full-voucher
  // price. The received amount is independent of the selected denomination sum.
  return {...ref,station:'tokens',tariffRevision:input.tariffRevision,receivedCents:input.receivedCents,
   tiles:lines.sort((a,b)=>a.amountCents-b.amountCents)}
 }
 if(ref.station==='merch'){
  if(!keys(input,['station','receivedCents','tiles'])||!whole(input.receivedCents,1,5_000_000))return null
  const lines:PricedProductLine[]=[]
  for(const item of input.tiles){
   if(!row(item)||!keys(item,['tileId','quantity','unitCents'])||!uuid(item.tileId)||
    !whole(item.quantity,1,1000)||!whole(item.unitCents,1,5_000_000))return null
   lines.push({tileId:item.tileId,quantity:item.quantity,unitCents:item.unitCents})
  }
  if(new Set(lines.map(x=>x.tileId)).size!==lines.length)return null
  return {...ref,station:'merch',receivedCents:input.receivedCents,tiles:lines.sort((a,b)=>a.tileId.localeCompare(b.tileId))}
 }
 const lines:PricedVoucherLine[]=[]
 for(const item of input.tiles){
  if(!row(item)||!keys(item,['tileId','quantity','unitVouchers'])||!uuid(item.tileId)||
   !whole(item.quantity,1,1000)||!whole(item.unitVouchers,1,9999))return null
  lines.push({tileId:item.tileId,quantity:item.quantity,unitVouchers:item.unitVouchers})
 }
 if(new Set(lines.map(x=>x.tileId)).size!==lines.length)return null
 lines.sort((a,b)=>a.tileId.localeCompare(b.tileId))
 const withCup=Object.hasOwn(input,'ecoCup'),cup=input.ecoCup
 if(withCup&&(!row(cup)||!keys(cup,['revision','returned'])||!whole(cup.revision,1,2_147_483_647)||!whole(cup.returned,0,1000)))return null
 if(!keys(input,['station','receivedHalfUnits','receivedHalfPieces','tiles',...(withCup?['ecoCup']:[])])||
  !whole(input.receivedHalfUnits,1,200_000)||!whole(input.receivedHalfPieces,0,input.receivedHalfUnits)||
  (input.receivedHalfUnits-input.receivedHalfPieces)%2!==0)return null
 return {...ref,station:'bar',receivedHalfUnits:input.receivedHalfUnits,receivedHalfPieces:input.receivedHalfPieces,tiles:lines,...(withCup?{ecoCup:cup as BarEcoMark}:{})}
}

export function registerSettlementItems(intent:CheckoutIntent){
 return intent.station==='bar'&&intent.ecoCup?{items:intent.tiles,ecoCup:intent.ecoCup}:intent.tiles
}

/** For manual handoffs only: never silently resubmit after an unknown outcome.
 * Store only the reference, not the tender, product choice, or customer data. */
export function createRegisterCheckoutHandoff({actorId,scope,storage,locks,transport,hasEarlierTender,acceptReceipt,randomId=()=>crypto.randomUUID(),timeout=8_000}:{
 actorId:string;scope:CheckoutScope;storage:RegisterStorage;locks?:RegisterLocks;transport:RegisterCheckoutTransport;hasEarlierTender?:()=>boolean;acceptReceipt?:(receipt:RegisterReceipt)=>boolean;randomId?:()=>string;timeout?:number;
}){
 const context={...scope}
 const key=registerPendingKey(actorId,context)
 if(!whole(timeout,1,30_000))throw Error('Invalid register timeout')
 let busy=false
 const pinned=():PinnedCheckout|null=>{
  const raw=storage.getItem(key)
  if(raw===null)return null
  return parsePinnedCheckout(actorId,key,raw)
 }
 const persist=(pending:PinnedCheckout)=>{
  const raw=JSON.stringify(pending)
  storage.setItem(key,raw)
  if(storage.getItem(key)!==raw)throw Error('Register reference could not be verified in storage')
 }
 let tenderRelease:(()=>void)|null=null
 let tenderStarting=false
 const tenderLock=key+':physical-tender'
 const tenderMarker=key.replace(/^upt-register-intent-v1:/,'upt-register-tender-v1:')
 const tenderMarked=()=>storage.getItem(tenderMarker)!==null
 const clearSettledOrder=()=>{
  // Keep the order reference if the tender marker could not be cleared.
  storage.removeItem(tenderMarker)
  if(tenderMarked())return false
  storage.removeItem(key)
  return storage.getItem(key)===null
 }

 // A physical handoff spans separate clicks. This lock only coordinates tabs
 // for the same signed browser desk; the server still validates every checkout.
 const endTender=()=>tenderRelease?.()
 function beginTender(signal:AbortSignal):Promise<boolean>{
  if(!locks||tenderStarting||tenderRelease||signal.aborted)return Promise.resolve(false)
  tenderStarting=true
  return new Promise(resolve=>{
   let settled=false
   const finish=(acquired:boolean)=>{
    if(settled)return
    settled=true
    tenderStarting=false
    clearTimeout(deadline)
    signal.removeEventListener('abort',cancel)
    resolve(acquired)
   }
   const cancel=()=>finish(false)
   const deadline=setTimeout(cancel,timeout)
   signal.addEventListener('abort',cancel,{once:true})
   // A late browser reply cannot reopen tender once the operator was told
   // it was unavailable. The deadline covers acquiring, not holding, the lock.
   void Promise.resolve().then(()=>settled?undefined:locks.request(tenderLock,{ifAvailable:true},async held=>{
    if(settled||!held||signal.aborted||pinned()||tenderMarked()||hasEarlierTender?.())return
    await new Promise<void>(release=>{
     const done=()=>{
      signal.removeEventListener('abort',done)
      if(tenderRelease===done)tenderRelease=null
      release()
     }
     tenderRelease=done
     signal.addEventListener('abort',done,{once:true})
     finish(true)
    })
   })).catch(()=>{}).finally(cancel)
  })
 }
 // Persist only the fact that the employee could now receive money or
 // vouchers, never the order, amount or customer data. Browser termination
 // releases the lock, not this marker.
 function markTender():boolean{
  try{
   if(!tenderRelease||pinned()||tenderMarked()||hasEarlierTender?.())return false
   storage.setItem(tenderMarker,'1')
   return storage.getItem(tenderMarker)==='1'
  }catch{return false}
 }
 function releaseLiveTender():boolean{
  if(!tenderRelease)return true
  try{
   if(pinned())return false
   storage.removeItem(tenderMarker)
   return !tenderMarked()
  }catch{return false}
  finally{endTender()}
 }
 // Limit only the wait for the browser to answer the lock request. An
 // admitted operation keeps the lock until its own bounded I/O settles.
 function withAvailableLock<T>(name:string,unavailable:T,operation:(held:Lock|null)=>T|Promise<T>):Promise<T>{
  if(!locks)return Promise.resolve(unavailable)
  const manager=locks
  return new Promise<T>(resolve=>{
   let expired=false
   const deadline=setTimeout(()=>{expired=true;resolve(unavailable)},timeout)
   void Promise.resolve().then(()=>manager.request(name,{ifAvailable:true},held=>{
    if(expired)return unavailable
    clearTimeout(deadline)
    return operation(held)
   })).then(resolve,()=>resolve(unavailable)).finally(()=>clearTimeout(deadline))
  })
 }
 function resolveInterruptedTender(returned:boolean):Promise<boolean>{
  if(returned!==true||!locks||tenderStarting||tenderRelease)return Promise.resolve(false)
  return withAvailableLock(tenderLock,false,held=>{
   if(!held||pinned())return false
   const marker=storage.getItem(tenderMarker)
   if(marker===null)return true
   if(marker!=='1')return false
   storage.removeItem(tenderMarker)
   return !tenderMarked()
  })
 }
 async function locked(operation:()=>Promise<RegisterCheckoutResult>):Promise<RegisterCheckoutResult>{
  if(!locks)return passive('unavailable')
  if(busy)return passive('busy')
  busy=true
  try{return await withAvailableLock(key,passive('unavailable'),held=>held?operation():passive('busy'))}
  finally{busy=false}
 }
 async function bounded(operation:(signal:AbortSignal)=>Promise<Reply>):Promise<Reply|null>{
  const controller=new AbortController()
  let timer:ReturnType<typeof setTimeout>|undefined
  try{
   return await Promise.race([operation(controller.signal),new Promise<null>(resolve=>{
    timer=setTimeout(()=>{resolve(null);controller.abort()},timeout)
   })])
  }catch{return null}
  finally{clearTimeout(timer)}
 }
 function confirm(reply:Reply|null,pending:PinnedCheckout,check?:(receipt:RegisterReceipt)=>boolean):RegisterCheckoutResult{
  if(reply?.status==='closed-unbooked'){
   if(pending.receiptId||!row(reply.closure)||reply.closure.status!=='closed-unbooked'||
    !keys(reply.closure,['status','station','eventId','workplaceId','workSessionId','requestId']))return passive('unverified')
   const actual=identity(reply.closure)
   if(!actual||!sameOrder(actual,pending.reference))return passive('unverified')
   return {status:'closed-unbooked',reference:actual}
  }
  if(reply?.status!=='found'||!row(reply.receipt)||!uuid(reply.receipt.receiptId))return passive('unverified')
  const actual=identity(reply.receipt)
  if(!actual||!sameOrder(actual,pending.reference)||(pending.receiptId&&reply.receipt.receiptId!==pending.receiptId))return passive('unverified')
  const barSummary=actual.station==='bar'?barReceiptSummary(reply.receipt):undefined
  const tokenSummary=actual.station==='tokens'?tokenReceiptSummary(reply.receipt):undefined
  const merchSummary=actual.station==='merch'?merchReceiptSummary(reply.receipt):undefined
  const receipt={...actual,receiptId:reply.receipt.receiptId,...(barSummary?{barSummary}:{}),
   ...(tokenSummary?{tokenSummary}:{}),...(merchSummary?{merchSummary}:{})}
  // Never pin a receipt the active register cannot use to finish the order.
  if((acceptReceipt&&!acceptReceipt(receipt))||(check&&!check(receipt)))return passive('unverified')
  try{persist({...pending,receiptId:receipt.receiptId})}catch{/* Keep the original write-ahead reference. */}
  return {status:'confirmed',receipt}
 }
 return {
  beginTender,endTender,markTender,releaseLiveTender,resolveInterruptedTender,hasTender:()=>tenderRelease!==null,
  submit(input:unknown,manualConfirmation:boolean):Promise<RegisterCheckoutResult>{
   return locked(async()=>{
    if(manualConfirmation!==true)return passive('bad_input')
    if(pinned())return passive('pending')
    const intent=prepareRegisterCheckout(context,randomId(),input)
    if(!intent)return passive('bad_input')
    const reference=identity(intent)
    if(!reference)return passive('bad_input')
    const pending:PinnedCheckout={v:1,reference,receiptId:null}
    persist(pending) // If storage fails, no network mutation can follow.
    return confirm(await bounded(signal=>transport.checkout(intent,signal)),pending)
   })
  },
  recover():Promise<RegisterCheckoutResult>{
   return locked(async()=>{
    const pending=pinned()
    if(!pending)return passive(!tenderMarked()?'empty':storage.getItem(tenderMarker)==='1'?'tender-recovery':'unavailable')
    const result=confirm(await bounded(signal=>transport.receipt(pending.reference,signal)),pending)
    // A previous attempt remains pinned. Only the signed transport supports
    // asking the server for an authoritative, explicit closure in a new shift.
    return result.status==='unverified'&&pending.reference.workSessionId!==context.workSessionId
     ?passive(!pending.receiptId&&transport.closePreviousUnbooked&&transport.closeUnbooked?'previous-session-closeable':'previous-session'):result
   })
  },
  closeUnbooked(tenderClear:boolean):Promise<RegisterCheckoutResult>{
   return locked(async()=>{
    const close=transport.closeUnbooked
    if(tenderClear!==true||!close)return passive('bad_input')
    const pending=pinned()
    if(!pending)return passive('empty')
    if(pending.receiptId||(pending.reference.workSessionId!==context.workSessionId&&!transport.closePreviousUnbooked))return passive('pending')
    // Closing must be an explicit, serialized server decision. No retries
    // and no removal based on an absent receipt or an uncertain response.
    return confirm(await bounded(signal=>close(pending.reference,true,signal)),pending)
   })
  },
  dismissClosedUnbooked():Promise<boolean>{
   return locked(async()=>{
    const pending=pinned()
    if(!pending||pending.receiptId)return passive('pending')
    const result=confirm(await bounded(signal=>transport.receipt(pending.reference,signal)),pending)
    if(result.status!=='closed-unbooked')return passive('unverified')
    return clearSettledOrder()?result:passive('unavailable')
   }).then(result=>result.status==='closed-unbooked')
  },
  dismiss(verifiedReceiptId:string,validReceipt?:(receipt:RegisterReceipt)=>boolean):Promise<boolean>{
   return locked(async()=>{
    const pending=pinned()
    if(!pending||!uuid(verifiedReceiptId)||(pending.receiptId&&pending.receiptId!==verifiedReceiptId))return passive('pending')
    const result=confirm(await bounded(signal=>transport.receipt(pending.reference,signal)),pending,
     receipt=>receipt.receiptId===verifiedReceiptId&&(!validReceipt||validReceipt(receipt)))
    if(result.status!=='confirmed')return passive('unverified')
    return clearSettledOrder()?result:passive('unavailable')
   }).then(result=>result.status==='confirmed')
  },
 }
}
