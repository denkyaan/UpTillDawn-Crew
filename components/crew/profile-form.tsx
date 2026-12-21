'use client'

import {withRequestDeadline} from '@/lib/request-deadline'
import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { createClient } from '@/lib/supabase/crew-client'
import { AddressAutocomplete } from '@/components/crew/address-autocomplete'
import {profileWorkplaceChoice} from '@/lib/crew/profile-workplace-choice'
import {translateRuntimeUi} from '@/lib/ui-translation-runtime'

type ProfileValues = {
  full_name?: string | null
  home_address?: string | null
  phone_number?: string | null
  date_of_birth?: string | null
  national_register_number?: string | null
  iban?: string | null
  profile_photo_url?: string | null
}

const SAVE_RECOVERY = {
  nl:{partial:'De profielgegevens zijn opgeslagen, maar een volgende stap is niet bevestigd.',uncertain:'Het is niet bevestigd of de wijziging is opgeslagen.',retry:'Profiel opnieuw laden',rejected:'De profielwijziging is geweigerd. Controleer de ingevulde gegevens en probeer opnieuw.',help:'Laad je profiel opnieuw om te controleren wat is bewaard voordat je opnieuw opslaat.'},
  fr:{partial:'Les données du profil ont été enregistrées, mais une étape suivante n’a pas été confirmée.',uncertain:'L’enregistrement de la modification n’a pas pu être confirmé.',retry:'Recharger le profil',rejected:'La modification a été refusée. Vérifiez les données saisies et réessayez.',help:'Rechargez votre profil pour vérifier ce qui a été enregistré avant de réessayer.'},
  en:{partial:'Your profile details were saved, but a later step was not confirmed.',uncertain:'It was not possible to confirm whether the change was saved.',retry:'Reload profile',rejected:'The profile change was rejected. Check your entries and try again.',help:'Reload your profile to check what was saved before you try again.'},
  de:{partial:'Deine Profildaten wurden gespeichert, aber ein weiterer Schritt wurde nicht bestätigt.',uncertain:'Es konnte nicht bestätigt werden, ob die Änderung gespeichert wurde.',retry:'Profil neu laden',rejected:'Die Profiländerung wurde abgelehnt. Prüfe deine Eingaben und versuche es erneut.',help:'Lade dein Profil neu, um vor einem weiteren Speicherversuch zu prüfen, was gespeichert wurde.'},
} as const

const PHOTO_UNCONFIRMED={
  nl:'De foto-upload is niet bevestigd. Je profiel is niet gewijzigd. Probeer opnieuw.',
  en:'The photo upload was not confirmed. Your profile was not changed. Try again.',
  fr:'L’envoi de la photo n’a pas été confirmé. Votre profil n’a pas été modifié. Réessayez.',
  de:'Das Hochladen des Fotos wurde nicht bestätigt. Dein Profil wurde nicht geändert. Versuche es erneut.',
} as const

const WORKPLACE_CHOICE={
 nl:{missing:'Vorige werkplek niet meer beschikbaar. Kies zelf een nieuwe werkplek voordat je je profiel opslaat.',empty:'Geen werkplekken beschikbaar. Probeer opnieuw of vraag je beheerder om een werkplek toe te voegen.',retry:'Opnieuw proberen'},
 en:{missing:'Previous workplace is no longer available. Choose a replacement before saving your profile.',empty:'No workplaces available. Try again or ask your administrator to add one.',retry:'Try again'},
 fr:{missing:'Votre ancien poste n’est plus disponible. Choisissez un autre poste avant d’enregistrer votre profil.',empty:'Aucun poste disponible. Réessayez ou demandez à votre administrateur d’en ajouter un.',retry:'Réessayer'},
 de:{missing:'Dein bisheriger Arbeitsplatz ist nicht mehr verfügbar. Wähle einen Ersatz, bevor du dein Profil speicherst.',empty:'Keine Arbeitsplätze verfügbar. Versuche es erneut oder bitte deine Administration, einen hinzuzufügen.',retry:'Erneut versuchen'},
} as const

export function ProfileForm({
  id,
  initial,
  photoUrl,
  preferredWorkplaceId,
  workplaceOptions,
  isAdminProfile,
  locale,
}: {
  id: string
  initial: ProfileValues
  photoUrl?: string | null
  preferredWorkplaceId?: string | null
  workplaceOptions: Array<{id:string;name:string}>
  isAdminProfile: boolean
  locale: keyof typeof SAVE_RECOVERY
}) {
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const saving = useRef(false)
  const [recovery, setRecovery] = useState<'partial' | 'uncertain' | null>(null)
  const copy = SAVE_RECOVERY[locale]
  const [requiredCompletion, setRequiredCompletion] = useState(false)
  const router = useRouter()
  const workplaceCopy=WORKPLACE_CHOICE[locale]
  const workplacePlaceholder=translateRuntimeUi('Kies een werkplek',locale)
  const [workplaceDraft,setWorkplaceDraft]=useState<{saved:typeof preferredWorkplaceId;value:string}|null>(null)
  const storedWorkplace=profileWorkplaceChoice(preferredWorkplaceId,workplaceOptions)
  const selectedWorkplace=workplaceDraft&&workplaceDraft.saved===preferredWorkplaceId
    ?profileWorkplaceChoice(workplaceDraft.value,workplaceOptions):storedWorkplace
  const workplaceWarning=selectedWorkplace.kind==='empty'?'empty':
    selectedWorkplace.kind==='missing'?'missing':null


  useEffect(() => {
    const lifecycle=new AbortController()
    void withRequestDeadline(8000,signal=>createClient().rpc('upt_current_profile_completion').retry(false).abortSignal(signal),lifecycle.signal)
      .then(({data,error})=>{
        if(!lifecycle.signal.aborted&&!error&&Array.isArray(data)&&data.length===1&&data[0]?.required===true&&typeof data[0].completed==='boolean')
          setRequiredCompletion(!data[0].completed)
      },()=>{})
    return()=>{lifecycle.abort()}
  }, [])

  return <form data-own-profile-form className="space-y-4" onSubmit={async e => {
    e.preventDefault()
    if (saving.current || recovery) return
    const form = new FormData(e.currentTarget)
    if(!isAdminProfile&&(!selectedWorkplace.value||form.get('preferred_workplace')!==selectedWorkplace.value)){
      setMsg(workplaceWarning?workplaceCopy[workplaceWarning]:workplacePlaceholder)
      return
    }
    saving.current = true
    setBusy(true)
    setMsg('')
    const s = createClient()
    const file = form.get('photo')
    let uploadedPath: string | null = null
    let uploadConfirmed = false
    let profileAttempted = false
    let profileSaved = false
    let profileRejected = false

    try {
      if (file instanceof File && file.size > 0) {
        if (file.size > 5 * 1024 * 1024) throw new Error('De profielfoto mag maximaal 5 MB zijn.')
        const extByType: Record<string, string> = {'image/jpeg':'jpg','image/png':'png','image/webp':'webp'}
        const ext = extByType[file.type]
        if (!ext) throw new Error('Gebruik een JPG-, PNG- of WEBP-foto.')
        uploadedPath = `${id}/${crypto.randomUUID()}.${ext}`
        const path=uploadedPath
        try {
          const {error}=await withRequestDeadline(20000,()=>s.storage.from('profile-photos').upload(path,file,{
            contentType:file.type,
            upsert:false,
          }))
          if(error)throw new Error()
          uploadConfirmed=true
        } catch {throw new Error(PHOTO_UNCONFIRMED[locale])}
      }

      const value = (name: string) => String(form.get(name) || '').trim()
      profileAttempted = true
      const { data:profileReceipt, error, status } = await withRequestDeadline(20000,signal=>s.rpc('upt_update_own_profile', {
        p_full_name: value('name'),
        p_home_address: value('address') || undefined,
        p_phone_number: value('phone') || undefined,
        p_date_of_birth: value('dob') || undefined,
        p_national_register_number: value('national_register') || undefined,
        p_iban: value('iban') || undefined,
        // The server preserves its current photo when we did not upload one.
        p_profile_photo_path: uploadedPath || undefined,
      }).retry(false).abortSignal(signal))
      if (error!==null||profileReceipt!==null) {
        // The RPC returns void. Only explicit validation failures prove the
        // write rolled back; an unexpected receipt can follow a committed write.
        profileRejected = status===400 && error!==null && ['P0001','22007','22008'].includes(error.code)
        throw new Error(profileRejected?copy.rejected:'Profiel opslaan mislukt.')
      }
      profileSaved = true

      if(!isAdminProfile){
        const preferred=value('preferred_workplace')
        const preferredName=workplaceOptions.find(option=>option.id===preferred)?.name||''
        const {data:preferenceReceipt,error:preferenceError}=await withRequestDeadline(12000,signal=>s.rpc(
          'upt_set_own_workplace_preference',
          preferred?{p_workplace:preferred}:{},
        ).retry(false).abortSignal(signal))
        if(preferenceError!==null||preferenceReceipt!==null)throw new Error('Werkplekvoorkeur opslaan mislukt.')
        try {
          if(preferredName)sessionStorage.setItem('uptilldawn-training-preferred-workplace',preferredName)
          else sessionStorage.removeItem('uptilldawn-training-preferred-workplace')
        } catch { /* Optional local training preference cannot change the confirmed result. */ }
      } else {
        try { sessionStorage.removeItem('uptilldawn-training-preferred-workplace') } catch { /* Optional local preference. */ }
      }

      const {data:completion,error:completionError}=await withRequestDeadline(8000,signal=>s.rpc('upt_current_profile_completion').retry(false).abortSignal(signal))
      const state=Array.isArray(completion)&&completion.length===1?completion[0]:null
      if(completionError||typeof state?.required!=='boolean'||typeof state.completed!=='boolean'||(!state.required&&!state.completed))
        throw new Error('Profielvoltooiing niet bevestigd.')
      if(state.required&&!state.completed){
        const {data:complete,error:completeError}=await withRequestDeadline(12000,signal=>s.rpc('upt_mark_own_profile_complete').abortSignal(signal))
        if(completeError||complete!==true)throw new Error('Profielvoltooiing niet bevestigd.')
        setRequiredCompletion(false)
        window.dispatchEvent(new Event('uptilldawn-profile-completed'))
      }

      setMsg('Profiel opgeslagen.')
      toast.success('Profiel opgeslagen.')
      router.refresh()
    } catch (error) {
      // A transport failure can come after the update committed. Never remove an
      // image once it might have been referenced by the profile update.
      if (uploadedPath && uploadConfirmed && (!profileAttempted||profileRejected)) {
        const path=uploadedPath
        try { await withRequestDeadline(3500,()=>s.storage.from('profile-photos').remove([path])) }
        catch { /* Best effort; it has no profile reference. */ }
      }
      if(profileAttempted&&!profileRejected)setRecovery(profileSaved?'partial':'uncertain')
      else setMsg(error instanceof Error ? error.message : 'Opslaan mislukt.')
    } finally {
      saving.current = false
      setBusy(false)
    }
  }}>
    {requiredCompletion&&<div className="rounded-2xl border border-violet-500/50 bg-violet-500/10 p-4"><p className="font-black">Vul eerst je profiel volledig aan</p><p className="mt-1 text-sm text-muted-foreground">{isAdminProfile?'Voor beheerders zijn voor- en achternaam, profielfoto, telefoonnummer en geboortedatum verplicht.':'Voor personeel en verantwoordelijken zijn alle profielvelden, een werkplekvoorkeur en een profielfoto verplicht.'}</p></div>}
    {photoUrl && <div className="overflow-hidden rounded-2xl border">
      {/* Private signed storage URL. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={photoUrl} alt="Profielfoto" className="max-h-72 w-full object-contain bg-black/20"/>
    </div>}
    <label className="block">Voor- en achternaam<input name="name" required maxLength={200} defaultValue={initial.full_name || ''} className="mt-1 block w-full rounded-xl border bg-background p-3"/></label>
    {!isAdminProfile&&<AddressAutocomplete name="address" defaultValue={initial.home_address || ''} required/>}
    <label className="block">Telefoon<input name="phone" type="tel" required maxLength={40} defaultValue={initial.phone_number || ''} className="mt-1 block w-full rounded-xl border bg-background p-3"/></label>
    <label className="block min-w-0">Geboortedatum<input name="dob" type="date" required defaultValue={initial.date_of_birth || ''} className="mt-1 block w-full min-w-0 max-w-full rounded-xl border bg-background p-3"/></label>
    {!isAdminProfile&&<>
      <label className="block">Rijksregisternummer<input name="national_register" required autoComplete="off" maxLength={32} defaultValue={initial.national_register_number || ''} className="mt-1 block w-full rounded-xl border bg-background p-3"/></label>
      <label className="block">IBAN<input name="iban" required autoComplete="off" maxLength={34} defaultValue={initial.iban || ''} className="mt-1 block w-full rounded-xl border bg-background p-3 uppercase"/></label>
      <label className="block">Voorkeur werkplek
        <select name="preferred_workplace" required value={selectedWorkplace.value} disabled={selectedWorkplace.kind==='empty'}
          onChange={event=>setWorkplaceDraft({saved:preferredWorkplaceId,value:event.target.value})} className="mt-1 block w-full rounded-xl border bg-background p-3">
          <option value="" disabled data-no-translate>{workplacePlaceholder}</option>
          {workplaceOptions.map(option=><option key={option.id} value={option.id}>{option.name}</option>)}
        </select>
      </label>
      {workplaceWarning&&<div data-profile-workplace-choice={workplaceWarning} data-no-translate className="text-sm text-muted-foreground">
        <p role="status">{workplaceCopy[workplaceWarning]}</p>
        {workplaceWarning==='empty'&&<a href="" className="underline">{workplaceCopy.retry}</a>}
      </div>}
      <p className="text-xs text-muted-foreground">Deze voorkeur helpt de planning en wordt gebruikt om bij uitval automatisch de eerstvolgende geschikte wachtlijstkandidaat voor dezelfde werkplek te kiezen.</p>
    </>}
    <label className="block">Permanente profielfoto<input name="photo" type="file" required={!initial.profile_photo_url} accept="image/jpeg,image/png,image/webp" className="mt-1 block w-full rounded-xl border bg-background p-3"/></label>
    {!isAdminProfile&&<p className="text-xs text-muted-foreground">Adres, geboortedatum, rijksregisternummer en IBAN zijn enkel zichtbaar voor admin.</p>}
    <button disabled={busy||Boolean(recovery)||!isAdminProfile&&selectedWorkplace.kind==='empty'} className="w-full rounded-xl bg-violet-600 p-3 font-bold">{busy ? 'OPSLAAN…' : 'PROFIEL OPSLAAN'}</button>
    {msg && <p role="status">{msg}</p>}
    {recovery&&<div data-profile-save-recovery={recovery} className="space-y-2 rounded-xl border p-3">
      <p role="alert">{copy[recovery]} {copy.help}</p>
      <button type="button" className="rounded-lg border px-3 py-2" onClick={()=>window.location.reload()}>{copy.retry}</button>
    </div>}
  </form>
}
