import {withRequestDeadline} from '../request-deadline.ts'
import {postgresJsonTimestamp} from '../postgres-json-timestamp.ts'
import {readStaffRegisterShift} from './staff-register-shift.ts'
import {readStrictJson} from '../strict-json-body.ts'
import {readOperatorPhoto,type OperatorPhotoScope} from './staff-register-photo.ts'
import {readOperatorCatalogue} from './operator-register-catalogue.ts'
import {prepareRegisterCheckout,validRegisterReceipt, type CheckoutIntent, type CheckoutReference, type CheckoutScope} from './register-checkout-intent.ts'

/** In-process boundary for a signed operator backend. It does not expose a
 * route, grant execution, or connect to a provider. The host must authenticate
 * the actor before returning a capability; SQL still enforces the exact scope. */
export type StaffRegisterBackend={
 discover:()=>Promise<unknown>
 catalogue:(scope:CheckoutScope)=>Promise<unknown>
 photo?:(scope:OperatorPhotoScope)=>Promise<unknown>
 shiftSummary?:(scope:CheckoutScope)=>Promise<unknown>
 checkout:(intent:CheckoutIntent)=>Promise<unknown>
 receipt:(ref:CheckoutReference)=>Promise<unknown>
 closeUnbooked?:(ref:CheckoutReference,tenderClear:true)=>Promise<unknown>
}
export type StaffRegisterAuthority=(request:Request,signal:AbortSignal)=>Promise<StaffRegisterBackend|null>

const scopeKeys=['station','eventId','workplaceId','workSessionId'] as const
const referenceKeys=[...scopeKeys,'requestId'] as const
const orderKeys={
 tokens:['tariffRevision','receivedCents','tiles'],
 bar:['receivedHalfUnits','receivedHalfPieces','tiles'],
 merch:['receivedCents','tiles'],
} as const
const tokenReceiptFields=['tariffRevision','vouchersPerStrip','strips','looseVouchers']
const barReceiptFields=['receivedHalfPieces','cupEligible','cupReturned','cupUnitHalfUnits']
const receiptKeys=[...referenceKeys,'receiptId','lines','recordedAt','originalCents','cashCents','issuedVouchers',
 'redeemedHalfUnits',...barReceiptFields,...tokenReceiptFields]
const commands={
 'active-register':'GET','shift-summary':'GET','tile-photo':'GET',catalogue:'GET',receipt:'GET',checkout:'POST','close-unbooked':'POST',
} as const
const uuid=(value:unknown):value is string=>typeof value==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value)
const record=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value)
const exact=(value:Record<string,unknown>,keys:readonly string[])=>keys.length===Object.keys(value).length&&keys.every(k=>Object.hasOwn(value,k))
const pick=(value:Record<string,unknown>,keys:readonly string[])=>Object.fromEntries(keys.filter(k=>Object.hasOwn(value,k)).map(k=>[k,value[k]]))
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{
 'Cache-Control':'private, no-store', 'X-Content-Type-Options':'nosniff',
}})
const failure=(status:number)=>json({status:'unavailable'},status)
function readScope(input:unknown):CheckoutScope|null{
 if(!record(input))return null
 const {station,eventId,workplaceId,workSessionId}=input
 if((station!=='tokens'&&station!=='bar'&&station!=='merch')||!uuid(eventId)||!uuid(workplaceId)||!uuid(workSessionId))return null
 return {station,eventId,workplaceId,workSessionId}
}
function readReference(input:unknown):CheckoutReference|null{
 if(!record(input))return null
 const scope=readScope(input)
 return scope&&uuid(input.requestId)?{...scope,requestId:input.requestId}:null
}
function readQuery(query:URLSearchParams,keys:readonly string[]){
 if(query.size!==keys.length||keys.some(k=>query.getAll(k).length!==1))return null
 return Object.fromEntries(query.entries())
}
function replyFor(result:unknown,ref:CheckoutReference,operation:'receipt'|'checkout'|'close-unbooked'){
 if(!record(result))return failure(503)
 if(result.status==='absent'&&operation==='receipt'&&exact(result,['status']))return json({status:'absent'})
 if(result.status==='found'&&exact(result,['status','receipt'])&&record(result.receipt)&&validRegisterReceipt(result.receipt,ref)){
  const receipt=pick(result.receipt,receiptKeys)
  // The SQL receipt uses station-specific evidence, omitting inapplicable
  // fields. Never present a mixed receipt as the verified result for this desk.
  if((ref.station!=='tokens'&&tokenReceiptFields.some(field=>Object.hasOwn(receipt,field)))||
   (ref.station!=='bar'&&barReceiptFields.some(field=>Object.hasOwn(receipt,field))))return failure(503)
  if(Object.hasOwn(receipt,'recordedAt')&&!postgresJsonTimestamp(receipt.recordedAt))return failure(503)
  // Besides the validated lines, the public DTO contains only scalar fields.
  if(Object.entries(receipt).some(([field,value])=>field!=='lines'&&
     ((referenceKeys as readonly string[]).includes(field)||['receiptId','recordedAt'].includes(field)
      ?typeof value!=='string':typeof value!=='number'||!Number.isSafeInteger(value))))return failure(503)
  return json({status:'found',receipt})
 }
 if(result.status==='closed-unbooked'&&exact(result,['status','closure'])&&record(result.closure)&&
    exact(result.closure,['status',...referenceKeys])&&result.closure.status==='closed-unbooked'){
  const closure=result.closure
  if(referenceKeys.every(k=>closure[k]===ref[k]))return json({status:'closed-unbooked',closure})
 }
 // A failed/malformed/mismatched response is not proof of no sale. No
 // automatic retry, clearing of pending proof, or raw database error.
 return failure(503)
}

export function staffRegisterRequest({origin,prefix,authorize}:{origin:string;prefix:string;authorize:StaffRegisterAuthority}){
 if(new URL(origin).origin!==origin||!(prefix===''||/^\/api\/[a-z0-9/-]+[a-z0-9-]$/.test(prefix)))throw Error('Invalid register host')
 return async (request:Request):Promise<Response>=>{
  const url=new URL(request.url)
  const name=url.pathname.slice(prefix.length+1)
  if(url.origin!==origin||url.pathname!==prefix+'/'+name||!Object.hasOwn(commands,name))return failure(404)
  const operation=name as keyof typeof commands
  if(request.method!==commands[operation])return failure(405)
  const source=request.headers.get('origin'),site=request.headers.get('sec-fetch-site')
  if((source!==null&&source!==origin)||(site!==null&&site!=='same-origin'&&site!=='none')||
     (request.method==='POST'&&source!==origin))return failure(403)
  return withRequestDeadline(7000,async signal=>{
   const db=await authorize(request,signal)
   signal.throwIfAborted()
   if(!db)return failure(401)
   if(operation==='active-register'){
    if(url.searchParams.size)return failure(400)
    const result=await db.discover()
    if(result===null)return json(null)
    const scope=readScope(result)
    return scope&&record(result)&&exact(result,scopeKeys)?json(scope):failure(503)
   }
   if(operation==='shift-summary'){
    const scope=readScope(readQuery(url.searchParams,scopeKeys))
    if(!scope)return failure(400)
    if(!db.shiftSummary)return failure(404)
    const totals=readStaffRegisterShift(scope,await db.shiftSummary(scope))
    return totals?json(totals):failure(503)
   }
   if(operation==='tile-photo'){
    const input=readQuery(url.searchParams,[...scopeKeys,'tileId'])
    const scope=readScope(input)
    if(!scope||scope.station==='tokens'||!uuid(input?.tileId))return failure(400)
    if(!db.photo)return failure(404)
    const photoScope={...scope,tileId:input.tileId}
    const raw=await db.photo(photoScope)
    if(raw===null)return failure(404)
    const bytes=readOperatorPhoto(photoScope,raw)
    return bytes?new Response(bytes,{headers:{
     'Content-Type':'image/jpeg','Cache-Control':'private, no-store',
     'X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin',
    }}):failure(503)
   }
   if(operation==='catalogue'){
    const scope=readScope(readQuery(url.searchParams,scopeKeys))
    if(!scope)return failure(400)
    const catalogue=readOperatorCatalogue(scope,await db.catalogue(scope))
    return catalogue?json(catalogue):failure(503)
   }
   if(operation==='receipt'){
    const ref=readReference(readQuery(url.searchParams,referenceKeys))
    return ref?replyFor(await db.receipt(ref),ref,'receipt'):failure(400)
   }
   if(url.searchParams.size||request.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')return failure(400)
   let body:unknown
   try{body=await readStrictJson(request,operation==='checkout'?16_000:2_000,{signal,timeoutMs:3000})}
   catch(error){return failure(error instanceof Error&&error.message==='too_large'?413:
    error instanceof Error&&error.message==='invalid_json'?400:503)}
   signal.throwIfAborted()
   if(!record(body))return failure(400)
   if(operation==='close-unbooked'){
    const ref=readReference(body.ref)
    if(!exact(body,['ref','tenderClear'])||body.tenderClear!==true||
       !record(body.ref)||!exact(body.ref,referenceKeys)||!ref)return failure(400)
    return db.closeUnbooked?replyFor(await db.closeUnbooked(ref,true),ref,operation):failure(404)
   }
   const ref=readReference(body)
   if(!ref)return failure(400)
   const fields=[...orderKeys[ref.station],...(ref.station==='bar'&&Object.hasOwn(body,'ecoCup')?['ecoCup']:[])]
   if(!exact(body,[...referenceKeys,...fields]))return failure(400)
   const intent=prepareRegisterCheckout(ref,ref.requestId,{station:ref.station,...pick(body,fields)})
   return intent?replyFor(await db.checkout(intent),ref,operation):failure(400)
  },request.signal).catch(()=>failure(503))
 }
}
