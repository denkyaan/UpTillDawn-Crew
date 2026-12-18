import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/crew-server'
import { enterGodModeFromMakerSession } from '@/lib/actions/god-mode'
import { enterNormalAppFromMakerSession } from '@/lib/actions/auth'
import { requestUiLocale } from '@/lib/server-locale'
import { translateRuntimeUi } from '@/lib/ui-translation-runtime'

import { withRequestDeadline } from '@/lib/request-deadline'
import { qrSignedSession } from '@/lib/qr-entry-read'

const RECOVERY = {
  nl: ['Makerrechten konden niet worden gecontroleerd.', 'Opnieuw controleren'],
  fr: ['Impossible de vérifier les droits de créateur.', 'Vérifier à nouveau'],
  en: ['Could not verify maker access.', 'Check again'],
  de: ['Die Maker-Berechtigung konnte nicht geprüft werden.', 'Erneut prüfen'],
} as const

export const dynamic='force-dynamic'

export default async function MakerModePage({
  searchParams,
}:{
  searchParams:Promise<{portal?:string;error?:string}>
}){
  const [params,locale]=await Promise.all([searchParams,requestUiLocale()])
  const t=(message:string)=>translateRuntimeUi(message,locale)
  const portal=params.portal==='staff'||params.portal==='responsible'||params.portal==='admin'||params.portal==='promotion'||params.portal==='administration'
    ? params.portal
    : 'admin'
  const access=await withRequestDeadline(6500,async signal=>{
    const s=await createClient()
    if(signal.aborted)return 'unavailable'
    const session=qrSignedSession(await s.auth.getUser())
    if(signal.aborted||session.status==='unavailable')return 'unavailable'
    if(session.status==='signIn')return 'sign-in'
    const {data,error}=await s.rpc('upt_current_is_owner').retry(false).abortSignal(signal)
    return error||typeof data!=='boolean'?'unavailable':data?'maker':'restricted'
  }).catch(()=> 'unavailable')
  if(access==='sign-in')redirect('/login/admin')
  if(access==='restricted')redirect('/unauthorized')
  if(access!=='maker'){
    const [message,retry]=RECOVERY[locale]
    return <main className="grid min-h-screen place-items-center bg-black p-5 text-white">
      <section className="w-full max-w-xl rounded-3xl border border-white/10 bg-zinc-950 p-7 shadow-2xl">
        <p role="alert" className="text-sm text-zinc-300">{message}</p>
        <a className="mt-4 inline-block rounded-xl border border-white/20 px-4 py-2" href={`/maker-mode?portal=${portal}`}>{retry}</a>
      </section>
    </main>
  }
  return <main className="grid min-h-screen place-items-center bg-black p-5 text-white">
    <section className="w-full max-w-xl rounded-3xl border border-white/10 bg-zinc-950 p-7 shadow-2xl">
      <p className="text-xs font-black uppercase tracking-[0.25em] text-amber-400">Maker</p>
      <h1 className="mt-2 text-3xl font-black">{t('Kies je modus')}</h1>
      <p className="mt-2 text-sm text-zinc-400">{t('Je bent aangemeld als maker. Kies of je de gewone app wilt gebruiken of God Mode wilt openen.')}</p>
      {params.error?<p role="alert" className="mt-4 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">{params.error==='role-mode'?t('Het gekozen portaal kon niet worden geopend. Probeer opnieuw.'):t('God Mode kon niet worden gestart. Probeer opnieuw.')}</p>:null}
      <div className="mt-7 grid gap-3 sm:grid-cols-2">
        <form action={enterNormalAppFromMakerSession}>
          <input type="hidden" name="portal" value={portal} />
          <button className="h-full w-full rounded-2xl border border-white/15 bg-white/5 p-5 text-left transition hover:bg-white/10">
            <div className="text-lg font-black">{t('Normale app')}</div>
            <div className="mt-1 text-sm text-zinc-400">{t('Ga verder in het gekozen portaal.')}</div>
          </button>
        </form>
        <form action={enterGodModeFromMakerSession}>
          <button className="h-full w-full rounded-2xl border border-amber-500/40 bg-amber-500/10 p-5 text-left transition hover:bg-amber-500/20">
            <div className="text-lg font-black text-amber-300">God Mode</div>
            <div className="mt-1 text-sm text-zinc-300">{t('Open App Studio met volledige makerrechten.')}</div>
          </button>
        </form>
      </div>
    </section>
  </main>
}
