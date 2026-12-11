"use client"

// Keep the existing full-featured AppLayout and its navigation, badges,
// offline workflow, chat and AI intact. The shared 23KB interactive component
// is browser-only: importing its complete icon/sidebar/navigation graph into
// EVERY authenticated Cloudflare Worker SSR render caused cross-portal CPU
// spikes on Workers Free. Authorization remains in the server layout BEFORE
// this component is returned (and independently within each protected page).
import dynamic from "next/dynamic"
import Link from "next/link"
import {usePathname} from "next/navigation"
import {isPromotionWorkspace,portalWorkspaceLinks} from "@/lib/portal-workspace-links"
import {createContext,useContext,type ReactNode} from "react"
import {activeUiLocale} from "@/lib/locale-preferences"

type Props={children:ReactNode}
// The route's authenticated server-rendered content must stay visible while
// the browser downloads the optional interactive navigation/chrome bundle.
const ShellChildrenContext=createContext<ReactNode>(null)
function ShellLoading(){
 const content=useContext(ShellChildrenContext)
 const pathname=usePathname()
 const workspace=portalWorkspaceLinks(pathname)
 const locale=activeUiLocale()
 const activity=isPromotionWorkspace(pathname)?{nl:"Taken",fr:"Tâches",en:"Tasks",de:"Aufgaben"}:{nl:"Evenementen",fr:"Événements",en:"Events",de:"Veranstaltungen"}
 return <div data-shell-hydrating="true" className="min-h-screen">
  <p role="status" aria-live="polite" className="mx-auto max-w-7xl p-4 text-sm text-muted-foreground">{({nl:"Werkruimte laden…",fr:"Chargement de l’espace de travail…",en:"Loading workspace…",de:"Arbeitsbereich wird geladen…"} as const)[locale]}</p>
  <nav aria-label={({nl:"Navigatie tijdens laden",fr:"Navigation pendant le chargement",en:"Navigation while loading",de:"Navigation während des Ladens"} as const)[locale]} data-shell-fallback-navigation="true" className="mx-auto flex max-w-7xl flex-wrap gap-2 px-4 pb-3 text-sm">
   <Link prefetch={false} href={workspace.home} className="rounded-lg border px-3 py-2">{({nl:"Overzicht",fr:"Accueil",en:"Home",de:"Startseite"} as const)[locale]}</Link>
   <Link prefetch={false} href={workspace.events} className="rounded-lg border px-3 py-2">{activity[locale]}</Link>
   <Link prefetch={false} href={workspace.chat} className="rounded-lg border px-3 py-2">{({nl:"Chat",fr:"Discussion",en:"Chat",de:"Chat"} as const)[locale]}</Link>
  </nav>
  {/* The dynamic shell replaces this subtree, not just its chrome. Keep it
      readable but prevent edits and submissions until the real shell owns it. */}
  <div inert data-shell-preview="true">{content}</div>
 </div>
}
const ClientShell=dynamic<Props>(
 ()=>import("@/components/layout/app-layout").then(module=>module.AppLayout),
 {ssr:false,loading:ShellLoading},
)

export function LazyAppLayout({children}:Props){
 return <ShellChildrenContext.Provider value={children}><ClientShell>{children}</ClientShell></ShellChildrenContext.Provider>
}
