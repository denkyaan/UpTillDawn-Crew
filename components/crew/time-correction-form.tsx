'use client'

import {browserTimeoutSignal} from '@/lib/browser-timeout-signal'
import {useId,useRef,useState} from 'react'
import {useRouter} from 'next/navigation'
import {createClient} from '@/lib/supabase/crew-client'
import {showSaveSuccess} from '@/lib/client-save-success'
import {brusselsRecordedTime,parseBrusselsRosterTime,RosterTimeError,type BrusselsClockOccurrence} from '@/lib/administration/roster-local-time'
import type {SupportedUiLocale} from '@/lib/locale-preferences'
import {requestTimeoutMs} from '@/lib/request-timeout-policy'

const copy={
 nl:{fields:'Tijd aanpassen',start:'Starttijd',end:'Eindtijd',value:'Nieuwe datum en tijd',help:'Vul de Belgische tijd in (Europe/Brussels), ook als je toestel anders is ingesteld.',reason:'Reden van correctie',save:'Corrigeer',current:'Huidige tijden',active:'actief',choice:'Welke keer bedoel je?',earlier:'Eerste keer (UTC+2)',later:'Tweede keer (UTC+1)',ambiguous:'Deze tijd komt twee keer voor. Kies de eerste of de tweede keer.',missing:'Deze Belgische tijd bestaat niet door het zomeruur.',invalid:'Vul een geldige tijd en reden in.',order:'De starttijd moet vóór de eindtijd liggen.',same:'Dit tijdstip is al opgeslagen.',uncertain:'Opslaan is niet bevestigd. Controleer eerst de huidige tijden.',retry:'Huidige tijden controleren',loaded:'Huidige tijden geladen. Er is niets opnieuw opgeslagen.',saved:'Tijdcorrectie opgeslagen en geaudit.'},
 fr:{fields:'Heure à modifier',start:'Heure de début',end:'Heure de fin',value:'Nouvelle date et heure',help:'Saisissez l’heure belge (Europe/Brussels), même si votre appareil utilise un autre fuseau.',reason:'Motif de la correction',save:'Corriger',current:'Horaires actuels',active:'en cours',choice:'Quelle occurrence ?',earlier:'Première (UTC+2)',later:'Deuxième (UTC+1)',ambiguous:'Cette heure apparaît deux fois. Choisissez la première ou la deuxième occurrence.',missing:'Cette heure belge n’existe pas lors du passage à l’heure d’été.',invalid:'Saisissez une heure et un motif valides.',order:'Le début doit précéder la fin.',same:'Cette heure est déjà enregistrée.',uncertain:'L’enregistrement n’est pas confirmé. Vérifiez d’abord les horaires actuels.',retry:'Vérifier les horaires actuels',loaded:'Horaires actualisés. Aucune modification n’a été renvoyée.',saved:'Correction enregistrée et auditée.'},
 en:{fields:'Time to change',start:'Start time',end:'End time',value:'New date and time',help:'Enter Belgian time (Europe/Brussels), even if your device uses another time zone.',reason:'Reason for correction',save:'Correct time',current:'Current times',active:'active',choice:'Which occurrence?',earlier:'First (UTC+2)',later:'Second (UTC+1)',ambiguous:'This time occurs twice. Choose the first or second occurrence.',missing:'This Belgian time does not exist when the clocks move forward.',invalid:'Enter a valid time and reason.',order:'Start time must be before end time.',same:'This time is already saved.',uncertain:'Saving was not confirmed. Check the current times first.',retry:'Check current times',loaded:'Current times loaded. Nothing was saved again.',saved:'Time correction saved and audited.'},
 de:{fields:'Zu ändernde Zeit',start:'Startzeit',end:'Endzeit',value:'Neues Datum und neue Uhrzeit',help:'Gib belgische Zeit (Europe/Brussels) ein, auch wenn dein Gerät eine andere Zeitzone verwendet.',reason:'Grund der Korrektur',save:'Zeit korrigieren',current:'Aktuelle Zeiten',active:'aktiv',choice:'Welches Vorkommen?',earlier:'Erstes (UTC+2)',later:'Zweites (UTC+1)',ambiguous:'Diese Uhrzeit kommt zweimal vor. Wähle das erste oder zweite Vorkommen.',missing:'Diese belgische Uhrzeit gibt es wegen der Sommerzeitumstellung nicht.',invalid:'Gib eine gültige Zeit und einen Grund ein.',order:'Der Beginn muss vor dem Ende liegen.',same:'Diese Zeit ist bereits gespeichert.',uncertain:'Das Speichern wurde nicht bestätigt. Prüfe zuerst die aktuellen Zeiten.',retry:'Aktuelle Zeiten prüfen',loaded:'Aktuelle Zeiten geladen. Es wurde nichts erneut gespeichert.',saved:'Zeitkorrektur gespeichert und protokolliert.'},
} as const

const locales={nl:'nl-BE',fr:'fr-BE',en:'en-GB',de:'de-DE'} as const
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const stamp=(time:unknown):time is string=>typeof time==='string'&&/^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]{1,6})?(?:Z|[+-][0-9]{2}:[0-9]{2})$/.test(time)&&Number.isFinite(Date.parse(time))

export function TimeCorrectionForm({targetType,targetId,startedAt,endedAt,locale}: {
  targetType:'work_session'|'break_session'
  targetId:string
  startedAt:string
  endedAt:string|null
  locale:SupportedUiLocale
}) {
  const router=useRouter()
  const id=useId()
  const t=copy[locale]
  const lock=useRef(false)
  const [busy,setBusy]=useState(false)
  const [unconfirmed,setUnconfirmed]=useState(false)
  const [message,setMessage]=useState('')
  const [field,setField]=useState<'started_at'|'ended_at'>('started_at')
  const [raw,setRaw]=useState('')
  const [reason,setReason]=useState('')
  const [occurrence,setOccurrence]=useState<BrusselsClockOccurrence>()
  const [reading,setReading]=useState<{started_at:string;ended_at:string|null;initialStart:string;initialEnd:string|null}|null>(null)
  const current=reading&&reading.initialStart===startedAt&&reading.initialEnd===endedAt?reading:{started_at:startedAt,ended_at:endedAt}
  let local:Date|undefined, problem:RosterTimeError['reason']|undefined
  if(raw)try{local=parseBrusselsRosterTime(raw,occurrence)}
  catch(e){problem=e instanceof RosterTimeError?e.reason:'invalid'}
  const error=problem?t[problem]:''

  async function submit(form:FormData){
    if(lock.current||unconfirmed)return
    if(!local||form.get('field')!==field||form.get('value')!==raw||!reason.trim()||reason.trim().length>500||
       field==='ended_at'&&!current.ended_at){
      setMessage(error||t.invalid);return
    }
    const proposed=local.toISOString(),next=local.getTime()
    if(next===Date.parse(current[field]??'')){setMessage(t.same);return}
    if(field==='started_at'&&current.ended_at&&next>=Date.parse(current.ended_at)||
       field==='ended_at'&&next<=Date.parse(current.started_at)){setMessage(t.order);return}
    lock.current=true;setBusy(true);setMessage('')
    try{
      const {data,error}=await createClient().rpc('upt_admin_correct_time',{
        p_target_type:targetType,p_target_id:targetId,p_field_name:field,p_corrected_value:proposed,p_reason:reason.trim(),
      }).abortSignal(browserTimeoutSignal(requestTimeoutMs('interactive')))
      if(error||typeof data!=='string'||!uuid.test(data))throw new Error('Unconfirmed time correction')
      setReading({...current,[field]:proposed,initialStart:startedAt,initialEnd:endedAt})
      setMessage(t.saved);setRaw('');setReason('');setOccurrence(undefined)
      showSaveSuccess()
      router.refresh()
    }catch{setUnconfirmed(true);setMessage(t.uncertain)}
    finally{lock.current=false;setBusy(false)}
  }

  async function checkCurrent(){
    if(lock.current)return
    lock.current=true;setBusy(true)
    try{
      const table=targetType==='work_session'?'work_sessions':'break_sessions'
      const {data,error}=await createClient().from(table).select('id,started_at,ended_at')
       .eq('id',targetId).abortSignal(browserTimeoutSignal(requestTimeoutMs('interactive'))).maybeSingle()
      if(error||!data||data.id!==targetId||!stamp(data.started_at)||
         data.ended_at!==null&&(!stamp(data.ended_at)||Date.parse(data.ended_at)<=Date.parse(data.started_at)))throw new Error('Unconfirmed time record')
      setReading({started_at:data.started_at,ended_at:data.ended_at,initialStart:startedAt,initialEnd:endedAt})
      if(!data.ended_at)setField('started_at')
      setUnconfirmed(false);setMessage(t.loaded)
    }catch{setMessage(t.uncertain)}
    finally{lock.current=false;setBusy(false)}
  }

  return <form data-no-translate data-time-correction action={submit} className="mt-3 grid gap-2 rounded-xl border p-3 md:grid-cols-[auto_1fr_2fr_auto]">
    <label className="grid gap-1">{t.fields}<select name="field" value={field} onChange={e=>setField(e.target.value==='ended_at'?'ended_at':'started_at')} className="rounded-lg border bg-background p-2">
      <option value="started_at">{t.start}</option>
      {current.ended_at&&<option value="ended_at">{t.end}</option>}
    </select></label>
    <label className="grid gap-1">{t.value}<input name="value" type="datetime-local" value={raw} onChange={e=>{setRaw(e.target.value);setOccurrence(undefined);setMessage('')}}
      required aria-describedby={id+'-time-help'} className="min-w-0 w-full rounded-lg border bg-background p-2"/></label>
    <label className="grid gap-1">{t.reason}<input name="reason" value={reason} onChange={e=>setReason(e.target.value)} required maxLength={500}
      className="min-w-0 w-full rounded-lg border bg-background p-2"/></label>
    <button disabled={busy||unconfirmed} className="self-end rounded-lg bg-violet-600 px-4 py-2 font-bold">{t.save}</button>
    <p id={id+'-time-help'} className="text-sm text-muted-foreground md:col-span-4">{t.help}</p>
    {(problem==='ambiguous'||occurrence)&&<label className="grid gap-1 md:col-span-4">{t.choice}<select data-time-occurrence aria-label={t.choice} value={occurrence??''}
      onChange={e=>{const value=e.target.value;setOccurrence(value==='earlier'||value==='later'?value:undefined);setMessage('')}}
      className="rounded-lg border bg-background p-2">
      <option value="">{t.choice}</option><option value="earlier">{t.earlier}</option><option value="later">{t.later}</option>
    </select></label>}
    {error&&<p role="status" className="text-sm text-amber-600 md:col-span-4">{error}</p>}
    <p data-current-correction-times className="text-sm text-muted-foreground md:col-span-4">{t.current}: {brusselsRecordedTime(current.started_at,locales[locale])} → {current.ended_at?brusselsRecordedTime(current.ended_at,locales[locale]):t.active}</p>
    {message&&message!==error&&<p role="status" className="text-sm md:col-span-4">{message}</p>}
    {unconfirmed&&<button type="button" disabled={busy} onClick={()=>void checkCurrent()} className="justify-self-start rounded-lg border p-2 md:col-span-4">{t.retry}</button>}
  </form>
}
