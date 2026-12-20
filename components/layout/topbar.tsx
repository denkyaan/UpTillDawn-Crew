"use client"
import { useId, useTransition, type ReactNode } from "react"
import Image from "next/image"
import Link from "next/link"
import {usePathname} from "next/navigation"
import { useAuth,useDisplayName } from "@/lib/providers"
import { signOut } from "@/lib/actions/auth"
import { withRequestDeadline } from "@/lib/request-deadline"
import type {SupportedUiLocale} from "@/lib/locale-preferences"

const topbarCopy={
 nl:{administration:"Administratie",promotion:"Promotie",admin:"Beheerder",responsible:"Verantwoordelijke",staff:"Personeel",notifications:"Meldingen",profile:"Profiel",logout:"Uitloggen"},
 en:{administration:"Administration",promotion:"Promotion",admin:"Administrator",responsible:"Team lead",staff:"Staff",notifications:"Notifications",profile:"Profile",logout:"Sign out"},
 fr:{administration:"Administration",promotion:"Promotion",admin:"Administrateur",responsible:"Responsable",staff:"Personnel",notifications:"Notifications",profile:"Profil",logout:"Se déconnecter"},
 de:{administration:"Verwaltung",promotion:"Promotion",admin:"Administrator",responsible:"Teamleitung",staff:"Personal",notifications:"Benachrichtigungen",profile:"Profil",logout:"Abmelden"},
} as const

export function Topbar({notificationMissed=0,adminAiAction,locale="nl"}:{notificationMissed?:number;adminAiAction?:ReactNode;locale?:SupportedUiLocale}){
 const pathname=usePathname()
 const administration=pathname==="/portals/administration"||pathname.startsWith("/portals/administration/")
 const promotion=pathname==="/portals/promotion"||pathname.startsWith("/portals/promotion/")
 const copy=topbarCopy[locale]
 const unreadId=useId()
 const name=useDisplayName(copy.staff)
 const {roles,isAdmin}=useAuth()
 const [loggingOut,startLogout]=useTransition()
 const roleLabel=administration?copy.administration:promotion?copy.promotion:roles.includes("admin")?copy.admin:roles.includes("responsible_lead")?copy.responsible:copy.staff

 return <header className="flex min-h-16 min-w-0 items-center justify-between gap-2 border-b bg-card px-3 sm:gap-3 sm:px-4">
  <Link prefetch={false} href={administration?"/portals/administration":promotion?"/portals/promotion":isAdmin?"/admin":"/"} className="flex min-w-0 shrink items-center gap-2 font-black">
   <Image src="/up-till-dawn-mark.webp" alt="UP TILL DAWN" width={30} height={30} className="h-[30px] w-[30px] rounded-lg object-cover lg:hidden" priority />
   <span className="hidden min-[390px]:inline truncate">Up Till Dawn</span>
  </Link>
  <div className="flex min-w-0 shrink-0 items-center gap-2 text-[12px] sm:gap-3 sm:text-sm">
   {adminAiAction}
   <span className="hidden sm:inline">{name} · {roleLabel}</span>
   <Link prefetch={false} href={administration?"/portals/administration/modules/notifications":promotion?"/portals/promotion/notifications":"/notifications"} className="relative inline-flex items-center gap-1" aria-label={copy.notifications} aria-describedby={notificationMissed>0?unreadId:undefined}>
    <span className="hidden sm:inline">{copy.notifications}</span><span className="sm:hidden" aria-hidden="true">🔔</span>
    {notificationMissed>0&&<span id={unreadId} className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-black leading-none text-white">{notificationMissed>99?"99+":notificationMissed}</span>}
   </Link>
   <Link prefetch={false} href={administration?"/portals/administration/profile":promotion?"/portals/promotion/profile":"/settings"} className="hidden sm:inline">{copy.profile}</Link>
   <button
    type="button"
    disabled={loggingOut}
    onClick={()=>startLogout(async()=>{
      // Push cleanup is only needed on logout; do not make every screen load it.
      // An unavailable or stale lazy chunk must never block signing out.
      const push=await withRequestDeadline(1000,()=>import("@/lib/push-client")).catch(()=>null)
      await push?.disablePushNotifications(1800).catch(()=>{})
      await signOut()
    })}
    className="rounded-lg border px-2 py-1.5 text-[11px] disabled:opacity-50 sm:p-2 sm:text-sm"
    aria-label={copy.logout}
   >{loggingOut?"…":copy.logout}</button>
  </div>
 </header>
}
