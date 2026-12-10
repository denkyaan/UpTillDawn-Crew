'use client'

import {useEffect,useId,useRef,useState} from 'react'
import {ownCashCountAmount} from '../../lib/sales/own-cash-count'
import {parseCashShiftPreview,parseCashShiftResult,type CashShiftAttempt,type CashShiftPreview,type CashShiftResult,type CashShiftScope,type CashShiftTransport} from '../../lib/sales/own-shift-closeout'

import {closeoutCopy as words} from '../../lib/sales/own-shift-closeout-copy'

type Props={scope:CashShiftScope;label:string;locale:keyof typeof words;transport:CashShiftTransport}
type State={kind:'idle'|'busy'|'unavailable'|'verify'}|{kind:'preview';preview:CashShiftPreview}|{kind:'saved';value:CashShiftResult}
type ConfirmedPreview=Extract<CashShiftPreview,{status:'confirmed'}>

// Disposable candidate only. The caller must enforce the Admin/session gate;
// this component never constructs a route or grants access.
export function OwnShiftCloseout(props:Props){
 const {eventId,workplaceId,scheduledShiftId,station}=props.scope
 return <ShiftCount key={[eventId,workplaceId,scheduledShiftId,station].join(':')} {...props}/>
}
function ShiftCount({scope,label,locale,transport}:Props){
 const id=useId(),copy=words[locale]
 const [state,setState]=useState<State>({kind:'idle'})
 const [opening,setOpening]=useState(''),[counted,setCounted]=useState(''),[confirmed,setConfirmed]=useState(false)
 const active=useRef<AbortController|null>(null)
 useEffect(()=>()=>{active.current?.abort()},[])
 const start=ownCashCountAmount(opening),end=ownCashCountAmount(counted)
 const menu={nl:'nl-BE',en:'en-GB',fr:'fr-BE',de:'de-DE'} as const
 const currency=new Intl.NumberFormat(menu[locale],{style:'currency',currency:'EUR'})
 const eur=(cents:number)=>currency.format(cents/100)
 const preview=state.kind==='preview'&&state.preview.status==='confirmed'?state.preview:null

 async function perform(task:(signal:AbortSignal)=>Promise<State>,failure:State){
  if(active.current)return
  const controller=new AbortController()
  active.current=controller
  setState({kind:'busy'});setConfirmed(false)
  let timer:ReturnType<typeof setTimeout>|undefined
  try{
   const next=await Promise.race([task(controller.signal),new Promise<State>(resolve=>{timer=setTimeout(()=>resolve(failure),8000)})])
   if(!controller.signal.aborted)setState(next)
  }catch{if(!controller.signal.aborted)setState(failure)}
  finally{clearTimeout(timer);controller.abort();if(active.current===controller)active.current=null}
 }
 function review(){
  void perform(async signal=>{
   const recorded=await transport.read(scope,signal)
   if(recorded!==null){
    const value=parseCashShiftResult(scope,recorded)
    return value?{kind:'saved',value}:{kind:'unavailable'}
   }
   const next=parseCashShiftPreview(scope,await transport.preview(scope,signal))
   return next?{kind:'preview',preview:next}:{kind:'unavailable'}
  },{kind:'unavailable'})
 }
 function save(current:ConfirmedPreview){
  if(start===null||end===null||!confirmed||active.current)return
  const attempt:CashShiftAttempt={requestId:crypto.randomUUID(),fingerprint:current.fingerprint,openingCents:start,countedCents:end,confirmed:true}
  void perform(async signal=>{
   // Even a lost response may have saved the count. Read the stored record
   // before presenting success, and never retry a write automatically.
   try{await transport.confirm(scope,attempt,signal)}catch{if(signal.aborted)return {kind:'verify'}}
   const value=parseCashShiftResult(scope,await transport.read(scope,signal),attempt)
   return value?{kind:'saved',value}:{kind:'verify'}
  },{kind:'verify'})
 }
 const invalid=(opening!==''&&start===null)||(counted!==''&&end===null)
 return <section aria-labelledby={id+'-title'} aria-busy={state.kind==='busy'} data-shift-closeout={state.kind} className="space-y-3 rounded-xl border p-4" data-no-translate>
  <h2 id={id+'-title'} className="font-bold">{copy.title}</h2><p>{label}</p><p>{copy.intro}</p>
  {state.kind==='saved'?<>
   <p role="status">{copy.stored}</p>
   <dl className="grid gap-2 sm:grid-cols-2">
    <div><dt>{copy.opening}</dt><dd>{eur(state.value.openingCents)}</dd></div>
    <div><dt>{copy.end}</dt><dd>{eur(state.value.countedCents)}</dd></div>
    <div><dt>{copy.booked}</dt><dd>{eur(state.value.bookedCashCents)}</dd></div>
    <div><dt>{copy.difference}</dt><dd data-shift-closeout-difference>{eur(state.value.differenceCents)}</dd></div>
   </dl>
  </>:<>
   <button type="button" disabled={state.kind==='busy'} onClick={review}>{copy.verify}</button>
   {state.kind==='unavailable'&&<p role="alert">{copy.error}</p>}
   {state.kind==='verify'&&<p role="alert">{copy.uncertain}</p>}
   {state.kind==='preview'&&state.preview.status!=='confirmed'&&<p role="alert">{state.preview.status==='unattributed-history'?copy.unknown:copy.limit}</p>}
   {preview&&<form className="space-y-2" onSubmit={event=>{event.preventDefault();save(preview)}}>
    <p>{copy.booked}: {eur(preview.bookedCents)}</p>
    <p id={id+'-help'}>{copy.hint}</p>
    <div className="grid gap-2 sm:grid-cols-2">
     <label>{copy.opening}<input className="block w-full min-w-0 rounded border p-2" inputMode="decimal" aria-describedby={id+'-help'}
      aria-invalid={opening!==''&&start===null} value={opening} onChange={event=>{setOpening(event.target.value);setConfirmed(false)}}/></label>
     <label>{copy.end}<input className="block w-full min-w-0 rounded border p-2" inputMode="decimal" aria-describedby={id+'-help'}
      aria-invalid={counted!==''&&end===null} value={counted} onChange={event=>{setCounted(event.target.value);setConfirmed(false)}}/></label>
    </div>
    {invalid&&<p role="status">{copy.invalid}</p>}
    {start!==null&&end!==null&&<p>{copy.difference}: {eur(end-start-preview.bookedCents)}</p>}
    <label className="flex items-start gap-2"><input type="checkbox" checked={confirmed} onChange={event=>setConfirmed(event.target.checked)}/>{copy.agree}</label>
    <button type="submit" disabled={start===null||end===null||!confirmed}>{copy.save}</button>
   </form>}
  </>}
 </section>
}
