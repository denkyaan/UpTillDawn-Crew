'use client'

import {useEffect,useRef,useState} from 'react'
import {withRequestDeadline} from '../../lib/request-deadline'
import {readOperatorCatalogue,type OperatorCatalogue} from '../../lib/venue/operator-register-catalogue'
import {scanEarlierUnsubmittedTenders,createRegisterCheckoutHandoff,type CheckoutScope,type RegisterCheckoutTransport,type RegisterReceipt,type RegisterOrder} from '../../lib/venue/register-checkout-intent'

export type StaffRegisterProps<S extends CheckoutScope['station']>={actorId:string;scope:CheckoutScope&{station:S};
 loadCatalogue:(scope:CheckoutScope&{station:S},signal:AbortSignal)=>Promise<unknown>;transport:RegisterCheckoutTransport}
type Catalogue<S extends CheckoutScope['station']>=Extract<OperatorCatalogue,{station:S}>
type State<S extends CheckoutScope['station']>={kind:'checking'|'unavailable'|'uncertain'|'previous-session'|'previous-session-closeable'|'tender-recovery'}|{kind:'closed-unbooked';workSessionId:string}|
 {kind:'ready';catalogue:Catalogue<S>}|{kind:'confirmed';receipt:RegisterReceipt}

/** The host must mount with an immutable signed actor and scope. No server API is exposed here. */
export function useStaffRegister<S extends CheckoutScope['station']>({actorId,scope,loadCatalogue,transport}:StaffRegisterProps<S>,validReceipt:(receipt:RegisterReceipt)=>boolean){
 const [state,setState]=useState<State<S>>({kind:'checking'})
 const [busy,setBusy]=useState(false)
 const handoff=useRef<ReturnType<typeof createRegisterCheckoutHandoff>|null>(null)
 const active=useRef<AbortController|null>(null)
 const running=useRef(false)

 async function readCatalogue(signal:AbortSignal):Promise<Catalogue<S>|null>{
  try{
   const data=await withRequestDeadline(8000,request=>loadCatalogue(scope,request),signal)
   const catalogue=readOperatorCatalogue(scope,data)
   return !signal.aborted&&catalogue?.station===scope.station?catalogue as Catalogue<S>:null
  }catch{return null}
 }

 async function load(signal:AbortSignal){
  const catalogue=await readCatalogue(signal)
  if(!signal.aborted)setState(catalogue?{kind:'ready',catalogue}:{kind:'unavailable'})
 }

 function obtainHandoff(){
  if(handoff.current)return handoff.current
  try{
   const storage=window.localStorage
   handoff.current=createRegisterCheckoutHandoff({
    actorId,scope,transport,storage,locks:navigator.locks,acceptReceipt:validReceipt,
    hasEarlierTender:()=>{
     const scan=scanEarlierUnsubmittedTenders(actorId,{active:scope,eventIds:[scope.eventId]},storage)
     return scan.incomplete||scan.items.length>0
    },
   })
   return handoff.current
  }catch{return null}
 }

 async function check(signal:AbortSignal){
  if(signal.aborted)return
  // Storage may have been unavailable at mount. An explicit retry should
  // restore this same register without leaving it or replaying a sale.
  const operations=obtainHandoff()
  if(!operations){setState({kind:'unavailable'});return}
  const result=await operations.recover()
  if(signal.aborted)return
  if(result.status==='empty')await load(signal)
  else if(result.status==='closed-unbooked')setState({kind:'closed-unbooked',workSessionId:result.reference.workSessionId})
  else if(result.status==='confirmed'&&validReceipt(result.receipt))setState({kind:'confirmed',receipt:result.receipt})
  else setState({kind:result.status==='previous-session'||result.status==='previous-session-closeable'||result.status==='unavailable'||result.status==='tender-recovery'?result.status:'uncertain'})
 }

 useEffect(()=>{
  const controller=new AbortController()
  active.current=controller
  // Let React finish the effect before reporting a synchronous storage failure.
  void Promise.resolve().then(()=>check(controller.signal))
  return ()=>{controller.abort();active.current=null;handoff.current=null}
  // The host mounts by an immutable authenticated scope. Adapters are bound
  // once and must be replaced with that scope, not swapped mid-transaction.
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[])

 async function run<T>(task:(signal:AbortSignal)=>Promise<T>){
  const signal=active.current?.signal
  if(!signal||signal.aborted||running.current)return
  running.current=true
  setBusy(true)
  try{return await task(signal)}
  finally{running.current=false;if(!signal.aborted)setBusy(false)}
 }

 // Validate before asking the operator to collect tender. Never creates
 // a checkout intent or stores basket data; only the local interruption guard.
 async function verifyCatalogue(matches:(latest:Catalogue<S>)=>boolean){
  if(state.kind!=='ready')return 'unavailable'
  return (await run(async signal=>{
   const operations=handoff.current
   if(!operations||!await operations.beginTender(signal))return 'unavailable'
   let verified=false
   try{
    const latest=await readCatalogue(signal)
    if(!latest||signal.aborted)return 'unavailable'
    if(matches(latest)){verified=operations.markTender();return verified?'matching':'unavailable'}
    setState({kind:'ready',catalogue:latest})
    return 'changed'
   }finally{if(!verified)operations.endTender()}
  }))??'unavailable'
 }

 async function submit(order:RegisterOrder){
  if(state.kind!=='ready'||!handoff.current?.hasTender()||running.current||!active.current)return false
  let confirmed=false
  await run(async signal=>{
   const operations=handoff.current
   const result=await operations?.submit(order,true).finally(()=>operations.endTender())
   if(signal.aborted)return
   if(result?.status==='confirmed'&&validReceipt(result.receipt)){confirmed=true;setState({kind:'confirmed',receipt:result.receipt})}
   else if(result?.status==='closed-unbooked')setState({kind:'closed-unbooked',workSessionId:result.reference.workSessionId})
   else if(result?.status==='bad_input'||result?.status==='unavailable')await check(signal)
   else setState({kind:'uncertain'})
  })
  return confirmed
 }

 function closeUnbooked(tenderClear:boolean){
  if((state.kind!=='uncertain'&&state.kind!=='previous-session-closeable')||!transport.closeUnbooked||tenderClear!==true)return
  return run(async signal=>{
   const result=await handoff.current?.closeUnbooked(tenderClear)
   if(signal.aborted)return
   if(result?.status==='confirmed'&&validReceipt(result.receipt))setState({kind:'confirmed',receipt:result.receipt})
   else if(result?.status==='closed-unbooked')setState({kind:'closed-unbooked',workSessionId:result.reference.workSessionId})
   else setState({kind:state.kind})
  })
 }
 function next(){
  if(state.kind!=='confirmed'&&state.kind!=='closed-unbooked')return
  return run(async signal=>{
   const released=state.kind==='closed-unbooked'?await handoff.current?.dismissClosedUnbooked():
    await handoff.current?.dismiss(state.receipt.receiptId,validReceipt)
   if(signal.aborted)return
   if(released){setState({kind:'checking'});await load(signal)}
   else setState({kind:(state.kind==='closed-unbooked'?state.workSessionId:state.receipt.workSessionId)===scope.workSessionId?'uncertain':'previous-session'})
  })
 }
 function releaseTender(){
  if(handoff.current?.releaseLiveTender()===false)void run(check)
 }
 function resolveInterruptedTender(returned:boolean){
  if(state.kind!=='tender-recovery')return Promise.resolve(false)
  return run(async signal=>{
   const resolved=await handoff.current?.resolveInterruptedTender(returned)
   if(!resolved||signal.aborted)return false
   setState({kind:'checking'})
   await check(signal)
   return true
  })
 }
 return {state,busy,retry:()=>run(check),verifyCatalogue,releaseTender,resolveInterruptedTender,submit,next,closeUnbooked:transport.closeUnbooked?closeUnbooked:undefined}

}
