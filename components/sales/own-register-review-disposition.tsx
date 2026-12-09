'use client'

import {useRef,useState} from 'react'
import {createClient} from '@/lib/supabase/crew-client'
import {parseOwnRegisterReceiptEvidence,type OwnRegisterReceiptEvidence} from '@/lib/sales/own-register-receipt-evidence'

const copy={
 nl:['Beoordeling afronden','Ik heb deze kassamelding gecontroleerd. Er is geen correctie of terugbetaling nodig.','Afsluiten zonder correctie','Gecontroleerd en afgesloten zonder correctie','De afhandeling is niet bevestigd. Controleer dezelfde bon opnieuw.','Afhandeling opnieuw controleren','De melding staat nog open. Bevestig opnieuw als je haar wilt afsluiten.','Deze melding staat open voor handmatige controle. Laat ze open als een correctie of terugbetaling nodig is.'],
 en:['Finish review','I reviewed this register case. No adjustment or refund is needed.','Close without adjustment','Reviewed and closed without adjustment','The outcome is unconfirmed. Check the same receipt again.','Check outcome again','The case is still open. Confirm again if you want to close it.','This case is open for manual review. Leave it open if an adjustment or refund is needed.'],
 fr:['Terminer la vérification','J’ai vérifié ce signalement. Aucune correction ni aucun remboursement ne sont nécessaires.','Clôturer sans correction','Vérifié et clôturé sans correction','La décision n’est pas confirmée. Vérifiez le même reçu.','Revérifier la décision','Le signalement est toujours ouvert. Confirmez à nouveau pour le clôturer.','Ce signalement reste ouvert pour vérification manuelle. Laissez-le ouvert si une correction ou un remboursement est nécessaire.'],
 de:['Prüfung abschließen','Ich habe die Kassenmeldung geprüft. Es sind keine Korrektur oder Erstattung nötig.','Ohne Korrektur abschließen','Geprüft und ohne Korrektur abgeschlossen','Der Abschluss ist nicht bestätigt. Prüfe denselben Beleg erneut.','Abschluss erneut prüfen','Die Meldung ist noch offen. Bestätige erneut, wenn du sie abschließen willst.','Diese Meldung ist zur manuellen Prüfung offen. Lass sie offen, wenn eine Korrektur oder Erstattung nötig ist.'],
} as const

export function OwnRegisterReviewDisposition({locale,eventId,workplaceId,evidence}:{
 locale:keyof typeof copy;eventId:string;workplaceId:string;evidence:OwnRegisterReceiptEvidence;
}){
 const t=copy[locale]
 const [confirm,setConfirm]=useState(false)
 const [mayClose,setMayClose]=useState(evidence.canCloseReview)
 const [closed,setClosed]=useState(evidence.reviewClosedAt)
 const [phase,setPhase]=useState<'ready'|'pending'|'unknown'|'retry'>('ready')
 const active=useRef(false)
 async function run(read:boolean){
  if(active.current||(read?phase!=='unknown':!mayClose||!confirm||phase!=='ready'&&phase!=='retry'))return
  active.current=true
  setPhase('pending')
  setConfirm(false)
  const controller=new AbortController()
  let timer:ReturnType<typeof setTimeout>|undefined
  try{
   const client=createClient()
   const scope={p_event:eventId,p_workplace:workplaceId,p_receipt:evidence.receiptId}
   const task=read?client.rpc('upt_own_register_admin_receipt',scope):client.rpc('upt_own_register_admin_close_review',{...scope,p_confirmed:true})
   const result=await Promise.race([task.abortSignal(controller.signal),new Promise<null>(resolve=>{
    timer=setTimeout(()=>{resolve(null);controller.abort()},8000)
   })])
   const checked=result&&!result.error?parseOwnRegisterReceiptEvidence(result.data,eventId,workplaceId,evidence.receiptId):null
   if(!checked||checked.station!==evidence.station||checked.correctionReason!==evidence.correctionReason||
      checked.recordedAt!==evidence.recordedAt||checked.originalCents!==evidence.originalCents||checked.cashCents!==evidence.cashCents||
      checked.issuedVouchers!==evidence.issuedVouchers||checked.redeemedHalfUnits!==evidence.redeemedHalfUnits||
      (!read&&!checked.reviewClosedAt)){setPhase('unknown');return}
   if(checked.reviewClosedAt){setClosed(checked.reviewClosedAt);setPhase('ready');return}
   setMayClose(checked.canCloseReview);setPhase(checked.canCloseReview?'retry':'ready')
  }catch{setPhase('unknown')}
  finally{clearTimeout(timer);active.current=false}
 }
 if(closed)return <p role="status" data-own-review-closed>{t[3]} · <time dateTime={closed}>{
  new Intl.DateTimeFormat(locale,{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Brussels'}).format(Date.parse(closed))
 }</time></p>
 const openStatus=<p role="status" data-own-review-open>{t[7]}</p>
 if(!mayClose)return openStatus
 return <fieldset aria-busy={phase==='pending'} className="space-y-2 rounded border p-3" data-own-review-disposition>
  <legend className="font-bold">{t[0]}</legend>
  {phase==='unknown'?<>
   <p role="status" data-own-review-closure-unknown>{t[4]}</p>
   <button type="button" className="rounded border p-2" onClick={()=>void run(true)}>{t[5]}</button>
  </>:<>
   {openStatus}
   {phase==='retry'&&<p role="status" data-own-review-closure-retry>{t[6]}</p>}
   <label className="flex items-start gap-2"><input type="checkbox" checked={confirm} disabled={phase==='pending'} onChange={e=>setConfirm(e.target.checked)}/>{t[1]}</label>
   <button type="button" className="rounded border p-2" disabled={!confirm||phase==='pending'} onClick={()=>void run(false)}>{t[2]}</button>
  </>}
 </fieldset>
}
