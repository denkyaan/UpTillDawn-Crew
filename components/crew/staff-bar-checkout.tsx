'use client'

import {useEffect,useRef,useState} from 'react'
import {PaperBarRegister,type BarOrder} from './paper-bar-register'
import {voucherHandout} from '../../lib/venue/voucher-handout'
import {readOperatorCatalogue,type OperatorCatalogue} from '../../lib/venue/operator-register-catalogue'
import {createRegisterCheckoutHandoff,type CheckoutScope,type RegisterCheckoutTransport,type RegisterReceipt} from '../../lib/venue/register-checkout-intent'

type BarScope=CheckoutScope&{station:'bar'}
type BarCatalogue=Extract<OperatorCatalogue,{station:'bar'}>
type Props={actorId:string;scope:BarScope;locale:keyof typeof copy;
 loadCatalogue:(scope:BarScope,signal:AbortSignal)=>Promise<unknown>;transport:RegisterCheckoutTransport}
type State={kind:'checking'|'unavailable'|'uncertain'}|{kind:'ready';catalogue:BarCatalogue}|{kind:'confirmed';receipt:RegisterReceipt}
const copy={
 nl:['Kassa Drank','Kassa controleren…','De kassa van deze werkplek kon niet worden bevestigd.','De vorige afrekening is niet bevestigd. Controleer het ontvangstbewijs; reken niet opnieuw af.','Opnieuw controleren','Ontvangst geboekt','Ontvangstbewijs','Volgende bestelling','Totaal ontvangen'],
 en:['Drinks register','Checking register…','This workplace register could not be confirmed.','The previous checkout is unconfirmed. Check the receipt; do not check out again.','Check again','Checkout recorded','Receipt','Next order','Total received'],
 fr:['Caisse boissons','Vérification de la caisse…','La caisse de ce poste n’a pas pu être confirmée.','L’encaissement précédent n’est pas confirmé. Vérifiez le reçu sans encaisser à nouveau.','Vérifier à nouveau','Encaissement enregistré','Reçu','Commande suivante','Total reçu'],
 de:['Getränkekasse','Kasse wird geprüft…','Die Kasse dieses Arbeitsplatzes konnte nicht bestätigt werden.','Die vorige Buchung ist unbestätigt. Prüfe den Beleg, ohne erneut abzurechnen.','Erneut prüfen','Buchung erfasst','Beleg','Nächste Bestellung','Insgesamt erhalten'],
} as const

/** Shared operator view. An authorized host must supply exact signed scope
 * and its own transport; this module exposes no server or payment operation. */
export function StaffBarCheckout(props:Props){
 const {scope,actorId}=props
 return <BarSession key={[actorId,scope.eventId,scope.workplaceId,scope.workSessionId].join(':')} {...props}/>
}

function BarSession({actorId,scope,locale,loadCatalogue,transport}:Props){
 const [state,setState]=useState<State>({kind:'checking'})
 const [busy,setBusy]=useState(false)
 const handoff=useRef<ReturnType<typeof createRegisterCheckoutHandoff>|null>(null)
 const active=useRef<AbortController|null>(null)
 const running=useRef(false)
 const [title,checking,unavailable,uncertain,retry,recorded,receiptLabel,next,totalLabel]=copy[locale]

 async function load(signal:AbortSignal){
  const request=new AbortController()
  const cancel=()=>request.abort()
  signal.addEventListener('abort',cancel,{once:true})
  let timer:ReturnType<typeof setTimeout>|undefined
  try{
   const data=await Promise.race([loadCatalogue(scope,request.signal),new Promise<null>(resolve=>{
    timer=setTimeout(()=>{resolve(null);cancel()},8000)
   })])
   const catalogue=readOperatorCatalogue(scope,data)
   if(!signal.aborted)setState(catalogue?.station==='bar'?{kind:'ready',catalogue}:{kind:'unavailable'})
  }catch{if(!signal.aborted)setState({kind:'unavailable'})}
  finally{clearTimeout(timer);signal.removeEventListener('abort',cancel)}
 }

 async function check(signal:AbortSignal){
  if(!handoff.current){setState({kind:'unavailable'});return}
  const result=await handoff.current.recover()
  if(signal.aborted)return
  if(result.status==='empty')await load(signal)
  else if(result.status==='confirmed'&&result.receipt.barSummary)setState({kind:'confirmed',receipt:result.receipt})
  else setState({kind:result.status==='unavailable'?'unavailable':'uncertain'})
 }

 useEffect(()=>{
  const controller=new AbortController()
  active.current=controller
  try{handoff.current=createRegisterCheckoutHandoff({actorId,scope,transport,storage:window.localStorage,locks:navigator.locks})}
  catch{handoff.current=null}
  void check(controller.signal)
  return ()=>{controller.abort();active.current=null;handoff.current=null}
  // The host mounts by an immutable authenticated scope. Adapters are bound
  // once and must be replaced with that scope, not swapped mid-transaction.
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[])

 async function run(task:(signal:AbortSignal)=>Promise<void>){
  const signal=active.current?.signal
  if(!signal||signal.aborted||running.current)return
  running.current=true
  setBusy(true)
  try{await task(signal)}
  finally{running.current=false;if(!signal.aborted)setBusy(false)}
 }

 async function submit(order:BarOrder){
  if(state.kind!=='ready'||!handoff.current||running.current||!active.current)return false
  let confirmed=false
  await run(async signal=>{
   const result=await handoff.current?.submit({
    station:'bar',receivedHalfUnits:2*order.collected,receivedHalfPieces:order.receivedHalfPieces,
    tiles:order.lines.map(line=>({tileId:line.productId,quantity:line.quantity})),
   },true)
   if(signal.aborted)return
   if(result?.status==='confirmed'&&result.receipt.barSummary){confirmed=true;setState({kind:'confirmed',receipt:result.receipt})}
   else setState({kind:result?.status==='unavailable'?'unavailable':'uncertain'})
  })
  return confirmed
 }

 return <section aria-label={title} aria-busy={busy} className="space-y-3">
  <h2 className="text-xl font-black">{title}</h2>
  {state.kind==='checking'&&<p role="status">{checking}</p>}
  {(state.kind==='unavailable'||state.kind==='uncertain')&&<><p role="alert">{state.kind==='unavailable'?unavailable:uncertain}</p>
   <button type="button" disabled={busy} onClick={()=>void run(check)}>{retry}</button></>}
  {state.kind==='ready'&&<PaperBarRegister locale={locale} voucherPolicy={state.catalogue.tariff}
   products={state.catalogue.tiles.map(tile=>({id:tile.id,name:tile.name,color:tile.color??undefined,menu:tile.menu,vouchers:tile.price,available:tile.available}))}
   recordOrder={submit}/>}
  {state.kind==='confirmed'&&<><p role="status">{recorded}</p>
   <p>{receiptLabel}: <output data-staff-bar-receipt>{state.receipt.receiptId}</output></p>
   {state.receipt.barSummary&&<>
    <ul data-staff-bar-lines>{state.receipt.barSummary.lines.map(line=><li key={line.tileId}>{line.quantity}× {line.label}</li>)}</ul>
    <p>{totalLabel}: <output data-staff-bar-total>{voucherHandout(locale,state.receipt.barSummary.receivedHalfUnits/2)}</output></p>
   </>}
   <button type="button" disabled={busy} onClick={()=>void run(async signal=>{
    const released=await handoff.current?.dismiss(state.receipt.receiptId)
    if(signal.aborted)return
    if(released){setState({kind:'checking'});await load(signal)}
    else setState({kind:'uncertain'})
   })}>{next}</button></>}
 </section>
}
