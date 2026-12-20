'use client'

import {useEffect,useRef,useState} from 'react'
import {requestQueryOnce,withRequestDeadline,type CancellableQuery} from '../../lib/request-deadline'
import {createClient} from '@/lib/supabase/crew-client'
import {sameTokenTariff,tokenBasketFor,tokenQuote,validTokenAmounts,type TokenSettings} from '@/lib/venue/paper-token-register'
import {ecoCupVoucherUnits} from '@/lib/venue/eco-cup-credit'
import {PaperTokenSettingsForm,type TokenSettingsWithCup} from './paper-token-settings-form'
import {PaperTokenPractice} from '../crew/paper-token-register'

type Locale='nl'|'en'|'fr'|'de'
type Tariff={settings:TokenSettingsWithCup|null;revision:number;locked:boolean;reason:null|'eventpay'}
type RpcResponse={data:unknown;error?:unknown}
type RevisionReview=({state:'stale'|'reading'|'unavailable'}|{state:'review';latest:Tariff})&{requiresNewRevision:boolean}
const reviewCopy={
 nl:{stale:'Iemand heeft de instellingen intussen gewijzigd. Je invoer is behouden. Vergelijk eerst de opgeslagen instellingen.',read:'Laad opgeslagen instellingen',reading:'Opgeslagen instellingen laden…',unavailable:'De nieuwere versie kon niet worden geladen. Je invoer is behouden.',latest:'Opgeslagen instellingen',price:'Prijs per bonnetje',strip:'Bonnetjes per strip',minimum:'Minimumaankoop',tiles:'Tegelbedragen',half:'Halve bonnetjes bij Drank',yes:'Ja',no:'Nee',none:'Geen opgeslagen instelling.',keep:'Behoud mijn concept',use:'Neem opgeslagen instellingen over',after:'Concept behouden. Controleer en sla zelf op als je de opgeslagen versie wilt vervangen.'},
 en:{stale:'Someone has changed these settings. Your draft is retained. Compare the saved settings first.',read:'Load saved settings',reading:'Loading saved settings…',unavailable:'The newer version could not be loaded. Your draft is retained.',latest:'Saved settings',price:'Price per voucher',strip:'Vouchers per strip',minimum:'Minimum purchase',tiles:'Tile amounts',half:'Half vouchers at the bar',yes:'Yes',no:'No',none:'No saved settings.',keep:'Keep my draft',use:'Use saved settings',after:'Draft retained. Review and save explicitly if you want to replace the saved version.'},
 fr:{stale:'Quelqu’un a modifié ces paramètres. Votre brouillon est conservé. Comparez d’abord les paramètres enregistrés.',read:'Charger les paramètres enregistrés',reading:'Chargement des paramètres enregistrés…',unavailable:'La version plus récente n’a pas pu être chargée. Votre brouillon est conservé.',latest:'Paramètres enregistrés',price:'Prix par ticket',strip:'Tickets par bande',minimum:'Achat minimum',tiles:'Montants des tuiles',half:'Demi-tickets au bar',yes:'Oui',no:'Non',none:'Aucun paramètre enregistré.',keep:'Garder mon brouillon',use:'Utiliser les paramètres enregistrés',after:'Brouillon conservé. Vérifiez et enregistrez explicitement si vous souhaitez remplacer la version enregistrée.'},
 de:{stale:'Die Einstellungen wurden inzwischen geändert. Dein Entwurf bleibt erhalten. Vergleiche zuerst die gespeicherten Einstellungen.',read:'Gespeicherte Einstellungen laden',reading:'Gespeicherte Einstellungen werden geladen…',unavailable:'Die neuere Version konnte nicht geladen werden. Dein Entwurf bleibt erhalten.',latest:'Gespeicherte Einstellungen',price:'Preis pro Bon',strip:'Bons pro Streifen',minimum:'Mindestkauf',tiles:'Kachelbeträge',half:'Halbe Bons an der Bar',yes:'Ja',no:'Nein',none:'Keine gespeicherten Einstellungen.',keep:'Meinen Entwurf behalten',use:'Gespeicherte Einstellungen übernehmen',after:'Entwurf behalten. Prüfe ihn und speichere ausdrücklich, wenn du die gespeicherte Version ersetzen möchtest.'},
} as const
const unconfirmedCopy={
 nl:'Opslaan niet bevestigd. Je invoer is behouden. Laad de opgeslagen instellingen voordat je opnieuw opslaat.',
 en:'Save not confirmed. Your draft is retained. Load the saved settings before saving again.',
 fr:'Enregistrement non confirmé. Votre brouillon est conservé. Chargez les paramètres enregistrés avant de réessayer.',
 de:'Speichern nicht bestätigt. Dein Entwurf bleibt erhalten. Lade die gespeicherten Einstellungen, bevor du erneut speicherst.',
} as const
const cupReview={nl:['Bedrag per beker','Niet ingesteld'],en:['Amount per cup','Not set'],fr:['Montant par gobelet','Non défini'],de:['Betrag pro Becher','Nicht festgelegt']} as const
const copy={
 nl:['Tokeninstellingen laden…','Kon de tokeninstellingen niet laden.','Opnieuw','Dit evenement gebruikt EventPay. Stel de bonprijs hier niet in.','De tokeninstellingen zijn vastgezet: het evenement is gestart, afgelopen of er zijn al bonnetjes uitgegeven.'],
 en:['Loading token settings…','Could not load token settings.','Retry','This event uses EventPay. Do not configure voucher prices here.','Token settings are locked: the event has started or ended, or vouchers have already been issued.'],
 fr:['Chargement des paramètres des jetons…','Impossible de charger les paramètres des jetons.','Réessayer','Cet événement utilise EventPay. Ne configurez pas le prix par ticket ici.','Les paramètres des jetons sont verrouillés : l’événement a démarré, est terminé ou des tickets ont déjà été délivrés.'],
 de:['Token-Einstellungen werden geladen…','Token-Einstellungen konnten nicht geladen werden.','Erneut versuchen','Dieses Event verwendet EventPay. Lege den Bonpreis nicht hier fest.','Die Token-Einstellungen sind gesperrt: Das Event hat begonnen, ist beendet oder Bons wurden bereits ausgegeben.'],
} as const
const rpc=(name:string,args:Record<string,unknown>,signal:AbortSignal)=>
 requestQueryOnce((createClient().rpc as unknown as (name:string,args:Record<string,unknown>)=>
  CancellableQuery<RpcResponse>)(name,args),signal)
const record=(x:unknown):x is Record<string,unknown>=>x!==null&&typeof x==='object'&&!Array.isArray(x)
function parseTariff(data:unknown):Tariff|null{
 if(!record(data)||typeof data.revision!=='number'||!Number.isSafeInteger(data.revision)||data.revision<0||
  typeof data.locked!=='boolean'||(data.reason!==null&&data.reason!=='eventpay'))return null
 const settings=data.settings
 if(settings===null)return {settings,revision:data.revision,locked:data.locked,reason:data.reason}
 if(!record(settings)||typeof settings.voucherCents!=='number'||typeof settings.vouchersPerStrip!=='number'||typeof settings.allowHalf!=='boolean'||typeof settings.minimumCents!=='number'||
  !validTokenAmounts(settings.amounts))return null
 const value={voucherCents:settings.voucherCents,vouchersPerStrip:settings.vouchersPerStrip,allowHalf:settings.allowHalf,minimumCents:settings.minimumCents,amounts:settings.amounts}
 if(tokenQuote(value,tokenBasketFor(value.amounts)).status==='invalid'||data.revision===0)return null
 const cup=settings.ecoCupCents
 if(cup!==undefined&&(typeof cup!=='number'||ecoCupVoucherUnits(cup,value.voucherCents,value.allowHalf)===null))return null
 return {settings:cup===undefined?value:{...value,ecoCupCents:cup},revision:data.revision,locked:data.locked,reason:data.reason}
}

/** Signed settings only; this component never starts or confirms a payment. */
export function PaperTokenSettingsWorkspace({event,locale}:{event:string;locale:Locale}){
 const [{tariff,failed},setLoad]=useState<{tariff:Tariff|null;failed:boolean}>({tariff:null,failed:false})
 const [retry,setRetry]=useState(0)
 const [draft,setDraft]=useState<TokenSettings|null>(null)
 const [review,setReview]=useState<RevisionReview|null>(null)
 const [reset,setReset]=useState(0)
 const [retained,setRetained]=useState(false)
 const reviewing=useRef(false)
 const lifecycle=useRef<AbortController|null>(null)
 const reviewWords=reviewCopy[locale]
 const euro=(cents:number)=>new Intl.NumberFormat(locale,{style:'currency',currency:'EUR'}).format(cents/100)
 const [loading,error,retryText,eventpay,locked]=copy[locale]
 useEffect(()=>{
  const controller=new AbortController()
  lifecycle.current=controller
  void (async()=>{
   try{
    const response=await withRequestDeadline(5500,signal=>
     rpc('upt_admin_paper_token_tariff_get',{p_event:event},signal),controller.signal)
    const received=response.error?null:parseTariff(response.data)
    if(!controller.signal.aborted)setLoad({tariff:received,failed:!received})
   }catch{if(!controller.signal.aborted)setLoad({tariff:null,failed:true})}
  })()
  return ()=>{controller.abort();if(lifecycle.current===controller)lifecycle.current=null}
 },[event,retry])
 if(!tariff)return failed?<p role="alert">{error} <button type="button" className="underline" onClick={()=>{setLoad({tariff:null,failed:false});setRetry(n=>n+1)}}>{retryText}</button></p>:<p role="status">{loading}</p>
 if(tariff.reason==='eventpay')return <p role="status">{eventpay}</p>
 async function save(settings:TokenSettingsWithCup){
  const parent=lifecycle.current?.signal
  if(!tariff||tariff.locked||review||!parent||parent.aborted)return false
  const args={p_event:event,p_voucher:settings.voucherCents,p_strip:settings.vouchersPerStrip,p_half:settings.allowHalf,
   p_minimum:settings.minimumCents,p_tiles:settings.amounts,p_revision:tariff.revision}
  const updateCup=settings.ecoCupCents!==undefined||tariff.settings?.ecoCupCents!==undefined
  let response:RpcResponse
  try{
   response=await withRequestDeadline(10000,signal=>updateCup?
    rpc('upt_admin_paper_token_tariff_eco_save',{...args,p_cup_cents:settings.ecoCupCents??null},signal):
    rpc('upt_admin_paper_token_tariff_save',args,signal),parent)
  }catch{
   if(parent.aborted)return false
   setRetained(false);setReview({state:'stale',requiresNewRevision:false});return 'conflict' as const
  }
  if(parent.aborted)return false
  if(record(response.error)&&response.error.code==='40001'){
   setRetained(false);setReview({state:'stale',requiresNewRevision:true});return 'conflict' as const
  }
  const received=response.error?null:parseTariff(response.data),saved=received?.settings
  if(!received||!saved||received.reason!==null||received.revision!==tariff.revision+1||!sameTokenTariff(saved,settings)){
   setRetained(false);setReview({state:'stale',requiresNewRevision:false});return 'conflict' as const
  }
  setRetained(false);setLoad({tariff:received,failed:false});return true
 }
 async function loadLatest(){
  const parent=lifecycle.current?.signal
  if(!tariff||!review||reviewing.current||!parent||parent.aborted)return
  const {requiresNewRevision}=review
  reviewing.current=true;setReview({state:'reading',requiresNewRevision})
  try{
   const response=await withRequestDeadline(8000,signal=>rpc('upt_admin_paper_token_tariff_get',{p_event:event},signal),parent)
   if(parent.aborted)return
   const latest=response.error?null:parseTariff(response.data)
   if(!latest||latest.revision<tariff.revision||
      (requiresNewRevision&&latest.revision===tariff.revision&&!latest.locked&&latest.reason===tariff.reason))throw Error('tariff revision not refreshed')
   setReview({state:'review',latest,requiresNewRevision})
  }catch{if(!parent.aborted)setReview({state:'unavailable',requiresNewRevision})}
  finally{reviewing.current=false}
 }
 function choose(latest:Tariff,keep:boolean){
  if(keep&&(latest.locked||latest.reason==='eventpay'))return
  setLoad({tariff:latest,failed:false})
  setReview(null);setRetained(keep)
  if(!keep){setDraft(latest.settings);setReset(n=>n+1)}
 }
 const preview=tariff.locked?tariff.settings:draft
 return <div className="space-y-4">
  {tariff.locked&&<p role="status">{locked}</p>}
  {review&&<section aria-label={reviewWords.latest} className="space-y-2 rounded-xl border p-4">
   <p role="alert">{review.state==='unavailable'?(review.requiresNewRevision?reviewWords.unavailable:error):review.requiresNewRevision?reviewWords.stale:unconfirmedCopy[locale]}</p>
   {review.state==='reading'?<p role="status">{reviewWords.reading}</p>:review.state==='review'?<>
    <h3 className="font-bold">{reviewWords.latest}</h3>
    {review.latest.reason==='eventpay'?<p>{eventpay}</p>:review.latest.settings?<dl className="grid gap-1">
     <div><dt>{reviewWords.price}</dt><dd>{euro(review.latest.settings.voucherCents)}</dd></div>
     <div><dt>{reviewWords.strip}</dt><dd>{review.latest.settings.vouchersPerStrip}</dd></div>
     <div><dt>{reviewWords.minimum}</dt><dd>{euro(review.latest.settings.minimumCents)}</dd></div>
     <div><dt>{reviewWords.tiles}</dt><dd>{review.latest.settings.amounts.map(euro).join(' · ')}</dd></div>
     <div><dt>{cupReview[locale][0]}</dt><dd>{review.latest.settings.ecoCupCents===undefined?cupReview[locale][1]:euro(review.latest.settings.ecoCupCents)}</dd></div>
     <div><dt>{reviewWords.half}</dt><dd>{review.latest.settings.allowHalf?reviewWords.yes:reviewWords.no}</dd></div>
    </dl>:<p>{reviewWords.none}</p>}
    {review.latest.locked&&review.latest.reason!=='eventpay'&&<p role="status">{locked}</p>}
    <div className="flex flex-wrap gap-2">
     {!review.latest.locked&&review.latest.reason!=='eventpay'&&<button type="button" className="rounded border px-3 py-2" onClick={()=>choose(review.latest,true)}>{reviewWords.keep}</button>}
     <button type="button" className="rounded border px-3 py-2" onClick={()=>choose(review.latest,false)}>{reviewWords.use}</button>
    </div>
   </>:<button type="button" className="rounded border px-3 py-2" onClick={()=>void loadLatest()}>{reviewWords.read}</button>}
  </section>}
  {retained&&<p role="status">{reviewWords.after}</p>}
  <PaperTokenSettingsForm key={reset} saved={tariff.settings??undefined}
   locked={tariff.locked||(review?.state==='review'&&review.latest.locked)} saveBlocked={Boolean(review)}
   locale={locale} saveSettings={save} onDraft={setDraft}/>
  {preview&&<PaperTokenPractice settings={preview} locale={locale}/>}
 </div>
}
