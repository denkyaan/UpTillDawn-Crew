'use client'

import {useEffect,useState} from 'react'
import {createClient} from '@/lib/supabase/crew-client'
import {tokenBasketFor,tokenQuote,validTokenAmounts,type TokenSettings} from '@/lib/venue/paper-token-register'
import {PaperTokenSettingsForm} from './paper-token-settings-form'
import {PaperTokenPractice} from '../crew/paper-token-register'

type Locale='nl'|'en'|'fr'|'de'
type Tariff={settings:TokenSettings|null;revision:number;locked:boolean;reason:null|'eventpay'}
type RpcResponse={data:unknown;error?:unknown}
const copy={
 nl:['Tokeninstellingen laden…','Kon de tokeninstellingen niet laden.','Opnieuw','Dit evenement gebruikt EventPay. Stel de bonprijs hier niet in.','De tokeninstellingen zijn vastgezet: het evenement is gestart, afgelopen of er zijn al bonnetjes uitgegeven.'],
 en:['Loading token settings…','Could not load token settings.','Retry','This event uses EventPay. Do not configure voucher prices here.','Token settings are locked: the event has started or ended, or vouchers have already been issued.'],
 fr:['Chargement des paramètres des jetons…','Impossible de charger les paramètres des jetons.','Réessayer','Cet événement utilise EventPay. Ne configurez pas le prix par ticket ici.','Les paramètres des jetons sont verrouillés : l’événement a démarré, est terminé ou des tickets ont déjà été délivrés.'],
 de:['Token-Einstellungen werden geladen…','Token-Einstellungen konnten nicht geladen werden.','Erneut versuchen','Dieses Event verwendet EventPay. Lege den Bonpreis nicht hier fest.','Die Token-Einstellungen sind gesperrt: Das Event hat begonnen, ist beendet oder Bons wurden bereits ausgegeben.'],
} as const
const rpc=(name:string,args:Record<string,unknown>)=>
 (createClient().rpc as unknown as (name:string,args:Record<string,unknown>)=>PromiseLike<RpcResponse>)(name,args)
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
 return {settings:value,revision:data.revision,locked:data.locked,reason:data.reason}
}

/** Signed settings only; this component never starts or confirms a payment. */
export function PaperTokenSettingsWorkspace({event,locale}:{event:string;locale:Locale}){
 const [{tariff,failed},setLoad]=useState<{tariff:Tariff|null;failed:boolean}>({tariff:null,failed:false})
 const [retry,setRetry]=useState(0)
 const [draft,setDraft]=useState<TokenSettings|null>(null)
 const [loading,error,retryText,eventpay,locked]=copy[locale]
 useEffect(()=>{
  let mounted=true
  void (async()=>{
   try{
    const response=await rpc('upt_admin_paper_token_tariff_get',{p_event:event})
    const received=response.error?null:parseTariff(response.data)
    if(mounted)setLoad({tariff:received,failed:!received})
   }catch{if(mounted)setLoad({tariff:null,failed:true})}
  })()
  return ()=>{mounted=false}
 },[event,retry])
 if(!tariff)return failed?<p role="alert">{error} <button type="button" className="underline" onClick={()=>{setLoad({tariff:null,failed:false});setRetry(n=>n+1)}}>{retryText}</button></p>:<p role="status">{loading}</p>
 if(tariff.reason==='eventpay')return <p role="status">{eventpay}</p>
 async function save(settings:TokenSettings){
  if(!tariff||tariff.locked)return false
  const response=await rpc('upt_admin_paper_token_tariff_save',{p_event:event,p_voucher:settings.voucherCents,p_strip:settings.vouchersPerStrip,p_half:settings.allowHalf,
   p_minimum:settings.minimumCents,p_tiles:settings.amounts,p_revision:tariff.revision})
  const received=response.error?null:parseTariff(response.data)
  if(!received)return false
  setLoad({tariff:received,failed:false});return true
 }
 const preview=tariff.locked?tariff.settings:draft
 return <div className="space-y-4">
  {tariff.locked&&<p role="status">{locked}</p>}
  <PaperTokenSettingsForm saved={tariff.settings??undefined} locked={tariff.locked} locale={locale} saveSettings={save} onDraft={setDraft}/>
  {preview&&<PaperTokenPractice settings={preview} locale={locale}/>}
 </div>
}
