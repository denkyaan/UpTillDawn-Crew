import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/crew-server'
import { enterGodModeFromMakerSession } from '@/lib/actions/god-mode'
import { enterNormalAppFromMakerSession } from '@/lib/actions/auth'
import { requestUiLocale } from '@/lib/server-locale'

export const dynamic='force-dynamic'

const copy={
 nl:{heading:'Kies je modus',description:'Je bent aangemeld als maker. Kies of je de gewone app wilt gebruiken of God Mode wilt openen.',normal:'Normale app',normalHint:'Ga verder in het gekozen portaal.',godHint:'Open App Studio met volledige makerrechten.',godError:'God Mode kon niet worden gestart. Probeer opnieuw.',normalError:'Het gekozen portaal kon niet worden geopend. Probeer opnieuw.'},
 fr:{heading:'Choisissez votre mode',description:'Vous êtes connecté en tant que créateur. Choisissez entre l’application standard et God Mode.',normal:'Application standard',normalHint:'Continuer dans le portail sélectionné.',godHint:'Ouvrir App Studio avec tous les droits de créateur.',godError:'Impossible de démarrer God Mode. Réessayez.',normalError:'Impossible d’ouvrir le portail sélectionné. Réessayez.'},
 en:{heading:'Choose your mode',description:'You’re signed in as the maker. Choose the standard app or open God Mode.',normal:'Standard app',normalHint:'Continue in the selected portal.',godHint:'Open App Studio with full maker permissions.',godError:'Could not start God Mode. Try again.',normalError:'Could not open the selected portal. Try again.'},
 de:{heading:'Modus wählen',description:'Du bist als Ersteller angemeldet. Wähle die Standard-App oder öffne God Mode.',normal:'Standard-App',normalHint:'Im gewählten Portal fortfahren.',godHint:'App Studio mit allen Erstellerrechten öffnen.',godError:'God Mode konnte nicht gestartet werden. Versuche es erneut.',normalError:'Das gewählte Portal konnte nicht geöffnet werden. Versuche es erneut.'},
} as const

export default async function MakerModePage({
  searchParams,
}:{
  searchParams:Promise<{portal?:string;error?:string}>
}){
  const s=await createClient()
  const {data:{user}}=await s.auth.getUser()
  if(!user)redirect('/login/admin')

  const {data:isOwner}=await s.rpc('upt_current_is_owner')
  if(isOwner!==true)redirect('/unauthorized')

  const [params,locale]=await Promise.all([searchParams,requestUiLocale()])
  const t=copy[locale]
  const portal=params.portal==='staff'||params.portal==='responsible'||params.portal==='admin'||params.portal==='promotion'||params.portal==='administration'
    ? params.portal
    : 'admin'
  return <main className="grid min-h-screen place-items-center bg-black p-5 text-white">
    <section className="w-full max-w-xl rounded-3xl border border-white/10 bg-zinc-950 p-7 shadow-2xl">
      <p className="text-xs font-black uppercase tracking-[0.25em] text-amber-400">Maker</p>
      <h1 className="mt-2 text-3xl font-black">{t.heading}</h1>
      <p className="mt-2 text-sm text-zinc-400">{t.description}</p>
      {params.error?<p role="alert" className="mt-4 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">{params.error==='role-mode'?t.normalError:t.godError}</p>:null}
      <div className="mt-7 grid gap-3 sm:grid-cols-2">
        <form action={enterNormalAppFromMakerSession}>
          <input type="hidden" name="portal" value={portal} />
          <button className="h-full w-full rounded-2xl border border-white/15 bg-white/5 p-5 text-left transition hover:bg-white/10">
            <div className="text-lg font-black">{t.normal}</div>
            <div className="mt-1 text-sm text-zinc-400">{t.normalHint}</div>
          </button>
        </form>
        <form action={enterGodModeFromMakerSession}>
          <button className="h-full w-full rounded-2xl border border-amber-500/40 bg-amber-500/10 p-5 text-left transition hover:bg-amber-500/20">
            <div className="text-lg font-black text-amber-300">God Mode</div>
            <div className="mt-1 text-sm text-zinc-300">{t.godHint}</div>
          </button>
        </form>
      </div>
    </section>
  </main>
}
