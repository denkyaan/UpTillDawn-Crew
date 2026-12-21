'use client'

import {useRef,useState} from 'react'
import {createClient} from '@/lib/supabase/crew-client'
import {correctionReasons} from '@/lib/sales/own-register-admin-report'
import {confirmedOwnRegisterReview,parseOwnRegisterReceiptEvidence,sameOwnRegisterReceipt,type OwnRegisterReceiptEvidence} from '@/lib/sales/own-register-receipt-evidence'

const copy={
 nl:['Kassamelding registreren','Reden voor handmatige controle','Kies een reden','Ik heb deze bon nagekeken en meld alleen een afwijking.','Melding registreren','Melding aanwezig voor deze bon. Er is niets terugbetaald of tegengeboekt.','De registratie is niet bevestigd. Controleer dezelfde bon vóór een nieuwe poging.','Melding opnieuw controleren','Er staat nog geen melding op de bon. Je kunt dezelfde aanvraag opnieuw verzenden.'],
 en:['Record a register case','Reason for manual review','Select a reason','I checked this receipt and am only reporting a discrepancy.','Record case','A case is recorded for this receipt. Nothing was refunded or reversed.','Recording could not be confirmed. Check this receipt before another attempt.','Check case again','No case is recorded on this receipt. You can resend the same request.'],
 fr:['Signaler un écart de caisse','Motif de la vérification manuelle','Choisissez un motif','J’ai vérifié ce reçu et je signale uniquement un écart.','Enregistrer le signalement','Un signalement existe pour ce reçu. Aucun remboursement ni contrepassation.','Le signalement n’est pas confirmé. Vérifiez le même reçu avant de réessayer.','Vérifier le signalement','Ce reçu ne contient pas de signalement. Vous pouvez renvoyer la même demande.'],
 de:['Kassenabweichung melden','Grund für die manuelle Prüfung','Grund auswählen','Ich habe den Beleg geprüft und melde nur eine Abweichung.','Meldung erfassen','Für diesen Beleg liegt eine Meldung vor. Es wurde nichts erstattet oder storniert.','Die Meldung ist unbestätigt. Prüfe denselben Beleg vor einem weiteren Versuch.','Meldung erneut prüfen','Für diesen Beleg ist keine Meldung erfasst. Du kannst dieselbe Anfrage erneut senden.'],
} as const
type Reason=typeof correctionReasons[number]
type Props={locale:keyof typeof copy;eventId:string;workplaceId:string;evidence:OwnRegisterReceiptEvidence;reasons:readonly string[]}
type Phase='ready'|'pending'|'unknown'|'retry'|'recorded'

export function OwnRegisterReviewIntake({locale,eventId,workplaceId,evidence,reasons}:Props){
 const t=copy[locale]
 const [phase,setPhase]=useState<Phase>('ready')
 const [reason,setReason]=useState<Reason|''>('')
 const [confirm,setConfirm]=useState(false)
 const [found,setFound]=useState<Reason|null>(null)
 const attempt=useRef<{request:string;reason:Reason}|null>(null)
 const busy=useRef(false)
 const scope={p_event:eventId,p_workplace:workplaceId,p_receipt:evidence.receiptId}
 async function run(read:boolean){
  if(busy.current||read&&phase!=='unknown'||!read&&(phase!=='ready'&&phase!=='retry'||!reason||!confirm))return
  busy.current=true
  setPhase('pending')
  const ctl=new AbortController()
  let timer:ReturnType<typeof setTimeout>|undefined
  try{
   if(!read&&reason&&!attempt.current)attempt.current={request:crypto.randomUUID(),reason}
   const exact=attempt.current
   const client=createClient()
   const task=read?client.rpc('upt_own_register_admin_receipt',scope):
    exact?client.rpc('upt_own_register_admin_request_review',{...scope,p_request:exact.request,p_reason:exact.reason,p_confirmed:true}):null
   if(!task){setPhase('unknown');return}
   const result=await Promise.race([task.retry(false).abortSignal(ctl.signal),new Promise<null>(resolve=>{
    timer=setTimeout(()=>{resolve(null);ctl.abort()},8000)
   })])
   if(result?.error!==null){setPhase('unknown');return}
   if(read){
    const checked=parseOwnRegisterReceiptEvidence(result.data,eventId,workplaceId,evidence.receiptId)
    if(!checked||!sameOwnRegisterReceipt(checked,evidence)){setPhase('unknown');return}
    if(!checked.correctionReason){setPhase('retry');return}
    setFound(checked.correctionReason);setPhase('recorded');return
   }
   const recorded=confirmedOwnRegisterReview(result.data,eventId,workplaceId,evidence.receiptId,evidence.station)
   if(!recorded||recorded!==exact?.reason){setPhase('unknown');return}
   setFound(recorded);setPhase('recorded')
  }catch{setPhase('unknown')}
  finally{clearTimeout(timer);busy.current=false}
 }
 if(phase==='recorded')return <p role="status" data-own-review-recorded>{t[5]}{found&&' '+reasons[correctionReasons.indexOf(found)]}</p>
 return <fieldset className="space-y-2 rounded border p-3" aria-busy={phase==='pending'} data-own-review-intake>
  <legend className="font-bold">{t[0]}</legend>
  <label className="block">{t[1]}<select className="block rounded border p-2" value={reason} disabled={phase!=='ready'}
   onChange={e=>setReason(correctionReasons.find(option=>option===e.target.value)??'')}>
   <option value="">{t[2]}</option>
   {correctionReasons.map((value,i)=><option key={value} value={value}>{reasons[i]}</option>)}
  </select></label>
  <label className="flex items-start gap-2"><input type="checkbox" checked={confirm} disabled={phase!=='ready'} onChange={e=>setConfirm(e.target.checked)}/>{t[3]}</label>
  {phase==='unknown'?<>
   <p role="status" data-own-review-unknown>{t[6]}</p>
   <button type="button" className="rounded border p-2" onClick={()=>void run(true)}>{t[7]}</button>
  </>:<>
   {phase==='retry'&&<p role="status" data-own-review-retry>{t[8]}</p>}
   <button type="button" className="rounded border p-2" disabled={!reason||!confirm||phase==='pending'} onClick={()=>void run(false)}>{t[4]}</button>
  </>}
 </fieldset>
}
