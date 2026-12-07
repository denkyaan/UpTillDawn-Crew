'use client'

import {useEffect,useRef,useState} from 'react'
import {readOperatorCatalogue,type OperatorCatalogue} from '../../lib/venue/operator-register-catalogue'
import {createRegisterCheckoutHandoff,type CheckoutScope,type RegisterCheckoutTransport,type RegisterReceipt,type RegisterOrder} from '../../lib/venue/register-checkout-intent'

export type StaffRegisterProps<S extends CheckoutScope['station']>={actorId:string;scope:CheckoutScope&{station:S};
 loadCatalogue:(scope:CheckoutScope&{station:S},signal:AbortSignal)=>Promise<unknown>;transport:RegisterCheckoutTransport}
type State<S extends CheckoutScope['station']>={kind:'checking'|'unavailable'|'uncertain'|'previous-session'}|{kind:'closed-unbooked';workSessionId:string}|
 {kind:'ready';catalogue:Extract<OperatorCatalogue,{station:S}>}|{kind:'confirmed';receipt:RegisterReceipt}

/** The host must mount with an immutable signed actor and scope. No server API is exposed here. */
export function useStaffRegister<S extends CheckoutScope['station']>({actorId,scope,loadCatalogue,transport}:StaffRegisterProps<S>,validReceipt:(receipt:RegisterReceipt)=>boolean){
 const [state,setState]=useState<State<S>>({kind:'checking'})
 const [busy,setBusy]=useState(false)
 const handoff=useRef<ReturnType<typeof createRegisterCheckoutHandoff>|null>(null)
 const active=useRef<AbortController|null>(null)
 const running=useRef(false)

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
   if(!signal.aborted)setState(catalogue?.station===scope.station?{kind:'ready',catalogue:catalogue as Extract<OperatorCatalogue,{station:S}>}:{kind:'unavailable'})
  }catch{if(!signal.aborted)setState({kind:'unavailable'})}
  finally{clearTimeout(timer);signal.removeEventListener('abort',cancel)}
 }

 async function check(signal:AbortSignal){
  if(!handoff.current){setState({kind:'unavailable'});return}
  const result=await handoff.current.recover()
  if(signal.aborted)return
  if(result.status==='empty')await load(signal)
  else if(result.status==='closed-unbooked')setState({kind:'closed-unbooked',workSessionId:result.reference.workSessionId})
  else if(result.status==='confirmed'&&validReceipt(result.receipt))setState({kind:'confirmed',receipt:result.receipt})
  else setState({kind:result.status==='previous-session'?'previous-session':result.status==='unavailable'?'unavailable':'uncertain'})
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

 async function submit(order:RegisterOrder){
  if(state.kind!=='ready'||!handoff.current||running.current||!active.current)return false
  let confirmed=false
  await run(async signal=>{
   const result=await handoff.current?.submit(order,true)
   if(signal.aborted)return
   if(result?.status==='confirmed'&&validReceipt(result.receipt)){confirmed=true;setState({kind:'confirmed',receipt:result.receipt})}
   else if(result?.status==='closed-unbooked')setState({kind:'closed-unbooked',workSessionId:result.reference.workSessionId})
   else setState({kind:result?.status==='unavailable'?'unavailable':'uncertain'})
  })
  return confirmed
 }

 function closeUnbooked(tenderClear:boolean){
  if(state.kind!=='uncertain'||!transport.closeUnbooked||tenderClear!==true)return
  return run(async signal=>{
   const result=await handoff.current?.closeUnbooked(tenderClear)
   if(signal.aborted)return
   if(result?.status==='confirmed'&&validReceipt(result.receipt))setState({kind:'confirmed',receipt:result.receipt})
   else if(result?.status==='closed-unbooked')setState({kind:'closed-unbooked',workSessionId:result.reference.workSessionId})
   else setState({kind:'uncertain'})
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
 return {state,busy,retry:()=>run(check),submit,next,closeUnbooked:transport.closeUnbooked?closeUnbooked:undefined}

}
